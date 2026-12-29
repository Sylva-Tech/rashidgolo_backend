import { Resend } from 'resend';

let client;
export function getResend() {
  if (!process.env.RESEND_API_KEY) throw new Error('Resend is not configured. Add RESEND_API_KEY to the backend environment.');
  if (!client) client = new Resend(process.env.RESEND_API_KEY);
  return client;
}

export const MAILBOXES = Object.freeze({
  info: 'info@rashidgolo.co.ke',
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

export async function sendMail({ fromMailbox = MAILBOXES.info, to, cc = [], bcc = [], replyTo, subject, text, html, headers, attachments, idempotencyKey }) {
  const payload = {
    from: senderForMailbox(fromMailbox),
    to: Array.isArray(to) ? to : [to],
    subject,
    text: text || undefined,
    html: html || undefined,
    cc: cc.length ? cc : undefined,
    bcc: bcc.length ? bcc : undefined,
    replyTo: replyTo || undefined,
    headers: headers || undefined,
    attachments: attachments?.length ? attachments : undefined
  };
  const options = idempotencyKey ? { idempotencyKey } : undefined;
  const { data, error } = await getResend().emails.send(payload, options);
  if (error) throw new Error(error.message || 'Resend could not send this email.');
  return data;
}
