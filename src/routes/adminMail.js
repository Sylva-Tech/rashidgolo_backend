import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import MailMessage from '../models/MailMessage.js';
import AdminUser from '../models/AdminUser.js';
import SecureMailMessage from '../models/SecureMailMessage.js';
import { authorize } from '../middleware/auth.js';
import { MAILBOXES, sendMail } from '../services/resend.js';

const router = Router();
const folders = ['inbox', 'sent', 'outbox', 'drafts', 'spam', 'trash', 'archive'];
const addresses = new Set(Object.values(MAILBOXES));
const emailList = z.union([z.string().email().max(320), z.array(z.string().email().max(320)).min(1).max(30)]);

router.get('/mailboxes', authorize('mail.view'), (_req, res) => {
  res.json({ items: Object.entries(MAILBOXES).map(([key, address]) => ({ key, address })) });
});

router.get('/messages', authorize('mail.view'), async (req, res, next) => {
  try {
    const mailbox = String(req.query.mailbox || MAILBOXES.info).toLowerCase();
    const folder = String(req.query.folder || 'inbox').toLowerCase();
    if (!addresses.has(mailbox) || !folders.includes(folder)) return res.status(400).json({ message: 'Choose a valid mailbox and folder.' });
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const filter = { mailbox, folder };
    if (req.query.read === 'unread') filter.isRead = false;
    else if (req.query.read === 'read') filter.isRead = true;
    if (req.query.q) filter.$text = { $search: String(req.query.q).slice(0, 100) };
    const [items, total, unread] = await Promise.all([
      MailMessage.find(filter).select('-html -text').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      MailMessage.countDocuments(filter),
      MailMessage.countDocuments({ mailbox, folder: 'inbox', isRead: false })
    ]);
    res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) }, unread });
  } catch (error) { next(error); }
});


router.patch('/messages/bulk', authorize('mail.manage'), async (req, res, next) => {
  try {
    const body = z.object({
      mailbox: z.string().email().refine((value) => addresses.has(value.toLowerCase()), 'Choose a Rashid Golo mailbox.'),
      folder: z.enum(folders),
      action: z.enum(['read', 'unread', 'archive', 'trash']),
      ids: z.array(z.string().refine(mongoose.isValidObjectId, 'Invalid message ID.')).max(100).default([]),
      all: z.boolean().default(false)
    }).refine((value) => value.all || value.ids.length > 0, 'Select messages or choose an all-messages action.').parse(req.body);
    const filter = { mailbox: body.mailbox.toLowerCase(), folder: body.folder };
    if (!body.all) filter._id = { $in: body.ids };
    const update = body.action === 'read'
      ? { $set: { isRead: true, readAt: new Date() } }
      : body.action === 'unread'
        ? { $set: { isRead: false, readAt: null } }
        : { $set: { folder: body.action === 'archive' ? 'archive' : 'trash' } };
    const result = await MailMessage.updateMany(filter, update);
    const actionLabel = { read: 'marked as read', unread: 'marked as unread', archive: 'archived', trash: 'moved to Trash' }[body.action];
    res.json({ matched: result.matchedCount ?? result.n ?? 0, modified: result.modifiedCount ?? result.nModified ?? 0, message: `Messages ${actionLabel}.` });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues.map((issue) => issue.message).join(' ') });
    next(error);
  }
});

router.get('/messages/:id', authorize('mail.view'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid message.' });
    const message = await MailMessage.findById(req.params.id).lean();
    if (!message) return res.status(404).json({ message: 'Message not found.' });
    message.isRead = true;
    await MailMessage.updateMany(message.providerEmailId ? { provider: message.provider, providerEmailId: message.providerEmailId } : { _id: message._id }, { $set: { isRead: true, readAt: new Date() } });
    res.json({ item: message });
  } catch (error) { next(error); }
});

