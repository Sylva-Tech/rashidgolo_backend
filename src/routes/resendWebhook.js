import { Router } from 'express';
import { getReceivedEmail, mailboxForAddress, MAILBOXES, sendMail, verifyResendWebhook } from '../services/resend.js';
import MailMessage from '../models/MailMessage.js';

const router = Router();

router.post('/', async (req, res) => {
  try {
    if (!process.env.RESEND_WEBHOOK_SECRET || !process.env.RESEND_API_KEY) return res.status(503).send('Webhook is not configured.');
    const payload = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const event = verifyResendWebhook(payload, {
      id: req.get('svix-id'),
      timestamp: req.get('svix-timestamp'),
      signature: req.get('svix-signature')
    });
    if (event.type !== 'email.received') return res.status(200).send('Ignored.');
    const meta = event.data || {};
    if (!meta.email_id) return res.status(200).send('Missing email id.');
    const result = await getReceivedEmail(meta.email_id);
    const email = result?.data || result;
    if (!email || result?.error) throw new Error(result?.error?.message || 'Unable to retrieve inbound email content.');
    const recipients = (meta.to || email.to || []).map((value) => String(value).toLowerCase());
    const primaryMailbox = mailboxForAddress(recipients[0]);
    const base = {
      provider: 'resend',
      providerEmailId: meta.email_id,
      direction: 'inbound',
      from: String(meta.from || email.from || 'unknown').slice(0, 320),
      to: recipients,
      cc: (meta.cc || email.cc || []).map(String),
      bcc: (meta.bcc || email.bcc || []).map(String),
      subject: String(meta.subject || email.subject || '(no subject)').slice(0, 998),
      text: String(email.text || ''),
      html: String(email.html || ''),
      preview: String(email.text || '').replace(/\s+/g, ' ').slice(0, 320),
      attachments: (meta.attachments || []).map(({ id, filename, content_type, size }) => ({ id, filename, contentType: content_type, size })),
      receivedAt: email.created_at ? new Date(email.created_at) : new Date(),
      threadId: email.headers?.['message-id'] || meta.email_id
    };
    const destinations = [primaryMailbox];
    if (primaryMailbox !== MAILBOXES.admin) destinations.push(MAILBOXES.admin);
    let isNewMessage = false;
    for (const mailbox of destinations) {
      const result = await MailMessage.updateOne(
        { providerEmailId: meta.email_id, mailbox },
        { $setOnInsert: { ...base, mailbox, folder: 'inbox', isRead: false } },
        { upsert: true }
      );
      if (result.upsertedCount) isNewMessage = true;
    }
    if (isNewMessage) {
      try {
        await sendMail({
          fromMailbox: MAILBOXES.info,
          to: MAILBOXES.admin,
          subject: 'New email received · ' + base.subject,
          text: [
            'A new message has arrived in Rashid Mail.',
            '',
            'Mailbox: ' + primaryMailbox,
            'From: ' + base.from,
            'Subject: ' + base.subject,
            '',
            'Sign in to the Rashid Golo administration dashboard and open Rashid Mail to read and reply.'
          ].join('\\n'),
          idempotencyKey: 'rashid-mail-alert-' + meta.email_id
        });
      } catch (notificationError) {
        console.error('Rashid Mail admin notification failed:', notificationError.message);
      }
    }
    return res.status(200).send('Received.');
  } catch (error) {
    if (/signature|timestamp|webhook/i.test(error.message || '')) return res.status(400).send('Invalid webhook signature.');
    console.error('Resend inbound webhook failed:', error.message);
    return res.status(500).send('Unable to process inbound email.');
  }
});

export default router;
