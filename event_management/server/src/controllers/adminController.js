import { prisma } from '../db.js';
import { notifyUsers } from '../services/notifications.js';

export async function listUsers(_request, response, next) {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        organizerProfile: { select: { organizationName: true, approvalStatus: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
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
    const user = await prisma.user.update({
      where: { id: request.params.id },
      data: { isActive: request.body.isActive },
      select: { id: true, name: true, email: true, role: true, isActive: true },
    });
    response.json({ data: user });
  } catch (error) {
    next(error);
  }
}

export async function listOrganizerApplications(_request, response, next) {
  try {
    const profiles = await prisma.organizerProfile.findMany({
      where: { approvalStatus: 'PENDING' },
      include: {
        user: { select: { id: true, name: true, email: true, createdAt: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    response.json({ data: profiles });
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
    const profile = await prisma.organizerProfile.findUnique({
      where: { userId: request.params.id },
    });
    if (!profile || profile.approvalStatus !== 'PENDING') {
      response.status(404).json({ error: 'Pending organizer application not found' });
      return;
    }

    await prisma.$transaction(async (transaction) => {
      await transaction.organizerProfile.update({
        where: { id: profile.id },
        data: { approvalStatus: decision === 'approve' ? 'APPROVED' : 'REJECTED' },
      });
      if (decision === 'approve') {
        await transaction.user.update({
          where: { id: profile.userId },
          data: { role: 'ORGANIZER' },
        });
      }
    });
    await notifyUsers([profile.userId], {
      title: `Organizer application ${decision === 'approve' ? 'approved' : 'rejected'}`,
      message: decision === 'approve'
        ? 'Your organizer account is approved. You can now submit events for review.'
        : 'Your organizer application was not approved. You may update and resubmit it.',
      type: 'ORGANIZER_REVIEW',
    });
    response.json({ data: { userId: profile.userId, approvalStatus: decision === 'approve' ? 'APPROVED' : 'REJECTED' } });
  } catch (error) {
    next(error);
  }
}

export async function adminAnalytics(_request, response, next) {
  try {
    const [users, events, registrations, attended, paid] = await Promise.all([
      prisma.user.count(),
      prisma.event.count(),
      prisma.registration.count({ where: { registrationStatus: 'ACTIVE' } }),
      prisma.attendance.count(),
      prisma.payment.aggregate({
        where: { status: 'PAID' },
        _sum: { amount: true },
      }),
    ]);
    response.json({
      data: {
        users,
        events,
        activeRegistrations: registrations,
        attendances: attended,
        paidRevenue: Number(paid._sum.amount || 0),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function organizerAnalytics(request, response, next) {
  try {
    const where = request.user.role === 'ADMIN' ? {} : { organizerId: request.user.id };
    const eventIds = await prisma.event.findMany({ where, select: { id: true } });
    const ids = eventIds.map(({ id }) => id);
    const [events, registrations, attendances, paid] = await Promise.all([
      prisma.event.count({ where }),
      prisma.registration.count({ where: { eventId: { in: ids }, registrationStatus: 'ACTIVE' } }),
      prisma.attendance.count({ where: { eventId: { in: ids } } }),
      prisma.payment.aggregate({
        where: { status: 'PAID', registration: { eventId: { in: ids } } },
        _sum: { amount: true },
      }),
    ]);
    response.json({
      data: {
        events,
        activeRegistrations: registrations,
        attendances,
        paidRevenue: Number(paid._sum.amount || 0),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function eventAnalytics(request, response, next) {
  try {
    const event = await prisma.event.findUnique({
      where: { id: request.params.id },
      select: { id: true, organizerId: true, capacity: true },
    });
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (request.user.role !== 'ADMIN' && event.organizerId !== request.user.id) {
      response.status(403).json({ error: 'You can only view analytics for your own events' });
      return;
    }
    const [activeRegistrations, attendances, paid, feedback] = await Promise.all([
      prisma.registration.count({ where: { eventId: event.id, registrationStatus: 'ACTIVE' } }),
      prisma.attendance.count({ where: { eventId: event.id } }),
      prisma.payment.aggregate({
        where: { status: 'PAID', registration: { eventId: event.id } },
        _sum: { amount: true },
      }),
      prisma.feedback.aggregate({
        where: { eventId: event.id },
        _avg: { rating: true },
        _count: { rating: true },
      }),
    ]);
    response.json({
      data: {
        capacity: event.capacity,
        activeRegistrations,
        attendances,
        paidRevenue: Number(paid._sum.amount || 0),
        averageRating: feedback._avg.rating,
        feedbackCount: feedback._count.rating,
      },
    });
  } catch (error) {
    next(error);
  }
}
