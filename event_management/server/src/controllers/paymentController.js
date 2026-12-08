import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { docToObject, toIso } from '../db/helpers.js';
import { notifyUsers } from '../services/notifications.js';
import { publishDomainEvent } from '../services/pubsub.js';
import { httpError } from '../utils/httpError.js';

export async function createPaymentCheckout(request, response, next) {
  try {
    const regId = request.params.id;
    const now = new Date();
    const transactionId = `PAY-${randomUUID()}`;

    const result = await db.runTransaction(async (transaction) => {
      const regRef = db.collection('registrations').doc(regId);
      const paymentRef = db.collection('payments').doc(regId);

      const [regSnap, paymentSnap] = await Promise.all([
        transaction.get(regRef),
        transaction.get(paymentRef),
      ]);
      const registration = docToObject(regSnap);
      if (!registration || registration.studentId !== request.user.id) {
        throw httpError(404, 'Registration not found');
      }

      const eventSnap = await transaction.get(db.collection('events').doc(registration.eventId));
      const event = docToObject(eventSnap);
      if (!event) {
        throw httpError(404, 'Event not found');
      }
      if (registration.registrationStatus !== 'ACTIVE') {
        throw httpError(409, 'Only active registrations can be paid');
      }
      if (Number(event.price) <= 0) {
        throw httpError(400, 'This event does not require payment');
      }
      if (registration.paymentStatus === 'PAID') {
        throw httpError(409, 'This registration has already been paid');
      }

      const paymentRecord = {
        registrationId: regId,
        eventId: registration.eventId,
        studentId: registration.studentId,
        amount: Number(event.price),
        currency: 'USD',
        provider: 'DIRECT',
        transactionId,
        checkoutSessionId: null,
        status: 'PAID',
        paidAt: now,
        updatedAt: now,
        createdAt: paymentSnap.exists ? paymentSnap.data().createdAt : now,
      };

      transaction.set(paymentRef, paymentRecord);
      transaction.update(regRef, { paymentStatus: 'PAID' });

      return {
        payment: { id: regId, ...paymentRecord },
        eventTitle: event.title,
        eventId: registration.eventId,
        studentId: registration.studentId,
      };
    });

    await notifyUsers([result.studentId], {
      title: 'Payment confirmed',
      message: `Your payment for ${result.eventTitle} has been confirmed.`,
      type: 'PAYMENT',
    });
    await publishDomainEvent('payment.confirmed', {
      paymentId: result.payment.id,
      registrationId: regId,
      eventId: result.eventId,
      studentId: result.studentId,
      amount: result.payment.amount,
    });

    response.json({
      data: {
        id: result.payment.id,
        registrationId: regId,
        amount: result.payment.amount,
        currency: result.payment.currency,
        status: result.payment.status,
        transactionId: result.payment.transactionId,
        paidAt: toIso(result.payment.paidAt),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getPaymentStatus(request, response, next) {
  try {
    const paymentSnap = await db.collection('payments').doc(request.params.id).get();
    let payment = docToObject(paymentSnap);
    if (!payment) {
      response.status(404).json({ error: 'Payment not found' });
      return;
    }

    const regSnap = await db.collection('registrations').doc(payment.registrationId).get();
    const reg = docToObject(regSnap);
    if (!reg || (request.user.role !== 'ADMIN' && reg.studentId !== request.user.id)) {
      response.status(404).json({ error: 'Payment not found' });
      return;
    }

    if (payment.status === 'PENDING' && payment.orderId && isMidtransConfigured()) {
      try {
        const statusPayload = await getMidtransTransactionStatus(payment.orderId);
        payment = await applyMidtransStatus(payment, statusPayload);
      } catch (syncError) {
        console.warn('Midtrans status sync skipped:', syncError.message);
      }
    }

    response.json({
      data: {
        id: payment.id,
        orderId: payment.orderId ?? null,
        amount: Number(payment.amount),
        currency: payment.currency,
        provider: payment.provider,
        status: payment.status,
        paidAt: toIso(payment.paidAt),
      },
    });
  } catch (error) {
    next(error);
  }
}
