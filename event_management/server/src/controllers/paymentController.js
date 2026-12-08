import { db } from '../db/index.js';
import { docToObject, toIso } from '../db/helpers.js';
import { notifyUsers } from '../services/notifications.js';
import { publishDomainEvent } from '../services/pubsub.js';
import { getAppUrl, getStripe } from '../services/stripe.js';
import { httpError } from '../utils/httpError.js';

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

    const stripe = getStripe();
    const appUrl = getAppUrl();
    const paymentRef = db.collection('payments').doc(regId);
    const existingPaymentSnap = await paymentRef.get();

    const basePayment = {
      registrationId: regId,
      eventId: registration.eventId,
      studentId: registration.studentId,
      amount: Number(event.price),
      currency: 'USD',
      provider: 'STRIPE',
      status: 'PENDING',
      updatedAt: new Date(),
    };
    if (!existingPaymentSnap.exists) {
      basePayment.createdAt = new Date();
      basePayment.transactionId = null;
      basePayment.checkoutSessionId = null;
      basePayment.paidAt = null;
    }
    await paymentRef.set(basePayment, { merge: true });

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

    await paymentRef.update({ checkoutSessionId: session.id, updatedAt: new Date() });
    response.json({ data: { checkoutUrl: session.url } });
  } catch (error) {
    next(error);
  }
}

export async function getPaymentStatus(request, response, next) {
  try {
    const paymentSnap = await db.collection('payments').doc(request.params.id).get();
    const payment = docToObject(paymentSnap);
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

    response.json({
      data: {
        id: payment.id,
        amount: Number(payment.amount),
        currency: payment.currency,
        status: payment.status,
        paidAt: toIso(payment.paidAt),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function stripeWebhook(request, response) {
  const signature = request.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    response.status(503).json({ error: 'Stripe webhook is not configured' });
    return;
  }

  let event;
  try {
    event = getStripe().webhooks.constructEvent(request.body, signature, webhookSecret);
  } catch (error) {
    response.status(400).json({ error: `Invalid Stripe webhook: ${error.message}` });
    return;
  }

  if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
    response.json({ received: true });
    return;
  }
  const session = event.data.object;
  if (session.payment_status !== 'paid' || typeof session.payment_intent !== 'string') {
    response.json({ received: true });
    return;
  }

  try {
    let payment = null;
    const bySessionSnap = await db.collection('payments')
      .where('checkoutSessionId', '==', session.id)
      .limit(1)
      .get();
    if (!bySessionSnap.empty) {
      payment = docToObject(bySessionSnap.docs[0]);
    } else if (session.metadata?.registrationId) {
      const byRegSnap = await db.collection('payments').doc(session.metadata.registrationId).get();
      payment = docToObject(byRegSnap);
    }

    if (!payment || payment.status === 'PAID') {
      response.json({ received: true });
      return;
    }
    if (
      payment.provider !== 'STRIPE'
      || Math.round(Number(payment.amount) * 100) !== session.amount_total
      || payment.currency.toLowerCase() !== session.currency
    ) {
      response.status(400).json({ error: 'Stripe checkout does not match the recorded payment' });
      return;
    }

    const regSnap = await db.collection('registrations').doc(payment.registrationId).get();
    const registration = docToObject(regSnap);
    if (!registration) {
      response.json({ received: true });
      return;
    }

    const eventSnap = await db.collection('events').doc(registration.eventId).get();
    const eventTitle = eventSnap.exists ? eventSnap.data().title : 'your event';

    if (registration.registrationStatus !== 'ACTIVE') {
      const refund = await getStripe().refunds.create(
        { payment_intent: session.payment_intent },
        { idempotencyKey: `cancelled-registration-${payment.registrationId}-${session.payment_intent}` },
      );
      await db.collection('payments').doc(payment.id).update({
        status: refund.status === 'succeeded' ? 'REFUNDED' : 'PENDING',
        transactionId: session.payment_intent,
        checkoutSessionId: session.id,
        updatedAt: new Date(),
      });
      response.json({ received: true });
      return;
    }

    const now = new Date();
    await db.runTransaction(async (transaction) => {
      transaction.update(db.collection('payments').doc(payment.id), {
        status: 'PAID',
        transactionId: session.payment_intent,
        checkoutSessionId: session.id,
        paidAt: now,
        updatedAt: now,
      });
      transaction.update(db.collection('registrations').doc(payment.registrationId), {
        paymentStatus: 'PAID',
      });
    });

    await notifyUsers([registration.studentId], {
      title: 'Payment confirmed',
      message: `Your payment for ${eventTitle} has been confirmed.`,
      type: 'PAYMENT',
    });
    await publishDomainEvent('payment.confirmed', {
      paymentId: payment.id,
      registrationId: payment.registrationId,
      eventId: registration.eventId,
      studentId: registration.studentId,
      amount: Number(payment.amount),
    });
  } catch (error) {
    console.error('Stripe webhook processing failed:', error);
    response.status(500).json({ error: 'Payment event could not be processed' });
    return;
  }
  response.json({ received: true });
}