router.post('/send', authorize('mail.send'), async (req, res, next) => {
  try {
    const body = z.object({
      mailbox: z.string().email().refine((value) => addresses.has(value.toLowerCase()), 'Choose a Rashid Golo mailbox.'),
      to: emailList,
      cc: z.array(z.string().email().max(320)).max(30).default([]),
      bcc: z.array(z.string().email().max(320)).max(30).default([]),
      replyTo: z.string().email().max(320).optional(),
      subject: z.string().trim().min(1).max(998),
      text: z.string().max(100000).optional(),
      html: z.string().max(200000).optional()
    }).refine((value) => value.text || value.html, 'Provide a text or HTML message.').parse(req.body);
    const mailbox = body.mailbox.toLowerCase();
    // Respect only CC recipients explicitly supplied by the sender. Never add the admin mailbox automatically.
    const cc = [...new Set(body.cc.map((address) => address.toLowerCase()))];
    const sent = await sendMail({
      fromMailbox: mailbox,
      to: body.to,
      cc,
      bcc: body.bcc,
      replyTo: body.replyTo,
      subject: body.subject,
      text: body.text,
      html: body.html,
      idempotencyKey: `rashid-mail-${req.admin.id}-${Date.now()}`
    });
    const to = Array.isArray(body.to) ? body.to : [body.to];
    const record = await MailMessage.create({
      providerEmailId: sent?.id || null,
      mailbox,
      direction: 'outbound',
      folder: 'sent',
      from: mailbox,
      to,
      cc,
      bcc: body.bcc,
      replyTo: body.replyTo ? [body.replyTo] : [],
      subject: body.subject,
      text: body.text || '',
      html: body.html || '',
      preview: String(body.text || '').replace(/\s+/g, ' ').slice(0, 320),
      sentAt: new Date(),
      createdBy: req.admin._id,
      threadId: sent?.id || undefined
    });
    res.status(201).json({ item: record, message: 'Email accepted by Resend.' });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues.map((issue) => issue.message).join(' ') });
    next(error);
  }
});

router.patch('/messages/:id/folder', authorize('mail.manage'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid message.' });
    const body = z.object({ folder: z.enum(folders) }).parse(req.body);
    const item = await MailMessage.findByIdAndUpdate(req.params.id, { $set: { folder: body.folder } }, { new: true }).select('-html -text');
    if (!item) return res.status(404).json({ message: 'Message not found.' });
    res.json({ item });
  } catch (error) { next(error); }
});

router.patch('/messages/:id/read', authorize('mail.manage'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid message.' });
    const body = z.object({ isRead: z.boolean() }).parse(req.body);
    const item = await MailMessage.findByIdAndUpdate(req.params.id, { $set: { isRead: body.isRead, readAt: body.isRead ? new Date() : null } }, { new: true }).select('-html -text');
    if (!item) return res.status(404).json({ message: 'Message not found.' });
    res.json({ item });
  } catch (error) { next(error); }
});

router.delete('/messages/:id', authorize('mail.manage'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid message.' });
    const item = await MailMessage.findByIdAndUpdate(req.params.id, { $set: { folder: 'trash' } }, { new: true }).select('-html -text');
    if (!item) return res.status(404).json({ message: 'Message not found.' });
    res.json({ item });
  } catch (error) { next(error); }
});

router.post('/messages/:id/restore', authorize('mail.manage'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid message.' });
    const item = await MailMessage.findByIdAndUpdate({ _id: req.params.id, folder: 'trash' }, { $set: { folder: 'inbox' } }, { new: true }).select('-html -text');
    if (!item) return res.status(404).json({ message: 'Trashed message not found.' });
    res.json({ item });
  } catch (error) { next(error); }
});


const secureMailAccess = (user) => user?.role === 'super-admin' || (user?.permissions || []).some((permission) => ['mail.view', 'mail.manage', '*'].includes(permission));

