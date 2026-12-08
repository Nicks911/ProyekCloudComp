import crypto from 'node:crypto';
import { httpError } from '../utils/httpError.js';

function isProductionMidtrans() {
  return process.env.MIDTRANS_IS_PRODUCTION === 'true';
}

export function isMidtransConfigured() {
  return Boolean(process.env.MIDTRANS_SERVER_KEY?.trim());
}

export function getMidtransServerKey() {
  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!serverKey) {
    throw httpError(503, 'Midtrans Sandbox is not configured (missing MIDTRANS_SERVER_KEY)');
  }
  return serverKey;
}

function getAuthHeader() {
  const serverKey = getMidtransServerKey();
  return `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`;
}

function getSnapBaseUrl() {
  return isProductionMidtrans()
    ? 'https://app.midtrans.com'
    : 'https://app.sandbox.midtrans.com';
}

function getCoreApiBaseUrl() {
  return isProductionMidtrans()
    ? 'https://api.midtrans.com'
    : 'https://api.sandbox.midtrans.com';
}

export function getAppUrl() {
  return (process.env.APP_URL || process.env.CLIENT_URL || 'https://campus-events-222869343856.asia-southeast2.run.app').replace(/\/+$/, '');
}

export async function createSnapTransaction({ orderId, grossAmount, customer, item, finishUrl }) {
  const response = await fetch(`${getSnapBaseUrl()}/snap/v1/transactions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: getAuthHeader(),
    },
    body: JSON.stringify({
      transaction_details: {
        order_id: orderId,
        gross_amount: Math.max(1, Math.round(Number(grossAmount))),
      },
      customer_details: {
        first_name: customer.name,
        email: customer.email,
      },
      item_details: [
        {
          id: String(item.id).slice(0, 50),
          price: Math.max(1, Math.round(Number(grossAmount))),
          quantity: 1,
          name: String(item.name || 'Campus Event Ticket').slice(0, 50),
        },
      ],
      callbacks: {
        finish: finishUrl,
      },
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.redirect_url) {
    const detail = Array.isArray(payload.error_messages)
      ? payload.error_messages.join(', ')
      : payload.status_message || 'Failed to create Midtrans Snap transaction';
    throw httpError(502, detail);
  }
  return payload;
}

export async function getMidtransTransactionStatus(orderId) {
  const response = await fetch(`${getCoreApiBaseUrl()}/v2/${encodeURIComponent(orderId)}/status`, {
    headers: {
      Accept: 'application/json',
      Authorization: getAuthHeader(),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw httpError(502, payload.status_message || 'Failed to fetch Midtrans transaction status');
  }
  return payload;
}

export function verifyMidtransSignature({ orderId, statusCode, grossAmount, signatureKey }) {
  const serverKey = getMidtransServerKey();
  if (!orderId || !statusCode || grossAmount === undefined || !signatureKey) {
    return false;
  }
  const expected = crypto
    .createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest('hex');
  return expected === signatureKey;
}
