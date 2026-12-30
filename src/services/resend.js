import { createHmac, timingSafeEqual } from 'node:crypto';

const API_BASE = 'https://api.resend.com';
export function requireResendKey() {
  if (!process.env.RESEND_API_KEY) throw new Error('Resend is not configured. Add RESEND_API_KEY to the backend environment.');
  return process.env.RESEND_API_KEY;
}

export const MAILBOXES = Object.freeze({
  info: 'info@rashidgolo.co.ke',
  verification: 'verification@rashidgolo.co.ke',
  resetpassword: 'resetpassword@rashidgolo.co.ke',
  support: 'support@rashidgolo.co.ke',
  admin: 'admin@rashidgolo.co.ke',
  sales: 'sales@rashidgolo.co.ke',
  orders: 'orders@rashidgolo.co.ke'
});

export function mailboxForAddress(address) {
  const normalized = String(address || '').toLowerCase();
  return Object.values(MAILBOXES).find((mailbox) => normalized.includes(mailbox)) || MAILBOXES.info;
}

export function senderForMailbox(mailbox) {
  const address = Object.values(MAILBOXES).includes(mailbox) ? mailbox : MAILBOXES.info;
  const label = address.split('@')[0].replace(/^./, (letter) => letter.toUpperCase());
  return `Rashid Golo ${label} <${address}>`;
}

async function resendRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${requireResendKey()}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || payload.name || `Resend request failed (${response.status}).`);
  return payload;
}

export async function sendMail({ fromMailbox = MAILBOXES.info, to, cc = [], bcc = [], replyTo, subject, text, html, headers, attachments, idempotencyKey }) {
  const payload = {
    from: senderForMailbox(fromMailbox),
    to: Array.isArray(to) ? to : [to],
    subject,
    text: text || undefined,
    html: html || undefined,
    cc: cc.length ? cc : undefined,
    bcc: bcc.length ? bcc : undefined,
    reply_to: replyTo || undefined,
    headers: headers || undefined,
    attachments: attachments?.length ? attachments : undefined
  };
  const data = await resendRequest('/emails', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body: JSON.stringify(payload)
  });
  return data;
}

export async function getReceivedEmail(emailId) {
  return resendRequest(`/emails/receiving/${encodeURIComponent(emailId)}`);
}

export function verifyResendWebhook(payload, headers) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) throw new Error('Resend webhook secret is not configured.');
  const id = headers.id;
  const timestamp = headers.timestamp;
  const signature = headers.signature;
  if (!id || !timestamp || !signature) throw new Error('Missing webhook signature headers.');
  const timestampNumber = Number(timestamp);
  if (!Number.isFinite(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > 300) throw new Error('Webhook timestamp is outside the allowed window.');
  const encodedSecret = secret.replace(/^whsec_/, '');
  const key = Buffer.from(encodedSecret, 'base64');
  const signedContent = `${id}.${timestamp}.${payload}`;
  const expected = createHmac('sha256', key).update(signedContent).digest();
  const candidates = signature.split(' ').map((part) => part.split(',')).filter(([version, value]) => version === 'v1' && value).map(([, value]) => Buffer.from(value, 'base64'));
  const valid = candidates.some((candidate) => candidate.length === expected.length && timingSafeEqual(candidate, expected));
  if (!valid) throw new Error('Invalid webhook signature.');
  return JSON.parse(payload);
}
