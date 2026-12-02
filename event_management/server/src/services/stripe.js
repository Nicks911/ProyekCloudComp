import Stripe from 'stripe';
import { httpError } from '../utils/httpError.js';

let stripe;

export function getStripe() {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || !secretKey.startsWith('sk_test_')) {
    throw httpError(503, 'Stripe test mode is not configured');
  }
  if (!stripe) stripe = new Stripe(secretKey);
  return stripe;
}

export function getAppUrl() {
  return (process.env.APP_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');
}
