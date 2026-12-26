import nodemailer from 'nodemailer';

let transporter;
function getTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD) return null;
  if (!transporter) transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
  });
  return transporter;
}

export async function sendEnquiryNotification(enquiry) {
  const mailer = getTransporter();
  if (!mailer) {
    console.warn('SMTP is not configured; enquiry saved without email notification.');
    return false;
  }
  await mailer.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: process.env.CONTACT_TO || 'rashidgolo44@gmail.com',
    replyTo: enquiry.email || undefined,
    subject: `Website enquiry: ${enquiry.name}`,
    text: [`Name: ${enquiry.name}`, `Phone: ${enquiry.phone}`, `Email: ${enquiry.email || 'Not provided'}`, `Product: ${enquiry.product || 'Not specified'}`, '', enquiry.message].join('\n')
  });
  return true;
}

export async function sendAdminMessage({ to, subject, text }) {
  const mailer = getTransporter();
  if (!mailer) throw new Error('SMTP is not configured, so secure administrator email cannot be sent.');
  await mailer.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    text
  });
}

export async function sendOrderNotification(order) {
  const mailer = getTransporter();
  if (!mailer) {
    console.warn('SMTP is not configured; order quote saved without email notification.');
    return false;
  }
  const lines = order.items.map((item) => `${item.quantity} × ${item.name} — ${item.priceOnRequest || item.unitPrice == null ? 'Price on request' : `KSh ${item.unitPrice.toLocaleString('en-KE')}`}`);
  await mailer.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: process.env.CONTACT_TO || 'rashidgolo44@gmail.com',
    replyTo: order.email || undefined,
    subject: `New website quote request ${order.reference}`,
    text: [`Reference: ${order.reference}`, `Name: ${order.customerName}`, `Phone: ${order.phone}`, `Email: ${order.email || 'Not provided'}`, '', 'Items:', ...lines, '', `Customer note: ${order.customerNote || 'None'}`].join('\n')
  });
  return true;
}