router.get('/secure/recipients', authorize('mail.view'), async (req, res, next) => {
  try {
    const [admins, currentAdmin] = await Promise.all([
      AdminUser.find({ active: true }).select('name email role permissions +secureMailPublicKey +secureMailSigningPublicKey').lean(),
      AdminUser.findById(req.admin._id).select('+secureMailPublicKey +secureMailSigningPublicKey').lean()
    ]);
    const eligible = admins.filter(secureMailAccess);
    res.set('Cache-Control', 'no-store');
    res.json({
      currentAdminId: String(req.admin._id),
      keyReady: Boolean(currentAdmin?.secureMailPublicKey && currentAdmin?.secureMailSigningPublicKey),
      recipients: eligible.map((admin) => ({
        id: String(admin._id), name: admin.name, email: admin.email,
        publicKey: admin.secureMailPublicKey || null,
        signingPublicKey: admin.secureMailSigningPublicKey || null,
        keyReady: Boolean(admin.secureMailPublicKey && admin.secureMailSigningPublicKey)
      }))
    });
  } catch (error) { next(error); }
});

router.get('/secure/keys/me', authorize('mail.view'), async (req, res, next) => {
  try {
    const admin = await AdminUser.findById(req.admin._id)
      .select('+secureMailPublicKey +secureMailSigningPublicKey +secureMailPrivateKeyCiphertext +secureMailPrivateKeyIv +secureMailPrivateKeySalt +secureMailKdfIterations')
      .lean();
    if (!admin) return res.status(404).json({ message: 'Administrator account not found.' });
    res.set('Cache-Control', 'no-store');
    res.json({
      keyReady: Boolean(admin.secureMailPublicKey && admin.secureMailSigningPublicKey && admin.secureMailPrivateKeyCiphertext),
      publicKey: admin.secureMailPublicKey || null,
      signingPublicKey: admin.secureMailSigningPublicKey || null,
      encryptedPrivateKey: admin.secureMailPrivateKeyCiphertext || null,
      privateKeyIv: admin.secureMailPrivateKeyIv || null,
      privateKeySalt: admin.secureMailPrivateKeySalt || null,
      kdfIterations: admin.secureMailKdfIterations || 310000,
      createdAt: admin.secureMailKeyCreatedAt || null
    });
  } catch (error) { next(error); }
});

router.put('/secure/keys/me', authorize('mail.view'), async (req, res, next) => {
  try {
    const body = z.object({
      publicKey: z.object({ kty: z.literal('RSA'), n: z.string().min(100).max(2000), e: z.string().min(2).max(20), alg: z.literal('RSA-OAEP-256'), ext: z.boolean().optional(), key_ops: z.array(z.string()).optional() }).passthrough(),
      signingPublicKey: z.object({ kty: z.literal('RSA'), n: z.string().min(100).max(2000), e: z.string().min(2).max(20), alg: z.literal('PS256'), ext: z.boolean().optional(), key_ops: z.array(z.string()).optional() }).passthrough(),
      encryptedPrivateKey: z.string().min(100).max(12000),
      privateKeyIv: z.string().min(16).max(100),
      privateKeySalt: z.string().min(16).max(100),
      kdfIterations: z.number().int().min(250000).max(1000000)
    }).strict().parse(req.body);
    const admin = await AdminUser.findById(req.admin._id).select('+secureMailPublicKey +secureMailSigningPublicKey');
    if (!admin) return res.status(404).json({ message: 'Administrator account not found.' });
    if (admin.secureMailPublicKey || admin.secureMailSigningPublicKey) return res.status(409).json({ message: 'An encryption key is already registered. Use the original recovery phrase to unlock it; key replacement is disabled to protect access to existing messages.' });
    admin.secureMailPublicKey = body.publicKey;
    admin.secureMailSigningPublicKey = body.signingPublicKey;
    admin.secureMailPrivateKeyCiphertext = body.encryptedPrivateKey;
    admin.secureMailPrivateKeyIv = body.privateKeyIv;
    admin.secureMailPrivateKeySalt = body.privateKeySalt;
    admin.secureMailKdfIterations = body.kdfIterations;
    admin.secureMailKeyCreatedAt = new Date();
    await admin.save();
    res.status(201).json({ message: 'Your encrypted-mail key is registered. Keep your recovery phrase safe.' });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues.map((issue) => issue.message).join(' ') });
    next(error);
  }
});

