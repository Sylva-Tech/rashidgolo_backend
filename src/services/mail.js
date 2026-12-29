import { MAILBOXES, sendMail } from './resend.js';

export async function sendEnquiryNotification(enquiry) {
  try {
    await sendMail({
      fromMailbox: MAILBOXES.support,
      to: MAILBOXES.support,
      cc: [MAILBOXES.admin],
      replyTo: enquiry.email || undefined,
      subject: `Website enquiry: ${enquiry.name}`,
      text: [`Name: ${enquiry.name}`, `Phone: ${enquiry.phone}`, `Email: ${enquiry.email || 'Not provided'}`, `Product: ${enquiry.product || 'Not specified'}`, '', enquiry.message].join('\n')
    });
    return true;
  } catch (error) {
    console.warn('Resend is not configured or enquiry notification failed:', error.message);
    return false;
  }
}

export async function sendAdminMessage({ to, subject, text }) {
  const isPasswordReset = /password reset|reset your password/i.test(subject || '');
  await sendMail({
    fromMailbox: isPasswordReset ? MAILBOXES.resetpassword : MAILBOXES.info,
    to,
    cc: isPasswordReset ? [] : [MAILBOXES.admin],
    subject,
    text
  });
}

export async function sendOrderNotification(order) {
  try {
    const lines = order.items.map((item) => `${item.quantity} × ${item.name} — ${item.priceOnRequest || item.unitPrice == null ? 'Price on request' : `KSh ${item.unitPrice.toLocaleString('en-KE')}`}`);
    await sendMail({
      fromMailbox: MAILBOXES.orders,
      to: MAILBOXES.orders,
      cc: [MAILBOXES.admin],
      replyTo: order.email || undefined,
      subject: `New website quote request ${order.reference}`,
      text: [`Reference: ${order.reference}`, `Name: ${order.customerName}`, `Phone: ${order.phone}`, `Email: ${order.email || 'Not provided'}`, '', 'Items:', ...lines, '', `Customer note: ${order.customerNote || 'None'}`].join('\n')
    });
    return true;
  } catch (error) {
    console.warn('Resend is not configured or order notification failed:', error.message);
    return false;
  }
}
