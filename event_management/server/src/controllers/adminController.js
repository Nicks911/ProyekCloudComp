import { db } from '../db/index.js';
import { docToObject, getMapByIds, isNotFoundError, toIso } from '../db/helpers.js';
import { UserModel } from '../models/UserModel.js';
import { notifyUsers } from '../services/notifications.js';
import { publishDomainEvent, publishSchedulerJob } from '../services/pubsub.js';

export async function listUsers(_request, response, next) {
  try {
    const users = await UserModel.listAllWithProfiles();
    response.json({ data: users });
  } catch (error) {
    next(error);
  }
}

export async function setUserStatus(request, response, next) {
  try {
    if (request.params.id === request.user.id) {
      response.status(400).json({ error: 'You cannot change your own account status' });
      return;
    }
    if (typeof request.body?.isActive !== 'boolean') {
      response.status(400).json({ error: 'isActive must be a boolean' });
      return;
    }

    const userRef = db.collection('users').doc(request.params.id);
    const snap = await userRef.get();
    if (!snap.exists) {
      response.status(404).json({ error: 'Requested record not found' });
      return;
    }
    await userRef.update({ isActive: request.body.isActive, updatedAt: new Date() });
    const updated = docToObject(await userRef.get());

    response.json({
      data: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        isActive: updated.isActive !== false,
      },
    });
  } catch (error) {
    if (isNotFoundError(error)) {
      response.status(404).json({ error: 'Requested record not found' });
      return;
    }
    next(error);
  }
}

export async function listOrganizerApplications(_request, response, next) {
  try {
    const snapshot = await db.collection('organizerProfiles')
      .where('approvalStatus', '==', 'PENDING')
      .orderBy('createdAt', 'asc')
      .get();
    const profiles = snapshot.docs.map(docToObject);
    const userMap = await getMapByIds('users', profiles.map((item) => item.userId));

    response.json({
      data: profiles.map((profile) => {
        const user = userMap.get(profile.userId);
        return {
          ...profile,
          createdAt: toIso(profile.createdAt),
          updatedAt: toIso(profile.updatedAt),
          user: user
            ? { id: user.id, name: user.name, email: user.email, createdAt: toIso(user.createdAt) }
            : null,
        };
      }),
    });
  } catch (error) {
    next(error);
  }
}

export async function reviewOrganizer(request, response, next) {
  try {
    const decision = request.params.decision;
    if (!['approve', 'reject'].includes(decision)) {
      response.status(400).json({ error: 'Decision must be approve or reject' });
      return;
    }
    const profileRef = db.collection('organizerProfiles').doc(request.params.id);
    const userRef = db.collection('users').doc(request.params.id);
    const approvalStatus = decision === 'approve' ? 'APPROVED' : 'REJECTED';

    const profileSnap = await profileRef.get();
    if (!profileSnap.exists || profileSnap.data().approvalStatus !== 'PENDING') {
      response.status(404).json({ error: 'Pending organizer application not found' });
      return;
    }

    await db.runTransaction(async (transaction) => {
      const latestSnap = await transaction.get(profileRef);
      if (!latestSnap.exists || latestSnap.data().approvalStatus !== 'PENDING') {
        const error = new Error('Pending organizer application not found');
        error.status = 404;
        throw error;
      }
      const now = new Date();
      transaction.update(profileRef, { approvalStatus, updatedAt: now });
      if (decision === 'approve') {
        transaction.update(userRef, { role: 'ORGANIZER', updatedAt: now });
      }
    });

    await notifyUsers([request.params.id], {
      title: `Organizer application ${decision === 'approve' ? 'approved' : 'rejected'}`,
      message: decision === 'approve'
        ? 'Your organizer account is approved. You can now submit events for review.'
        : 'Your organizer application was not approved. You may update and resubmit it.',
      type: 'ORGANIZER_REVIEW',
    });
    await publishDomainEvent('organizer.reviewed', {
      userId: request.params.id,
      approvalStatus,
    });
    response.json({ data: { userId: request.params.id, approvalStatus } });
  } catch (error) {
    next(error);
  }
}

