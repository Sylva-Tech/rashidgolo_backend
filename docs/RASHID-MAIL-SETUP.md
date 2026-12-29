# Rashid Mail — Resend setup

Rashid Mail uses the backend database for its message store and Resend for outbound delivery and inbound email processing. It is not an IMAP mailbox service.

## Mail addresses

- info@rashidgolo.co.ke — general enquiries
- support@rashidgolo.co.ke — customer support and website enquiries
- sales@rashidgolo.co.ke — sales and quotations
- orders@rashidgolo.co.ke — order and quote notifications
- admin@rashidgolo.co.ke — administrator copies and administration
- resetpassword@rashidgolo.co.ke — private password recovery messages

Normal business correspondence is copied to admin@rashidgolo.co.ke. Password-reset messages are deliberately excluded from administrator copies.

## Render environment

Add these secrets to the Rashid Golo backend web service in Render:

- RESEND_API_KEY — a Resend API key with email sending and receiving access.
- RESEND_WEBHOOK_SECRET — the signing secret for the inbound email webhook.

Never commit either value or paste it into source code. Keep the existing JWT_SECRET and MONGODB_URI unchanged.

## Resend domain setup

1. In Resend, add and verify the domain rashidgolo.co.ke.
2. Copy the exact SPF/DKIM records Resend generates into Cloudflare DNS. Use DNS-only records and do not guess record names or values.
3. Enable inbound/receiving for the domain in Resend.
4. Add the MX record supplied by Resend for rashidgolo.co.ke. Review any existing MX records before changing them: receiving on the root domain routes incoming mail for the domain to Resend.
5. In Resend, create a webhook for the event `email.received` pointing to:
   `https://api.rashidgolo.co.ke/api/v1/webhooks/resend`
6. Copy the webhook signing secret into Render as RESEND_WEBHOOK_SECRET.
7. Send a test email to info@rashidgolo.co.ke and confirm it appears in the Rashid Mail inbox after the webhook is delivered.

## Backend API

All management routes require an authenticated administrator session and the matching permission.

- GET `/api/v1/admin/mail/mailboxes`
- GET `/api/v1/admin/mail/messages?mailbox=info%40rashidgolo.co.ke&folder=inbox`
- GET `/api/v1/admin/mail/messages/:id`
- POST `/api/v1/admin/mail/send`
- PATCH `/api/v1/admin/mail/messages/:id/folder`
- PATCH `/api/v1/admin/mail/messages/:id/read`
- DELETE `/api/v1/admin/mail/messages/:id`
- POST `/api/v1/admin/mail/messages/:id/restore`

Permissions available to assign to staff are `mail.view`, `mail.send`, and `mail.manage`. Super administrators have full access.

## Current implementation boundary

The backend stores inbound messages, sends outbound messages, tracks Sent and Inbox records, and supports folder changes, read/unread, trash and restore. The admin frontend still needs its Rashid Mail workspace UI. Draft editing, attachments and scheduled sending are not enabled in this first backend release.
