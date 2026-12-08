import Stripe from 'stripe';
import { httpError } from '../utils/httpError.js';

let stripe;
let cachedSecretKey;

export function getStripe() {
  const secretKey = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!secretKey || !secretKey.startsWith('sk_test_')) {
    throw httpError(
      503,
      'Stripe test mode is not configured. Set an sk_test_ key in STRIPE_SECRET_KEY.',
      { expose: true },
    );
  }
  if (!stripe || cachedSecretKey !== secretKey) {
    stripe = new Stripe(secretKey);
    cachedSecretKey = secretKey;
  }
  return stripe;
}

export function getAppUrl() {
  return (process.env.APP_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');
}