export async function adminAnalytics(_request, response, next) {
  try {
    const [usersSnap, eventsSnap, registrationsSnap, attendancesSnap, paidSnap] = await Promise.all([
      db.collection('users').count().get(),
      db.collection('events').count().get(),
      db.collection('registrations').where('registrationStatus', '==', 'ACTIVE').count().get(),
      db.collection('attendances').count().get(),
      db.collection('payments').where('status', '==', 'PAID').get(),
    ]);

    const paidRevenue = paidSnap.docs.reduce((sum, doc) => sum + Number(doc.data().amount || 0), 0);
    response.json({
      data: {
        users: usersSnap.data().count,
        events: eventsSnap.data().count,
        activeRegistrations: registrationsSnap.data().count,
        attendances: attendancesSnap.data().count,
        paidRevenue,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function organizerAnalytics(request, response, next) {
  try {
    const eventsQuery = request.user.role === 'ADMIN'
      ? db.collection('events')
      : db.collection('events').where('organizerId', '==', request.user.id);
    const eventsSnap = await eventsQuery.get();
    const eventDocs = eventsSnap.docs;

    if (!eventDocs.length) {
      response.json({
        data: { events: 0, activeRegistrations: 0, attendances: 0, paidRevenue: 0 },
      });
      return;
    }

    const activeRegistrations = eventDocs.reduce(
      (sum, doc) => sum + Number(doc.data().activeRegistrationsCount || 0),
      0,
    );

    const perEventStats = await Promise.all(
      eventDocs.map(async (doc) => {
        const [attSnap, paidSnap] = await Promise.all([
          db.collection('attendances').where('eventId', '==', doc.id).count().get(),
          db.collection('payments').where('eventId', '==', doc.id).where('status', '==', 'PAID').get(),
        ]);
        const revenue = paidSnap.docs.reduce((sum, item) => sum + Number(item.data().amount || 0), 0);
        return {
          attendances: attSnap.data().count,
          revenue,
        };
      }),
    );

    response.json({
      data: {
        events: eventDocs.length,
        activeRegistrations,
        attendances: perEventStats.reduce((sum, item) => sum + item.attendances, 0),
        paidRevenue: perEventStats.reduce((sum, item) => sum + item.revenue, 0),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function eventAnalytics(request, response, next) {
  try {
    const eventSnap = await db.collection('events').doc(request.params.id).get();
    const event = docToObject(eventSnap);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (request.user.role !== 'ADMIN' && event.organizerId !== request.user.id) {
      response.status(403).json({ error: 'You can only view analytics for your own events' });
      return;
    }

    const [regSnap, attSnap, paidSnap, feedbackSnap] = await Promise.all([
      db.collection('registrations')
        .where('eventId', '==', event.id)
        .where('registrationStatus', '==', 'ACTIVE')
        .count()
        .get(),
      db.collection('attendances').where('eventId', '==', event.id).count().get(),
      db.collection('payments')
        .where('eventId', '==', event.id)
        .where('status', '==', 'PAID')
        .get(),
      db.collection('feedback').where('eventId', '==', event.id).get(),
    ]);

    const paidRevenue = paidSnap.docs.reduce((sum, doc) => sum + Number(doc.data().amount || 0), 0);
    const ratings = feedbackSnap.docs.map((doc) => Number(doc.data().rating));
    const feedbackCount = ratings.length;
    const averageRating = feedbackCount
      ? ratings.reduce((sum, rating) => sum + rating, 0) / feedbackCount
      : null;

    response.json({
      data: {
        capacity: Number(event.capacity),
        activeRegistrations: regSnap.data().count,
        attendances: attSnap.data().count,
        paidRevenue,
        averageRating,
        feedbackCount,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function triggerReminderJob(request, response, next) {
  try {
    const result = await publishSchedulerJob('process_event_lifecycle_and_reminders', {
      triggeredBy: request.user.id,
    });
    if (!result.published) {
      response.status(503).json({ error: result.reason || 'Pub/Sub scheduler topic is not configured' });
      return;
    }
    response.status(202).json({ data: result });
  } catch (error) {
    next(error);
  }
}
