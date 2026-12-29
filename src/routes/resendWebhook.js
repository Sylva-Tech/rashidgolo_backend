import { Router } from 'express';
import { getResend, mailboxForAddress, MAILBOXES } from '../services/resend.js';
import MailMessage from '../models/MailMessage.js';

const router = Router();

router.post('/', async (req, res) => {
  try {
    if (!process.env.RESEND_WEBHOOK_SECRET) return res.status(503).send('Webhook is not configured.');
    const payload = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const event = getResend().webhooks.verify({
      payload,
      headers: {
        id: req.get('svix-id'),
        timestamp: req.get('svix-timestamp'),
        signature: req.get('svix-signature')
      },
      secret: process.env.RESEND_WEBHOOK_SECRET
    });
    if (event.type !== 'email.received') return res.status(200).send('Ignored.');
    const meta = event.data || {};
    if (!meta.email_id) return res.status(200).send('Missing email id.');
    const { data: email, error } = await getResend().emails.receiving.get(meta.email_id);
    if (error || !email) throw new Error(error?.message || 'Unable to retrieve inbound email content.');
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
    for (const mailbox of destinations) {
      await MailMessage.updateOne(
        { providerEmailId: meta.email_id, mailbox },
        { $setOnInsert: { ...base, mailbox, folder: 'inbox', isRead: false } },
        { upsert: true }
      );
    }
    return res.status(200).send('Received.');
  } catch (error) {
    if (/signature|timestamp|webhook/i.test(error.message || '')) return res.status(400).send('Invalid webhook signature.');
    console.error('Resend inbound webhook failed:', error.message);
    return res.status(500).send('Unable to process inbound email.');
  }
});

export default router;