router.post('/secure/messages', authorize('mail.send'), async (req, res, next) => {
  try {
    const body = z.object({
      recipientIds: z.array(z.string().refine(mongoose.isValidObjectId, 'Invalid administrator.')).min(1).max(50),
      ciphertext: z.string().min(20).max(800000),
      iv: z.string().min(12).max(100),
      signature: z.string().min(100).max(2000),
      wrappedKeys: z.array(z.object({
        recipientId: z.string().refine(mongoose.isValidObjectId, 'Invalid key recipient.'),
        encryptedKey: z.string().min(20).max(2000)
      })).min(1).max(50)
    }).strict().parse(req.body);
    const recipientIds = [...new Set([...body.recipientIds, String(req.admin._id)])];
    const admins = await AdminUser.find({ _id: { $in: recipientIds }, active: true }).select('name email role permissions +secureMailPublicKey +secureMailSigningPublicKey').lean();
    if (admins.length !== recipientIds.length || admins.some((admin) => !secureMailAccess(admin) || (!admin.secureMailPublicKey || !admin.secureMailSigningPublicKey))) {
      return res.status(400).json({ message: 'Every recipient, including you, must be an active administrator with mail access and a registered encryption key.' });
    }
    const wrapped = new Map(body.wrappedKeys.map((entry) => [entry.recipientId, entry.encryptedKey]));
    if (recipientIds.some((id) => !wrapped.has(id)) || wrapped.size !== recipientIds.length) {
      return res.status(400).json({ message: 'A separate encrypted message key is required for every recipient.' });
    }
    const item = await SecureMailMessage.create({
      sender: req.admin._id,
      recipients: recipientIds,
      ciphertext: body.ciphertext,
      iv: body.iv,
      signature: body.signature,
      wrappedKeys: recipientIds.map((recipient) => ({ recipient, encryptedKey: wrapped.get(recipient) }))
    });
    res.status(201).json({ item: { id: String(item._id), createdAt: item.createdAt }, message: 'Encrypted message sent to authorised administrators.' });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues.map((issue) => issue.message).join(' ') });
    next(error);
  }
});

router.get('/secure/messages', authorize('mail.view'), async (req, res, next) => {
  try {
    const folder = req.query.folder === 'sent' ? 'sent' : 'inbox';
    const filter = folder === 'sent'
      ? { sender: req.admin._id }
      : { recipients: req.admin._id };
    const items = await SecureMailMessage.find(filter)
      .select('sender recipients ciphertext iv signature wrappedKeys readBy createdAt updatedAt')
      .populate('sender', 'name email +secureMailSigningPublicKey')
      .populate('recipients', 'name email')
      .sort({ createdAt: -1 }).limit(100).lean();
    res.set('Cache-Control', 'no-store');
    res.json({ items: items.map((item) => ({
      id: String(item._id), sender: item.sender,
      recipients: item.recipients, ciphertext: item.ciphertext, iv: item.iv, signature: item.signature,
      encryptedKey: item.wrappedKeys.find((entry) => String(entry.recipient?._id || entry.recipient) === String(req.admin._id))?.encryptedKey || null,
      read: (item.readBy || []).some((id) => String(id) === String(req.admin._id)),
      createdAt: item.createdAt
    })) });
  } catch (error) { next(error); }
});

router.patch('/secure/messages/:id/read', authorize('mail.view'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid encrypted message.' });
    const item = await SecureMailMessage.findOneAndUpdate(
      { _id: req.params.id, recipients: req.admin._id },
      { $addToSet: { readBy: req.admin._id } }, { new: true }
    ).select('_id');
    if (!item) return res.status(404).json({ message: 'Encrypted message not found.' });
    res.json({ message: 'Read status updated.' });
  } catch (error) { next(error); }
});

export default router;
