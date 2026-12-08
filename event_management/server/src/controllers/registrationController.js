import { db, incrementValue } from '../db/index.js';
import { docToObject, getMapByIds, toDate, toIso } from '../db/helpers.js';
import { EventModel } from '../models/EventModel.js';
import { notifyUsers } from '../services/notifications.js';
import { publishDomainEvent } from '../services/pubsub.js';
import { getStripe } from '../services/stripe.js';
import { httpError } from '../utils/httpError.js';
import { assertRegistrationAllowed } from '../utils/registrationRules.js';

function registrationDocId(eventId, studentId) {
  return `${eventId}_${studentId}`;
}

function formatRegistration(raw, { event = null, student = null, payment = null, attendance = null, feedback = null } = {}) {
  return {
    id: raw.id,
    eventId: raw.eventId,
    studentId: raw.studentId,
    registrationStatus: raw.registrationStatus,
    paymentStatus: raw.paymentStatus,
    registeredAt: toIso(raw.registeredAt),
    cancelledAt: toIso(raw.cancelledAt),
    ...(event !== undefined ? { event } : {}),
    ...(student !== undefined ? { student } : {}),
    payment: payment
      ? {
          id: payment.id,
          registrationId: payment.registrationId,
          amount: Number(payment.amount),
          currency: payment.currency,
          provider: payment.provider,
          transactionId: payment.transactionId ?? null,
          checkoutSessionId: payment.checkoutSessionId ?? null,
          status: payment.status,
          paidAt: toIso(payment.paidAt),
        }
      : null,
    attendance: attendance
      ? {
          id: attendance.id,
          eventId: attendance.eventId,
          studentId: attendance.studentId,
          checkedInAt: toIso(attendance.checkedInAt),
          checkedInBy: attendance.checkedInBy ?? null,
          checkInMethod: attendance.checkInMethod,
        }
      : null,
    ...(feedback !== undefined
      ? {
          feedback: feedback
            ? {
                id: feedback.id,
                rating: feedback.rating,
                comment: feedback.comment ?? null,
                createdAt: toIso(feedback.createdAt),
              }
            : null,
        }
      : {}),
  };
}

export async function registerForEvent(request, response, next) {
  try {
    const eventId = request.params.id;
    const studentId = request.user.id;
    const regId = registrationDocId(eventId, studentId);

    const regRecord = await db.runTransaction(async (transaction) => {
      const eventRef = db.collection('events').doc(eventId);
      const regRef = db.collection('registrations').doc(regId);

      const [eventSnap, existingSnap] = await Promise.all([
        transaction.get(eventRef),
        transaction.get(regRef),
      ]);
      if (!eventSnap.exists) throw httpError(404, 'Event not found');

      const rawEvent = eventSnap.data();
      const existing = docToObject(existingSnap);
      assertRegistrationAllowed({
        ...rawEvent,
        registrationDeadline: toDate(rawEvent.registrationDeadline),
        activeRegistrationCount: Number(rawEvent.activeRegistrationsCount ?? 0),
      }, existing);

      const paymentStatus = Number(rawEvent.price) > 0 ? 'PENDING' : 'NOT_REQUIRED';
      const now = new Date();
      const nextRegistration = {
        eventId,
        studentId,
        registrationStatus: 'ACTIVE',
        paymentStatus,
        registeredAt: now,
        cancelledAt: null,
      };

      if (existing) {
        transaction.update(regRef, nextRegistration);
      } else {
        transaction.create(regRef, nextRegistration);
      }
      transaction.update(eventRef, {
        activeRegistrationsCount: incrementValue(1),
        updatedAt: now,
      });

      return { id: regId, ...nextRegistration };
    });

    const [event, paymentSnap, attendanceSnap, feedbackSnap] = await Promise.all([
      EventModel.findById(eventId),
      db.collection('payments').doc(regId).get(),
      db.collection('attendances').doc(regId).get(),
      db.collection('feedback').doc(regId).get(),
    ]);

    await notifyUsers([studentId], {
      title: 'Registration received',
      message: `Your registration for ${event.title} is ${regRecord.paymentStatus === 'PENDING' ? 'waiting for payment' : 'confirmed'}.`,
      type: 'REGISTRATION',
    });
    await publishDomainEvent('registration.created', {
      registrationId: regId,
      eventId,
      studentId,
      paymentStatus: regRecord.paymentStatus,
    });

    response.status(201).json({
      data: formatRegistration(regRecord, {
        event,
        payment: docToObject(paymentSnap),
        attendance: docToObject(attendanceSnap),
        feedback: docToObject(feedbackSnap),
      }),
    });
  } catch (error) {
    next(error);
  }
}

