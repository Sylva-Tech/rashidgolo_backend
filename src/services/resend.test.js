import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mailboxForAddress, MAILBOXES, verifyResendWebhook } from './resend.js';

test('Rashid Mail routes each configured mailbox address', () => {
  assert.equal(mailboxForAddress('support@rashidgolo.co.ke'), MAILBOXES.support);
  assert.equal(mailboxForAddress('sales@rashidgolo.co.ke'), MAILBOXES.sales);
  assert.equal(mailboxForAddress('unknown@rashidgolo.co.ke'), MAILBOXES.info);
});

test('Resend webhook signature verification accepts a valid signed payload', () => {
  const previousSecret = process.env.RESEND_WEBHOOK_SECRET;
  const key = Buffer.from('rashid-mail-test-signing-secret');
  process.env.RESEND_WEBHOOK_SECRET = `whsec_${key.toString('base64')}`;
  const payload = JSON.stringify({ type: 'email.received', data: { email_id: 'test-email' } });
  const id = 'msg_test_123';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHmac('sha256', key).update(`${id}.${timestamp}.${payload}`).digest('base64');
  const event = verifyResendWebhook(payload, { id, timestamp, signature: `v1,${digest}` });
  assert.equal(event.type, 'email.received');
  if (previousSecret === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
  else process.env.RESEND_WEBHOOK_SECRET = previousSecret;
});

test('Resend webhook signature verification rejects invalid signatures', () => {
  const previousSecret = process.env.RESEND_WEBHOOK_SECRET;
  process.env.RESEND_WEBHOOK_SECRET = `whsec_${Buffer.from('another-test-secret').toString('base64')}`;
  assert.throws(() => verifyResendWebhook('{}', {
    id: 'msg_invalid',
    timestamp: String(Math.floor(Date.now() / 1000)),
    signature: 'v1,not-a-valid-signature'
  }), /Invalid webhook signature/);
  if (previousSecret === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
  else process.env.RESEND_WEBHOOK_SECRET = previousSecret;
});

test('Resend webhook verification rejects stale timestamps', () => {
  const previousSecret = process.env.RESEND_WEBHOOK_SECRET;
  process.env.RESEND_WEBHOOK_SECRET = `whsec_${Buffer.from('test-secret').toString('base64')}`;
  assert.throws(() => verifyResendWebhook('{}', {
    id: 'msg_stale',
    timestamp: '1',
    signature: 'v1,anything'
  }), /outside the allowed window/);
  if (previousSecret === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
  else process.env.RESEND_WEBHOOK_SECRET = previousSecret;
});
