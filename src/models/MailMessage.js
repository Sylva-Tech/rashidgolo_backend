import mongoose from 'mongoose';

const mailMessageSchema = new mongoose.Schema({
  provider: { type: String, enum: ['resend'], default: 'resend', index: true },
  providerEmailId: { type: String, default: null },
  mailbox: { type: String, required: true, lowercase: true, trim: true, index: true },
  direction: { type: String, enum: ['inbound', 'outbound'], required: true, index: true },
  folder: { type: String, enum: ['inbox', 'sent', 'outbox', 'drafts', 'spam', 'trash', 'archive'], default: 'inbox', index: true },
  from: { type: String, required: true, trim: true },
  to: { type: [String], default: [] },
  cc: { type: [String], default: [] },
  bcc: { type: [String], default: [] },
  replyTo: { type: [String], default: [] },
  subject: { type: String, default: '(no subject)', maxlength: 998 },
  text: { type: String, default: '' },
  html: { type: String, default: '' },
  preview: { type: String, default: '', maxlength: 320 },
  attachments: { type: [mongoose.Schema.Types.Mixed], default: [] },
  isRead: { type: Boolean, default: false, index: true },
  readAt: Date,
  sentAt: Date,
  receivedAt: Date,
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
  inReplyTo: { type: String, default: null },
  threadId: { type: String, default: null, index: true },
  lastError: { type: String, default: null }
}, { timestamps: true });

mailMessageSchema.index({ providerEmailId: 1, mailbox: 1 }, { unique: true, sparse: true });
mailMessageSchema.index({ mailbox: 1, folder: 1, createdAt: -1 });
mailMessageSchema.index({ mailbox: 1, subject: 'text', from: 'text', text: 'text' });

export default mongoose.model('MailMessage', mailMessageSchema);
