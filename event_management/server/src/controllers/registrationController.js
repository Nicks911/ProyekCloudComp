import { prisma } from '../db.js';
import { notifyUsers } from '../services/notifications.js';
import { getStripe } from '../services/stripe.js';
import { httpError } from '../utils/httpError.js';
import { assertRegistrationAllowed } from '../utils/registrationRules.js';

const registrationInclude = {
  event: {
    include: {
      category: true,
      organizer: { select: { id: true, name: true } },
    },
  },
  payment: true,
  attendance: true,
  feedback: true,
};

export async function registerForEvent(request, response, next) {
  try {
    const registration = await prisma.$transaction(async (transaction) => {
      const event = await transaction.event.findUnique({
        where: { id: request.params.id },
        select: {
          id: true,
          title: true,
          organizerId: true,
          status: true,
          price: true,
          capacity: true,
          registrationDeadline: true,
          _count: { select: { registrations: { where: { registrationStatus: 'ACTIVE' } } } },
        },
      });
      if (!event) throw httpError(404, 'Event not found');

      const existing = await transaction.registration.findUnique({
        where: { eventId_studentId: { eventId: event.id, studentId: request.user.id } },
      });
      assertRegistrationAllowed({
        ...event,
        activeRegistrationCount: event._count.registrations,
      }, existing);

      const paymentStatus = Number(event.price) > 0 ? 'PENDING' : 'NOT_REQUIRED';
      const data = {
        registrationStatus: 'ACTIVE',
        paymentStatus,
        registeredAt: new Date(),
        cancelledAt: null,
      };
      return existing
        ? transaction.registration.update({
          where: { id: existing.id },
          data,
          include: registrationInclude,
        })
        : transaction.registration.create({
          data: { ...data, eventId: event.id, studentId: request.user.id },
          include: registrationInclude,
        });
    }, { isolationLevel: 'Serializable' });

    await notifyUsers([request.user.id], {
      title: 'Registration received',
      message: `Your registration for ${registration.event.title} is ${registration.paymentStatus === 'PENDING' ? 'waiting for payment' : 'confirmed'}.`,
      type: 'REGISTRATION',
    });
    response.status(201).json({ data: registration });
  } catch (error) {
    if (error.code === 'P2002' || error.code === 'P2034') {
      response.status(409).json({ error: 'Registration could not be completed. Please refresh and try again.' });
      return;
    }
    next(error);
  }
}

export async function cancelRegistration(request, response, next) {
  try {
    const registration = await prisma.registration.findUnique({
      where: {
        eventId_studentId: { eventId: request.params.id, studentId: request.user.id },
      },
      include: {
        event: { select: { title: true } },
        payment: true,
      },
    });
    if (!registration || registration.registrationStatus !== 'ACTIVE') {
      response.status(404).json({ error: 'Active registration not found' });
      return;
    }
    let paymentToRefund = null;
    if (registration.paymentStatus === 'PAID') {
      if (registration.payment?.provider !== 'STRIPE' || !registration.payment.transactionId) {
        response.status(409).json({ error: 'A refund must be completed before cancelling this registration' });
        return;
      }
      const refund = await getStripe().refunds.create(
        { payment_intent: registration.payment.transactionId },
        { idempotencyKey: `registration-refund-${registration.id}-${registration.payment.transactionId}` },
      );
      if (refund.status !== 'succeeded') {
        response.status(409).json({ error: 'The payment provider has not completed the refund' });
        return;
      }
      paymentToRefund = registration.payment.id;
    }

    const updated = await prisma.$transaction(async (transaction) => {
      if (paymentToRefund) {
        await transaction.payment.update({
          where: { id: paymentToRefund },
          data: { status: 'REFUNDED' },
        });
      }
      return transaction.registration.update({
        where: { id: registration.id },
        data: {
          registrationStatus: 'CANCELLED',
          paymentStatus: paymentToRefund ? 'REFUNDED' : registration.paymentStatus,
          cancelledAt: new Date(),
        },
      });
    });
    await notifyUsers([request.user.id], {
      title: 'Registration cancelled',
      message: `Your registration for ${registration.event.title} has been cancelled.`,
      type: 'REGISTRATION',
    });
    response.json({ data: updated });
  } catch (error) {
    next(error);
  }
}

export async function listMyRegistrations(request, response, next) {
  try {
    const registrations = await prisma.registration.findMany({
      where: { studentId: request.user.id },
      include: registrationInclude,
      orderBy: { registeredAt: 'desc' },
    });
    response.json({ data: registrations });
  } catch (error) {
    next(error);
  }
}

export async function listEventRegistrations(request, response, next) {
  try {
    const event = await prisma.event.findUnique({
      where: { id: request.params.id },
      select: { id: true, organizerId: true },
    });
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (request.user.role !== 'ADMIN' && event.organizerId !== request.user.id) {
      response.status(403).json({ error: 'You can only view participants for your own events' });
      return;
    }

    const registrations = await prisma.registration.findMany({
      where: { eventId: event.id, registrationStatus: 'ACTIVE' },
      include: {
        student: { select: { id: true, name: true, email: true, studentId: true } },
        payment: true,
        attendance: true,
      },
      orderBy: { registeredAt: 'asc' },
    });
    response.json({ data: registrations });
  } catch (error) {
    next(error);
  }
}
