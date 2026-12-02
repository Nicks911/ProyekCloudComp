import { prisma } from '../db.js';
import { notifyUsers } from '../services/notifications.js';
import { getAppUrl, getStripe } from '../services/stripe.js';

export async function createPaymentCheckout(request, response, next) {
  try {
    const registration = await prisma.registration.findUnique({
      where: { id: request.params.id },
      include: { event: true, payment: true },
    });
    if (!registration || registration.studentId !== request.user.id) {
      response.status(404).json({ error: 'Registration not found' });
      return;
    }
    if (registration.registrationStatus !== 'ACTIVE') {
      response.status(409).json({ error: 'Only active registrations can be paid' });
      return;
    }
    if (Number(registration.event.price) <= 0) {
      response.status(400).json({ error: 'This event does not require payment' });
      return;
    }
    if (registration.paymentStatus === 'PAID') {
      response.status(409).json({ error: 'This registration has already been paid' });
      return;
    }

    const stripe = getStripe();
    const appUrl = getAppUrl();
    const payment = await prisma.payment.upsert({
      where: { registrationId: registration.id },
      create: {
        registrationId: registration.id,
        amount: registration.event.price,
        currency: 'USD',
        provider: 'STRIPE',
        status: 'PENDING',
      },
      update: { status: 'PENDING' },
    });
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: request.user.email,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: Math.round(Number(registration.event.price) * 100),
          product_data: { name: registration.event.title },
        },
      }],
      success_url: `${appUrl}/dashboard?payment=success`,
      cancel_url: `${appUrl}/dashboard?payment=cancelled`,
      metadata: {
        registrationId: registration.id,
        eventId: registration.eventId,
        studentId: registration.studentId,
      },
    });
    await prisma.payment.update({
      where: { id: payment.id },
      data: { checkoutSessionId: session.id },
    });
    response.json({ data: { checkoutUrl: session.url } });
  } catch (error) {
    next(error);
  }
}

export async function getPaymentStatus(request, response, next) {
  try {
    const payment = await prisma.payment.findUnique({
      where: { id: request.params.id },
      include: { registration: { select: { studentId: true } } },
    });
    if (!payment || (request.user.role !== 'ADMIN' && payment.registration.studentId !== request.user.id)) {
      response.status(404).json({ error: 'Payment not found' });
      return;
    }
    response.json({
      data: {
        id: payment.id,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
        paidAt: payment.paidAt,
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
    let payment = await prisma.payment.findUnique({
      where: { checkoutSessionId: session.id },
      include: { registration: { include: { event: { select: { title: true } } } } },
    });
    if (!payment && session.metadata?.registrationId) {
      payment = await prisma.payment.findUnique({
        where: { registrationId: session.metadata.registrationId },
        include: { registration: { include: { event: { select: { title: true } } } } },
      });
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

    if (payment.registration.registrationStatus !== 'ACTIVE') {
      const refund = await getStripe().refunds.create(
        { payment_intent: session.payment_intent },
        { idempotencyKey: `cancelled-registration-${payment.registrationId}-${session.payment_intent}` },
      );
      await prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: refund.status === 'succeeded' ? 'REFUNDED' : 'PENDING',
          transactionId: session.payment_intent,
          checkoutSessionId: session.id,
        },
      });
      response.json({ received: true });
      return;
    }

    await prisma.$transaction([
      prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'PAID',
          transactionId: session.payment_intent,
          checkoutSessionId: session.id,
          paidAt: new Date(),
        },
      }),
      prisma.registration.update({
        where: { id: payment.registrationId },
        data: { paymentStatus: 'PAID' },
      }),
    ]);
    await notifyUsers([payment.registration.studentId], {
      title: 'Payment confirmed',
      message: `Your payment for ${payment.registration.event.title} has been confirmed.`,
      type: 'PAYMENT',
    });
  } catch (error) {
    console.error('Stripe webhook processing failed:', error);
    response.status(500).json({ error: 'Payment event could not be processed' });
    return;
  }
  response.json({ received: true });
}
