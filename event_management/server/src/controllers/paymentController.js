import { db } from '../db/index.js';
import { docToObject, toIso } from '../db/helpers.js';
import { notifyUsers } from '../services/notifications.js';
import { publishDomainEvent } from '../services/pubsub.js';
import { pushToUser } from '../services/wsHub.js';
import {
  createSnapTransaction,
  getAppUrl,
  getMidtransTransactionStatus,
  isMidtransConfigured,
  verifyMidtransSignature,
} from '../services/midtrans.js';

function isMidtransPaid(payload) {
  const txStatus = payload.transaction_status;
  if (txStatus === 'settlement') return true;
  if (txStatus === 'capture') {
    return !payload.fraud_status || payload.fraud_status === 'accept';
  }
  return false;
}

async function applyMidtransStatus(payment, payload) {
  if (!payment || payment.status === 'PAID') return payment;

  if (isMidtransPaid(payload)) {
    const regSnap = await db.collection('registrations').doc(payment.registrationId).get();
    const registration = docToObject(regSnap);
    if (!registration) return payment;

    const eventSnap = await db.collection('events').doc(registration.eventId).get();
    const eventTitle = eventSnap.exists ? eventSnap.data().title : 'your event';
    const now = new Date();
    const nextStatus = registration.registrationStatus === 'ACTIVE' ? 'PAID' : 'CANCELLED_AFTER_PAY';

    await db.runTransaction(async (transaction) => {
      transaction.update(db.collection('payments').doc(payment.id), {
        status: nextStatus,
        transactionId: payload.transaction_id || payment.transactionId || null,
        paidAt: now,
        updatedAt: now,
      });
      if (registration.registrationStatus === 'ACTIVE') {
        transaction.update(db.collection('registrations').doc(payment.registrationId), {
          paymentStatus: 'PAID',
        });
      }
    });

    if (registration.registrationStatus === 'ACTIVE') {
      await notifyUsers([registration.studentId], {
        title: 'Payment confirmed',
        message: `Your Midtrans payment for ${eventTitle} has been confirmed.`,
        type: 'PAYMENT',
      });
      pushToUser(registration.studentId, {
        type: 'payment.confirmed',
        registrationId: payment.registrationId,
        paymentId: payment.id,
        status: 'PAID',
      });
      await publishDomainEvent('payment.confirmed', {
        paymentId: payment.id,
        registrationId: payment.registrationId,
        eventId: registration.eventId,
        studentId: registration.studentId,
        amount: Number(payment.amount),
      });
    }

    return { ...payment, status: nextStatus, paidAt: now };
  }

  if (['deny', 'cancel', 'expire'].includes(payload.transaction_status)) {
    const failedStatus = payload.transaction_status === 'expire' ? 'EXPIRED' : 'FAILED';
    await db.collection('payments').doc(payment.id).update({
      status: failedStatus,
      transactionId: payload.transaction_id || payment.transactionId || null,
      updatedAt: new Date(),
    });
    return { ...payment, status: failedStatus };
  }

  return payment;
}

export async function createPaymentCheckout(request, response, next) {
  try {
    const regId = request.params.id;
    const regSnap = await db.collection('registrations').doc(regId).get();
    const registration = docToObject(regSnap);
    if (!registration || registration.studentId !== request.user.id) {
      response.status(404).json({ error: 'Registration not found' });
      return;
    }

    const eventSnap = await db.collection('events').doc(registration.eventId).get();
    const event = docToObject(eventSnap);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (registration.registrationStatus !== 'ACTIVE') {
      response.status(409).json({ error: 'Only active registrations can be paid' });
      return;
    }
    if (Number(event.price) <= 0) {
      response.status(400).json({ error: 'This event does not require payment' });
      return;
    }
    if (registration.paymentStatus === 'PAID') {
      response.status(409).json({ error: 'This registration has already been paid' });
      return;
    }

    const appUrl = getAppUrl();
    const paymentRef = db.collection('payments').doc(regId);
    const existingPaymentSnap = await paymentRef.get();
    const grossAmount = Math.max(1, Math.round(Number(event.price)));
    const orderId = `ce-${regId.slice(0, 12)}-${Date.now()}`;

    const basePayment = {
      registrationId: regId,
      eventId: registration.eventId,
      studentId: registration.studentId,
      amount: grossAmount,
      currency: 'IDR',
      provider: 'MIDTRANS',
      orderId,
      status: 'PENDING',
      updatedAt: new Date(),
    };
    if (!existingPaymentSnap.exists) {
      basePayment.createdAt = new Date();
      basePayment.transactionId = null;
      basePayment.snapToken = null;
      basePayment.paidAt = null;
    }
    await paymentRef.set(basePayment, { merge: true });

<<<<<<< HEAD
    const snap = await createSnapTransaction({
      orderId,
      grossAmount,
      customer: {
        name: request.user.name,
        email: request.user.email,
      },
      item: {
        id: event.id,
        name: event.title,
      },
      finishUrl: `${appUrl}/dashboard?payment=success&regId=${encodeURIComponent(regId)}`,
    });
=======
    let session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: 'payment',
        customer_email: request.user.email,
        line_items: [{
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: Math.round(Number(event.price) * 100),
            product_data: { name: event.title },
          },
        }],
        success_url: `${appUrl}/dashboard?payment=success`,
        cancel_url: `${appUrl}/dashboard?payment=cancelled`,
        metadata: {
          registrationId: regId,
          eventId: registration.eventId,
          studentId: registration.studentId,
        },
      });
    } catch (stripeError) {
      const status = stripeError?.statusCode && stripeError.statusCode >= 400 && stripeError.statusCode < 500
        ? stripeError.statusCode
        : 502;
      throw httpError(status, `Stripe checkout failed: ${stripeError?.message || 'Unable to start payment'}`, {
        expose: true,
      });
    }
>>>>>>> 8d07e4d69e47cef35aa17f656600b6183b6a7436

    await paymentRef.update({
      snapToken: snap.token,
      checkoutUrl: snap.redirect_url,
      updatedAt: new Date(),
    });
    response.json({ data: { checkoutUrl: snap.redirect_url, snapToken: snap.token, orderId } });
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

export async function midtransWebhook(request, response) {
  if (!isMidtransConfigured()) {
    response.status(503).json({ error: 'Midtrans webhook is not configured' });
    return;
  }

  const payload = request.body || {};
  const validSignature = verifyMidtransSignature({
    orderId: payload.order_id,
    statusCode: payload.status_code,
    grossAmount: payload.gross_amount,
    signatureKey: payload.signature_key,
  });
  if (!validSignature) {
    response.status(403).json({ error: 'Invalid Midtrans signature' });
    return;
  }

  try {
    const byOrderSnap = await db.collection('payments')
      .where('orderId', '==', payload.order_id)
      .limit(1)
      .get();

    const payment = !byOrderSnap.empty ? docToObject(byOrderSnap.docs[0]) : null;
    if (!payment) {
      response.json({ received: true });
      return;
    }

    await applyMidtransStatus(payment, payload);
    response.json({ received: true });
  } catch (error) {
    console.error('Midtrans webhook processing failed:', error);
    response.status(500).json({ error: 'Payment event could not be processed' });
  }
}