export async function cancelRegistration(request, response, next) {
  try {
    const eventId = request.params.id;
    const studentId = request.user.id;
    const regId = registrationDocId(eventId, studentId);

    const [regSnap, eventSnap, paymentSnap] = await Promise.all([
      db.collection('registrations').doc(regId).get(),
      db.collection('events').doc(eventId).get(),
      db.collection('payments').doc(regId).get(),
    ]);
    const registration = docToObject(regSnap);
    if (!registration || registration.registrationStatus !== 'ACTIVE') {
      response.status(404).json({ error: 'Active registration not found' });
      return;
    }

    const payment = docToObject(paymentSnap);
    let paymentToRefund = false;
    if (registration.paymentStatus === 'PAID') {
      if (payment?.provider !== 'STRIPE' || !payment.transactionId) {
        response.status(409).json({ error: 'A refund must be completed before cancelling this registration' });
        return;
      }
      const refund = await getStripe().refunds.create(
        { payment_intent: payment.transactionId },
        { idempotencyKey: `registration-refund-${registration.id}-${payment.transactionId}` },
      );
      if (refund.status !== 'succeeded') {
        response.status(409).json({ error: 'The payment provider has not completed the refund' });
        return;
      }
      paymentToRefund = true;
    }

    const now = new Date();
    const updated = await db.runTransaction(async (transaction) => {
      const regRef = db.collection('registrations').doc(regId);
      const eventRef = db.collection('events').doc(eventId);
      const paymentRef = db.collection('payments').doc(regId);

      const [latestRegSnap, latestEventSnap] = await Promise.all([
        transaction.get(regRef),
        transaction.get(eventRef),
      ]);
      const latestReg = docToObject(latestRegSnap);
      if (!latestReg || latestReg.registrationStatus !== 'ACTIVE') {
        throw httpError(404, 'Active registration not found');
      }

      if (paymentToRefund) {
        transaction.update(paymentRef, { status: 'REFUNDED' });
      }
      const nextReg = {
        registrationStatus: 'CANCELLED',
        paymentStatus: paymentToRefund ? 'REFUNDED' : latestReg.paymentStatus,
        cancelledAt: now,
      };
      transaction.update(regRef, nextReg);

      if (latestEventSnap.exists) {
        const currentCount = Number(latestEventSnap.data().activeRegistrationsCount ?? 0);
        transaction.update(eventRef, {
          activeRegistrationsCount: Math.max(0, currentCount - 1),
          updatedAt: now,
        });
      }

      return { ...latestReg, ...nextReg };
    });

    const eventTitle = eventSnap.exists ? eventSnap.data().title : 'this event';
    await notifyUsers([studentId], {
      title: 'Registration cancelled',
      message: `Your registration for ${eventTitle} has been cancelled.`,
      type: 'REGISTRATION',
    });
    await publishDomainEvent('registration.cancelled', {
      registrationId: regId,
      eventId,
      studentId,
      refunded: paymentToRefund,
    });

    response.json({ data: formatRegistration(updated) });
  } catch (error) {
    next(error);
  }
}

export async function listMyRegistrations(request, response, next) {
  try {
    const snapshot = await db.collection('registrations')
      .where('studentId', '==', request.user.id)
      .orderBy('registeredAt', 'desc')
      .get();

    const registrations = snapshot.docs.map(docToObject);
    if (!registrations.length) {
      response.json({ data: [] });
      return;
    }

    const regIds = registrations.map((item) => item.id);
    const eventIds = registrations.map((item) => item.eventId);

    const [rawEventMap, paymentMap, attendanceMap, feedbackMap] = await Promise.all([
      getMapByIds('events', eventIds),
      getMapByIds('payments', regIds),
      getMapByIds('attendances', regIds),
      getMapByIds('feedback', regIds),
    ]);

    const hydratedEvents = await EventModel.hydrateMany([...rawEventMap.values()]);
    const eventMap = new Map(hydratedEvents.map((item) => [item.id, item]));

    const data = registrations.map((item) => formatRegistration(item, {
      event: eventMap.get(item.eventId) || null,
      payment: paymentMap.get(item.id) || null,
      attendance: attendanceMap.get(item.id) || null,
      feedback: feedbackMap.get(item.id) || null,
    }));
    response.json({ data });
  } catch (error) {
    next(error);
  }
}

export async function listEventRegistrations(request, response, next) {
  try {
    const event = await EventModel.findById(request.params.id);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (request.user.role !== 'ADMIN' && event.organizerId !== request.user.id) {
      response.status(403).json({ error: 'You can only view participants for your own events' });
      return;
    }

    const snapshot = await db.collection('registrations')
      .where('eventId', '==', event.id)
      .where('registrationStatus', '==', 'ACTIVE')
      .orderBy('registeredAt', 'asc')
      .get();

    const registrations = snapshot.docs.map(docToObject);
    if (!registrations.length) {
      response.json({ data: [] });
      return;
    }

    const regIds = registrations.map((item) => item.id);
    const studentIds = registrations.map((item) => item.studentId);
    const [studentMap, paymentMap, attendanceMap] = await Promise.all([
      getMapByIds('users', studentIds),
      getMapByIds('payments', regIds),
      getMapByIds('attendances', regIds),
    ]);

    const data = registrations.map((item) => {
      const student = studentMap.get(item.studentId);
      return formatRegistration(item, {
        student: student
          ? { id: student.id, name: student.name, email: student.email, studentId: student.studentId ?? null }
          : null,
        payment: paymentMap.get(item.id) || null,
        attendance: attendanceMap.get(item.id) || null,
      });
    });
    response.json({ data });
  } catch (error) {
    next(error);
  }
}
