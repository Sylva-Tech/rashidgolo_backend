import { Router } from 'express';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Brand from '../models/Brand.js';
import AdminUser from '../models/AdminUser.js';
import Enquiry from '../models/Enquiry.js';
import Advertisement from '../models/Advertisement.js';
import TickerMessage from '../models/TickerMessage.js';
import WebsiteSettings from '../models/WebsiteSettings.js';
import Service from '../models/Service.js';
import Booking from '../models/Booking.js';
import AnalyticsEvent from '../models/AnalyticsEvent.js';
import AuditLog from '../models/AuditLog.js';
import MediaAsset from '../models/MediaAsset.js';
import AdminInvite from '../models/AdminInvite.js';
import PasswordResetToken from '../models/PasswordResetToken.js';
import Payment from '../models/Payment.js';
import Order from '../models/Order.js';
import { authenticate, authorize, permissionsForRole } from '../middleware/auth.js';
import { sendAdminMessage, sendEnquiryNotification, sendOrderNotification } from '../services/mail.js';
import { getCloudinary, uploadImage } from '../services/cloudinary.js';
import adminMailRouter from './adminMail.js';
import { getSheetsSyncStatus, syncProductsFromSheet, exportProductToSheet } from '../services/googleSheetsSync.js';

import customerRouter, { optionalCustomer, Customer } from './customer.js';
const router = Router();
router.use('/customer', customerRouter);
const publicRouter = Router();
const adminRouter = Router();
const slugify = (value) => String(value || '').trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const paging = (req) => ({ page: Math.max(1, Number(req.query.page) || 1), limit: Math.min(100, Math.max(1, Number(req.query.limit) || 24)) });
const safeObject = (obj) => Object.fromEntries(Object.entries(obj).filter(([key]) => !key.startsWith('$') && !key.includes('.')));
const parseBoolean = (value) => value === true || value === 'true' || value === 'on' || value === '1';
const safePublicUrl = (value) => {
  if (typeof value !== 'string' || !value) return true;
  if (value.startsWith('/') && !value.startsWith('//') || value.startsWith('#')) return true;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
};
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const createSchema = z.object({ name: z.string().trim().min(1).max(100), phone: z.string().trim().min(4).max(30), email: z.string().trim().email().max(150).optional().or(z.literal('')), product: z.string().max(160).optional(), message: z.string().trim().min(1).max(2000), website: z.string().optional() });
const eventSchema = z.object({ type: z.enum(['page-view','product-view','whatsapp-click','call-click','ad-impression','ad-click','ticker-click']), path: z.string().max(300).optional(), resourceId: z.string().max(150).optional() });
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const authCookieOptions = () => { const secure = process.env.NODE_ENV === 'production'; return { httpOnly: true, secure, sameSite: secure ? 'none' : 'lax', path: '/' }; };
const permissionNames = new Set(['home.live.view','home.live.edit','home.flip.view','home.flip.edit','home.planner.view','home.planner.edit','home.categories.view','home.categories.edit','products.view','products.create','products.edit','products.delete','categories.manage','media.manage','ads.view','ads.create','ads.edit','ads.delete','enquiries.view','enquiries.manage','bookings.manage','orders.view','orders.manage','payments.view','payments.manage','settings.manage','users.manage','reports.view','mail.view','mail.manage','mail.send']);
adminRouter.use('/mail', adminMailRouter);

const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024, files: 8 }, fileFilter: (_req, file, callback) => callback(null, ['image/jpeg','image/png','image/webp','image/avif'].includes(file.mimetype)) });

function validate(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) {
    const error = new Error(result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join(', '));
    error.status = 400;
    throw error;
  }
  return result.data;
}

function normalizeProductImages(input) {
  const message = 'Provide between 1 and 5 valid HTTP(S) image links, separated by commas or new lines.';
  if (typeof input === 'string') {
    const text = input.trim();
    if (text.startsWith('[') || text.startsWith('{')) {
      try { input = JSON.parse(text); } catch { throw new Error(message); }
    } else input = text.split(/[\r\n,]+/).map(url => url.trim()).filter(Boolean);
  }
  if (!Array.isArray(input) || input.length < 1 || input.length > 5) throw new Error(message);
  return input.map((entry, index) => {
    const image = typeof entry === 'string' ? { url: entry } : entry;
    if (!image || typeof image.url !== 'string') throw new Error(message);
    const url = image.url.trim();
    try { const parsed = new URL(url); if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error(); } catch { throw new Error(message); }
    return { url, alt: typeof image.alt === 'string' ? image.alt : '', isPrimary: typeof entry === 'string' ? index === 0 : Boolean(image.isPrimary) };
  });
}

function productAvailability(value) { return ['in_stock','available','low_stock'].includes(value) ? (value === 'low_stock' ? 'low_stock' : 'in_stock') : 'out_of_stock'; }
function priceValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
function productPricing(item) {
  const salePrice = priceValue(item?.price);
  const regularPrice = priceValue(item?.originalPrice);
  const hasDiscount = salePrice !== null && regularPrice !== null && regularPrice > salePrice;
  return {
    salePrice,
    regularPrice: hasDiscount ? regularPrice : null,
    hasDiscount,
    discountPercent: hasDiscount ? Math.min(99, Math.round(((regularPrice - salePrice) / regularPrice) * 100)) : 0,
    savingsAmount: hasDiscount ? regularPrice - salePrice : 0
  };
}
function publicProduct(item) {
  if (!item) return item;
  const pricing = productPricing(item);
  return { ...item, price: pricing.salePrice, originalPrice: pricing.regularPrice, ...pricing, availability: productAvailability(item.availability) };
}
function itemResponse(items, total, page, limit) {
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

// Authentication with httpOnly cookie; secure cookie flags are enabled in production.
publicRouter.post('/auth/login', handle(async (req, res) => {
  const body = validate(z.object({ email: z.string().email().max(150), password: z.string().min(1).max(200) }), req.body);
  const turnstileToken = req.body.turnstileToken;
  if (typeof turnstileToken !== 'string' || !turnstileToken || turnstileToken.length > 2048) return res.status(400).json({message:'Please complete the human verification.'});
  if (!process.env.TURNSTILE_SECRET_KEY) return res.status(503).json({message:'Human verification is not configured. Please contact support.'});
  let verification;
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({secret:process.env.TURNSTILE_SECRET_KEY,response:turnstileToken}),signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('Turnstile verification unavailable');
    verification = await response.json();
  } catch { return res.status(503).json({message:'Human verification is temporarily unavailable. Please try again.'}); }
  if (verification.success !== true || verification.action !== 'login' || !['rashidgolo.co.ke','www.rashidgolo.co.ke'].includes(verification.hostname)) return res.status(403).json({message:'Human verification failed or expired. Please try again.'});
  const email = body.email.trim().toLowerCase();
  const staff = await AdminUser.findOne({ email, active: true }).select('+passwordHash');
  if (staff && await argon2.verify(staff.passwordHash, body.password)) {
    staff.lastLoginAt = new Date(); await staff.save();
    const token = jwt.sign({ sub: staff.id, sv: staff.sessionVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '8h', issuer: 'rashid-golo-api', audience: 'rashid-golo-admin' });
    try { await AuditLog.create({ actor: staff._id, action: 'login', resource: 'authentication', ip: req.ip }); } catch (error) { console.error('Unable to record staff login audit:', error); }
    res.cookie('admin_session', token, { ...authCookieOptions(), maxAge: 8 * 60 * 60 * 1000 });
    return res.json({ user: { id: staff.id, name: staff.name, email: staff.email, role: staff.role, permissions: [...new Set([...permissionsForRole(staff.role), ...staff.permissions])] } });
  }
  const customer = await Customer.findOne({ email }).select('+passwordHash');
  if (!customer || !await argon2.verify(customer.passwordHash, body.password)) return res.status(401).json({ message: 'Email or password is incorrect.' });
  if (customer.emailVerified!==true) return res.status(403).json({message:'Verify your email before signing in.'});
  const token = jwt.sign({ sub: customer.id, sv: customer.sessionVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '7d', issuer: 'rashid-golo-api', audience: 'rashid-golo-customer' });
  res.cookie('customer_session', token, { ...authCookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });
  return res.json({ user: { id: customer.id, name: customer.name, username: customer.username || '', avatarUrl: customer.avatarUrl || '', email: customer.email, phone: customer.phone, role: 'customer' } });
}));
publicRouter.get('/auth/session', handle(async (req, res) => {
  const verifySession = (token, audience) => {
    if (!token) return null;
    try { return jwt.verify(token, process.env.JWT_SECRET, { issuer: 'rashid-golo-api', audience }); }
    catch { return null; }
  };
  const admin = verifySession(req.cookies?.admin_session, 'rashid-golo-admin');
  if (admin) {
    const staff = await AdminUser.findById(admin.sub).select('name email role permissions active sessionVersion');
    if (staff?.active && admin.sv === (staff.sessionVersion || 0)) return res.json({ user: { id: staff.id, name: staff.name, email: staff.email, role: staff.role, permissions: [...new Set([...permissionsForRole(staff.role), ...staff.permissions])] } });
  }
  const customerSession = verifySession(req.cookies?.customer_session, 'rashid-golo-customer');
  if (customerSession) {
    const customer = await Customer.findById(customerSession.sub);
    if (customer && customer.emailVerified===true && customerSession.sv === (customer.sessionVersion || 0)) return res.json({ user: { id: customer.id, name: customer.name, username: customer.username || '', avatarUrl: customer.avatarUrl || '', email: customer.email, phone: customer.phone, role: 'customer' } });
  }
  return res.status(401).json({ message: 'Please sign in.' });
}));
publicRouter.post('/auth/logout', handle(async (req, res) => {
  const adminToken = req.cookies?.admin_session;
  if (adminToken) try { const p = jwt.verify(adminToken, process.env.JWT_SECRET, { issuer: 'rashid-golo-api', audience: 'rashid-golo-admin' }); await AdminUser.updateOne({ _id: p.sub, sessionVersion: p.sv }, { $inc: { sessionVersion: 1 } }); } catch {}
  const customerToken = req.cookies?.customer_session;
  if (customerToken) try { const p = jwt.verify(customerToken, process.env.JWT_SECRET, { issuer: 'rashid-golo-api', audience: 'rashid-golo-customer' }); await Customer.updateOne({ _id: p.sub, sessionVersion: p.sv }, { $inc: { sessionVersion: 1 } }); } catch {}
  res.clearCookie('admin_session', authCookieOptions());
  res.clearCookie('customer_session', authCookieOptions()); res.status(204).end();
}));

publicRouter.get('/auth/account/orders',authenticate,handle(async(req,res)=>{const customer=await Customer.findOne({email:req.admin.email}).select('_id');const items=customer?await Order.find({customer:customer._id}).select('reference status createdAt items').sort({createdAt:-1}).limit(50).lean():[];res.json({items});}));
publicRouter.get('/auth/account/saved',authenticate,handle(async(req,res)=>{const items=await Product.find({_id:{$in:req.admin.savedProducts||[]},status:'published'}).select('name slug images').lean();res.json({items});}));
publicRouter.post('/auth/account/saved/:id',authenticate,handle(async(req,res)=>{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid product.'});if(!await Product.exists({_id:req.params.id,status:'published'}))return res.status(404).json({message:'Product not found.'});const exists=(req.admin.savedProducts||[]).some(x=>String(x)===req.params.id);await AdminUser.updateOne({_id:req.admin._id},exists?{$pull:{savedProducts:req.params.id}}:{$addToSet:{savedProducts:req.params.id}});res.json({saved:!exists});}));
publicRouter.get('/auth/me', authenticate, (req, res) => res.json({ user: { id: req.admin.id, name: req.admin.name, email: req.admin.email, role: req.admin.role, permissions: [...new Set([...permissionsForRole(req.admin.role), ...req.admin.permissions])] } }));
publicRouter.post('/auth/accept-invitation', handle(async (req, res) => {
  const body = validate(z.object({ token: z.string().min(32).max(200), password: z.string().min(14).max(200) }), req.body);
  const invite = await AdminInvite.findOne({ tokenHash: tokenHash(body.token), expiresAt: { $gt: new Date() }, acceptedAt: null });
  if (!invite) return res.status(400).json({ message: 'This invitation is invalid or has expired.' });
  const passwordHash = await argon2.hash(body.password, { type: argon2.argon2id });
  await AdminUser.create({ name: invite.name, email: invite.email, role: invite.role, permissions: invite.permissions, passwordHash, active: true });
  invite.acceptedAt = new Date();
  await invite.save();
  res.status(201).json({ message: 'Administrator account created. You may now sign in.' });
}));
publicRouter.post('/auth/forgot-password', handle(async (req, res) => {
  const body = validate(z.object({ email: z.string().email().max(150) }), req.body);
  const user = await AdminUser.findOne({ email: body.email.toLowerCase(), active: true });
  if (user) {
    const token = randomBytes(32).toString('hex');
    await PasswordResetToken.findOneAndUpdate({ user: user._id }, { user: user._id, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 30 * 60 * 1000) }, { upsert: true, new: true });
    const resetUrl = `${process.env.FRONTEND_ORIGIN || 'http://localhost:5173'}/admin/reset-password?token=${encodeURIComponent(token)}`;
    try { await sendAdminMessage({ purpose: 'password-reset', to: user.email, subject: 'Rashid Golo administrator password reset', text: `Use this link within 30 minutes to reset your administrator password:\n${resetUrl}\n\nIf you did not request this, ignore this email.` }); }
    catch (error) { console.error('Password reset email failed:', error.message); }
  }
  res.json({ message: 'If an active account exists for that email, a reset link will be sent.' });
}));
publicRouter.post('/auth/reset-password', handle(async (req, res) => {
  const body = validate(z.object({ token: z.string().min(32).max(200), password: z.string().min(14).max(200) }), req.body);
  const reset = await PasswordResetToken.findOne({ tokenHash: tokenHash(body.token), expiresAt: { $gt: new Date() } });
  if (!reset) return res.status(400).json({ message: 'This reset link is invalid or has expired.' });
  await AdminUser.findByIdAndUpdate(reset.user, { $set: { passwordHash: await argon2.hash(body.password, { type: argon2.argon2id }) }, $inc: { sessionVersion: 1 } });
  await PasswordResetToken.deleteOne({ _id: reset._id });
  res.json({ message: 'Password updated. Please sign in.' });
}));

publicRouter.get('/products', handle(async (req, res) => {
  const { page, limit } = paging(req);
  const filter = { status: 'published' };
  if (req.query.featured === 'true') filter.featured = true;
  if (req.query.category) {
    let category = await Category.findOne({ slug: String(req.query.category) }).select('_id redirectTo published');
    if (category?.redirectTo) category = await Category.findById(category.redirectTo).select('_id published');
    if (category && !category.published) category = null;
    if (!category) return res.json(itemResponse([], 0, page, limit));
    const children = await Category.find({ parent: category._id, published: true }).select('_id');
    filter.$or = [{ category: category._id }, { subcategory: category._id }, { subcategory: { $in: children.map(child => child._id) } }];
  }
  if (req.query.q) filter.$text = { $search: String(req.query.q).slice(0, 80) };
  const [items, total] = await Promise.all([Product.find(filter).populate({ path: 'category', select: 'name slug' }).populate({ path: 'subcategory', select: 'name slug parent' }).sort({ featured: -1, createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Product.countDocuments(filter)]);
  res.set('Cache-Control', 'no-cache');
  res.json(itemResponse(items.map(publicProduct), total, page, limit));
}));
publicRouter.get('/products/:slug', handle(async (req, res) => {
  const item = await Product.findOne({ slug: req.params.slug, status: 'published' }).populate({ path: 'category', select: 'name slug' }).lean();
  if (!item) return res.status(404).json({ message: 'Product not found.' });
  res.set('Cache-Control', 'no-store, max-age=0');
  res.json({ item: publicProduct(item) });
}));
const CORE_MAIN_CATEGORIES = [
  'Barber Furniture',
  'Salon Furniture',
  'Wash Area',
  'Mirrors and Lighting',
  'Electrical Equipment',
  'Clippers and Barber Tools',
  'Spa and Massage',
  'Hair Products',
  'Skin and Spa Supplies',
  'Nail Care Equipment',
  'Makeup & Cosmetics',
  'Salon Reception Furniture'
];
const categorySlug = name => name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

publicRouter.get('/categories', handle(async (_req, res) => {
  // Ensure the agreed 12 main shop categories exist. This is additive and never
  // modifies, deletes, or reparents existing categories or their products.
  await Promise.all(CORE_MAIN_CATEGORIES.map((name, index) => {
    const slug = categorySlug(name);
    return Category.updateOne(
      { slug },
      { $setOnInsert: { name, slug, parent: null, sortOrder: index + 1, published: true, description: '' } },
      { upsert: true }
    );
  }));

  const now = new Date();
  const items = await Category.find({
    published: true,
    $and: [
      { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
      { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }
    ]
  }).sort({ sortOrder: 1, name: 1 }).lean();
  res.set('Cache-Control', 'no-store, max-age=0');
  res.json({ items });
}));
publicRouter.get('/categories/:slug', handle(async (req, res) => {
  const now = new Date();
  const oldCategory = await Category.findOne({slug:req.params.slug,redirectTo:{$ne:null}}).populate('redirectTo','slug published');
  if (oldCategory?.redirectTo?.published) return res.redirect(301, '/api/v1/categories/'+oldCategory.redirectTo.slug);
  const item = await Category.findOne({ slug: req.params.slug, published: true, $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }] }).lean();
  if (!item) return res.status(404).json({ message: 'Category not found.' });
  res.json({ item });
}));
publicRouter.get('/services', handle(async (_req, res) => res.json({ items: await Service.find({ published: true }).sort({ sortOrder: 1 }).lean() })));
publicRouter.get('/settings', handle(async (_req, res) => {
  const settings = await WebsiteSettings.findOne({ key: 'main' }).lean();
  res.set('Cache-Control', 'no-cache');
  res.json({ settings: { ...(settings || {}), paymentPlan: { ...(settings?.paymentPlan || {}), deposit: '10%' } } });
}));
publicRouter.get('/advertisements', handle(async (req, res) => {
  const now = new Date();
  const filter = { status: 'active', $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }] };
  if (req.query.placement) filter.placement = String(req.query.placement);
  const items = await Advertisement.find(filter).sort({ priority: -1, createdAt: -1 }).lean();
  res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  res.json({ items });
}));
publicRouter.get('/tickers', handle(async (_req, res) => {
  const now = new Date();
  const items = await TickerMessage.find({ enabled: true, $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }] }).sort({ sortOrder: 1 }).lean();
  res.json({ items });
}));
publicRouter.post('/enquiries', handle(async (req, res) => {
  const data = validate(createSchema, req.body);
  if (data.website) return res.status(202).json({ message: 'Enquiry received.' });
  const duplicate = await Enquiry.findOne({ phone: data.phone, message: data.message, createdAt: { $gte: new Date(Date.now() - 45_000) } }).select('_id');
  if (duplicate) return res.status(200).json({ message: 'Your enquiry has already been received.' });
  const enquiry = await Enquiry.create({ name: data.name, phone: data.phone, email: data.email || undefined, product: data.product || '', message: data.message });
  try { await sendEnquiryNotification(enquiry); } catch (error) { console.error('Enquiry email failed:', error.message); }
  res.status(201).json({ message: 'Thank you. Your enquiry has been received.' });
}));
publicRouter.post('/orders/quote', optionalCustomer, handle(async (req, res) => {
  const body = validate(z.object({
    name: z.string().trim().min(1).max(100),
    phone: z.string().trim().min(4).max(30),
    email: z.string().trim().email().max(150).optional().or(z.literal('')),
    note: z.string().trim().max(2000).optional(),
    website: z.string().optional(),
    items: z.array(z.object({ slug: z.string().trim().min(1).max(160), quantity: z.number().int().min(1).max(100) })).min(1).max(30)
  }), req.body);
  if (body.website) return res.status(202).json({ message: 'Request received.' });
  const quantities = new Map();
  for (const item of body.items) quantities.set(item.slug, Math.min(100, (quantities.get(item.slug) || 0) + item.quantity));
  const products = await Product.find({ slug: { $in: [...quantities.keys()] }, status: 'published' }).select('name slug price priceOnRequest availability').lean();
  if (products.length !== quantities.size) return res.status(400).json({ message: 'Some products are no longer available to add to a quote. Refresh your cart and try again.' });
  if (products.some((product) => productAvailability(product.availability) === 'out_of_stock')) return res.status(409).json({ message: 'One or more selected products are marked unavailable. Please update your cart.' });
  const orderItems = products.map((product) => ({ product: product._id, slug: product.slug, name: product.name, quantity: quantities.get(product.slug), unitPrice: product.priceOnRequest ? null : product.price, priceOnRequest: product.priceOnRequest || product.price == null }));
  const signature = orderItems.map((item) => `${item.slug}:${item.quantity}`).sort().join('|');
  const recentOrders = await Order.find({ phone: body.phone, createdAt: { $gte: new Date(Date.now() - 60_000) } }).select('reference items').lean();
  const duplicate = recentOrders.find((order) => order.items.map((item) => `${item.slug}:${item.quantity}`).sort().join('|') === signature);
  if (duplicate) return res.status(200).json({ message: 'This quote request has already been received.', reference: duplicate.reference });
  const order = await Order.create({ customer: req.customer?._id,
    reference: `RG-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`,
    customerName: body.name,
    phone: body.phone,
    email: body.email || undefined,
    items: orderItems,
    customerNote: body.note || ''
  });
  try { await sendOrderNotification(order); } catch (error) { console.error('Order quote notification failed:', error.message); }
  res.status(201).json({ message: 'Your quote request has been received. Our team will contact you to confirm product details and prices.', reference: order.reference });
}));
publicRouter.post('/bookings', handle(async (req, res) => {
  const body = validate(z.object({ name: z.string().trim().min(1).max(100), phone: z.string().trim().min(4).max(30), email: z.string().email().max(150).optional().or(z.literal('')), requestedDate: z.coerce.date(), message: z.string().max(1000).optional(), website: z.string().optional() }), req.body);
  if (body.website) return res.status(202).json({ message: 'Request received.' });
  const booking = await Booking.create({ ...body, email: body.email || undefined });
  res.status(201).json({ message: 'Your booking request has been received. It is not confirmed until our team contacts you.', id: booking.id });
}));
publicRouter.post('/analytics/events', handle(async (req, res) => {
  const event = validate(eventSchema, req.body);
  const sessionId = String(req.get('x-analytics-session') || '').slice(0, 80);
  await AnalyticsEvent.create({ ...event, sessionId, referrer: String(req.get('referer') || '').slice(0, 300) });
  if (event.type === 'ad-impression' || event.type === 'ad-click') {
    const update = event.type === 'ad-impression' ? { $inc: { impressions: 1 } } : { $inc: { clicks: 1 } };
    await Advertisement.updateOne({ _id: event.resourceId }, update);
  }
  res.status(202).json({ accepted: true });
}));

adminRouter.get('/sheets-sync/status', handle(async (req, res) => {
  if (req.admin.role !== 'super-admin') return res.status(403).json({ message: 'Only the super administrator can manage catalogue synchronisation.' });
  res.json({ sync: await getSheetsSyncStatus() });
}));

adminRouter.post('/sheets-sync/run', handle(async (req, res) => {
  if (req.admin.role !== 'super-admin') return res.status(403).json({ message: 'Only the super administrator can run catalogue synchronisation.' });
  const sync = await syncProductsFromSheet();
  res.json({ message: 'Google Sheets catalogue synchronisation completed.', sync });
}));

adminRouter.get('/dashboard', handle(async (req, res) => {
  const canViewReports = req.admin.role === 'super-admin' || req.admin.permissions.includes('reports.view');
  const canViewEnquiries = req.admin.role === 'super-admin' || req.admin.permissions.includes('enquiries.view') || req.admin.permissions.includes('enquiries.manage');
  const [products, activeProducts, featured, enquiries, newEnquiries, bookings, orders, ads, recentEnquiries, events, whatsappClicks, callClicks, payments] = await Promise.all([
    Product.countDocuments({ status: { $ne: 'archived' } }), Product.countDocuments({ status: 'published' }), Product.countDocuments({ featured: true, status: 'published' }), canViewEnquiries ? Enquiry.countDocuments() : 0, canViewEnquiries ? Enquiry.countDocuments({ status: 'new' }) : 0, req.admin.role === 'super-admin' || req.admin.permissions.includes('bookings.manage') ? Booking.countDocuments() : 0, req.admin.role === 'super-admin' || req.admin.permissions.includes('orders.view') || req.admin.permissions.includes('orders.manage') ? Order.countDocuments() : 0, Advertisement.countDocuments({ status: 'active' }), canViewEnquiries ? Enquiry.find().sort({ createdAt: -1 }).limit(8).select('name phone product status createdAt').lean() : [], canViewReports ? AnalyticsEvent.countDocuments({ createdAt: { $gte: new Date(Date.now() - 30 * 86400000) } }) : 0, canViewReports ? AnalyticsEvent.countDocuments({ type: 'whatsapp-click' }) : 0, canViewReports ? AnalyticsEvent.countDocuments({ type: 'call-click' }) : 0, req.admin.role === 'super-admin' || req.admin.permissions.includes('payments.view') ? Payment.countDocuments() : 0
  ]);
  res.json({ counts: { products, activeProducts, featured, enquiries, newEnquiries, bookings, orders, ads, events30d: events, whatsappClicks, callClicks, payments, recentEnquiries } });
}));

function registerCrud(path, Model, permission, options = {}) {
  const { publicFilter, populate = '', allowed = [], makeSlug = true, softDelete = false } = options;
  adminRouter.get(path, authorize(permission.view || permission), handle(async (req, res) => {
    const { page, limit: requestedLimit } = paging(req); const limit = Model === Category ? Math.min(100, Number(req.query.limit) || 100) : requestedLimit; const filter = Model === Product ? { status: { $ne: 'archived' } } : {};
    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.q) filter.$or = [{ name: { $regex: String(req.query.q).slice(0, 60), $options: 'i' } }, { title: { $regex: String(req.query.q).slice(0, 60), $options: 'i' } }];
    const [items, total] = await Promise.all([Model.find(filter).populate(populate).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Model.countDocuments(filter)]);
    res.json(itemResponse(Model === Product ? items.map(publicProduct) : items, total, page, limit));
  }));
  adminRouter.post(path, authorize(permission.create || permission), handle(async (req, res) => {
    const body = safeObject(req.body);
    const values = Object.fromEntries(Object.entries(body).filter(([key]) => allowed.includes(key)));
    if(Model===Advertisement && values.status==='active' && req.admin.role!=='super-admin')return res.status(403).json({message:'Only the super administrator can approve and publish advertisements.'});
    for (const key of ['url','destinationUrl','desktopImage','mobileImage']) if (values[key] && !safePublicUrl(values[key])) return res.status(400).json({ message: `${key} must be an HTTPS URL or a site-relative link.` });
    if (makeSlug && values.name) values.slug = slugify(values.slug || values.name);
    if (Model === Product) {
      if (typeof values.specifications === 'string') { try { values.specifications = JSON.parse(values.specifications); } catch { return res.status(400).json({ message: 'Specifications must contain valid JSON.' }); } }
      if (values.images !== undefined) { try { values.images = normalizeProductImages(values.images); } catch (error) { return res.status(400).json({ message: error.message }); } }
      if (values.originalPrice !== undefined) values.originalPrice = values.originalPrice === '' || values.originalPrice === null ? null : Number(values.originalPrice);
      values.priceOnRequest = parseBoolean(values.priceOnRequest); values.featured = parseBoolean(values.featured); if (values.price === '' || values.priceOnRequest) values.price = null; else if (values.price !== undefined) values.price = Number(values.price); if (values.category) values.category = String(values.category);
    }
    if (['published','enabled'].some((key) => key in values)) for (const key of ['published','enabled']) if (key in values) values[key] = parseBoolean(values[key]);
    if (Model === Category && values.parent === '') values.parent = null;
    if (Model === Product && values.subcategory === '') values.subcategory = null;
    if (Model === Product && (!values.category || !mongoose.isValidObjectId(values.category))) return res.status(400).json({ message: 'Choose a valid product category.' });
    if (Model === Product && values.subcategory != null && !mongoose.isValidObjectId(values.subcategory)) return res.status(400).json({ message: 'Choose a valid product subcategory or leave it blank.' });
    if (values.priority !== undefined) values.priority = Number(values.priority) || 0;
    if (values.sortOrder !== undefined) values.sortOrder = Number(values.sortOrder) || 0;
    if (Model === Product && values.price > 0) values.priceOnRequest = false;
    if (Model === Product && values.originalPrice != null && values.price != null && values.originalPrice < values.price) return res.status(400).json({ message: 'Original price cannot be lower than selling price.' });
    if (Model === Product && values.status === 'published' && (!Number.isFinite(values.price) || values.price <= 0)) return res.status(400).json({ message: 'A positive selling price is required to publish a product.' });
    if (values.status && !['draft','published','archived','scheduled','active','inactive'].includes(values.status)) return res.status(400).json({ message: 'Invalid status.' });
    if (Model === Product && values.images === undefined) return res.status(400).json({ message: 'Provide between 1 and 5 valid HTTP(S) image links.' });
    const created = await Model.create({ ...values, ...(Model === Product ? { createdBy: req.admin._id, updatedBy: req.admin._id } : { createdBy: req.admin._id }) });
    await AuditLog.create({ actor: req.admin._id, action: 'create', resource: path, resourceId: created.id, ip: req.ip });
    const sheetsSync = Model === Product ? await exportProductToSheet(created) : undefined;
    res.status(201).json({ item: created, ...(sheetsSync ? { sheetsSync } : {}) });
  }));
  adminRouter.patch(`${path}/:id`, authorize(permission.edit || permission), handle(async (req, res) => {
    if(Model===Advertisement && req.admin.role!=='super-admin' && await Advertisement.exists({_id:req.params.id,status:'active'}))return res.status(403).json({message:'Only the super administrator can change a live advertisement.'});
    const body = safeObject(req.body);
    const values = Object.fromEntries(Object.entries(body).filter(([key]) => allowed.includes(key)));
    for (const key of ['url','destinationUrl','desktopImage','mobileImage']) if (values[key] && !safePublicUrl(values[key])) return res.status(400).json({ message: `${key} must be an HTTPS URL or a site-relative link.` });
    if (makeSlug && values.name) values.slug = slugify(values.slug || values.name);
    if (Model === Product) {
      if (typeof values.specifications === 'string') { try { values.specifications = JSON.parse(values.specifications); } catch { return res.status(400).json({ message: 'Specifications must contain valid JSON.' }); } }
      if (values.images !== undefined) { try { values.images = normalizeProductImages(values.images); } catch (error) { return res.status(400).json({ message: error.message }); } }
      if (Object.hasOwn(values, 'subcategory')) {
        if (values.subcategory === '' || values.subcategory === null) values.subcategory = null;
        else if (!mongoose.isValidObjectId(values.subcategory)) return res.status(400).json({ message: 'Choose a valid product subcategory or leave it blank.' });
      }
      if (Object.hasOwn(values, 'category') && !mongoose.isValidObjectId(values.category)) return res.status(400).json({ message: 'Choose a valid product category.' });
      if (values.originalPrice === '' || values.originalPrice === null) delete values.originalPrice; else if (values.originalPrice !== undefined) values.originalPrice = Number(values.originalPrice);
      values.priceOnRequest = values.priceOnRequest === undefined ? undefined : parseBoolean(values.priceOnRequest); values.featured = values.featured === undefined ? undefined : parseBoolean(values.featured); if (values.featured !== undefined) values.featuredOverride = values.featured; if (values.price === '') values.price = null; else if (values.price !== undefined) values.price = Number(values.price); if (values.priceOnRequest) values.price = null; if (values.status && values.status !== 'archived') values.adminArchived = false; if (values.updatedBy === undefined) values.updatedBy = req.admin._id;
      // A product edit must only update fields supplied for that product. Never let omitted form fields clear another pricing field.
      for (const [key, value] of Object.entries(values)) if (value === undefined) delete values[key];
    }
    if (Model === Category && Object.hasOwn(values, 'parent')) {
      if (values.parent === '' || values.parent === null) values.parent = null;
      else {
        if (!mongoose.isValidObjectId(values.parent) || String(values.parent) === req.params.id) return res.status(400).json({message:'Choose a valid main category as the parent.'});
        const parent = await Category.findById(values.parent).select('parent').lean();
        if (!parent || parent.parent) return res.status(400).json({message:'The parent must be an existing main category.'});
      }
    }
    for (const key of ['published','enabled']) if (key in values) values[key] = parseBoolean(values[key]);
    for (const key of ['priority','sortOrder']) if (key in values) values[key] = Number(values[key]) || 0;
    if (Model === Product) { const current = await Model.findById(req.params.id); if (!current) return res.status(404).json({ message: 'Record not found.' }); const nextStatus = values.status ?? current.status; const nextPrice = values.price !== undefined ? values.price : current.price; const nextOriginal = values.originalPrice !== undefined ? values.originalPrice : current.originalPrice; if (nextStatus === 'published' && (!Number.isFinite(nextPrice) || nextPrice <= 0)) return res.status(400).json({ message: 'A positive selling price is required to publish a product.' }); if (nextOriginal != null && nextPrice != null && nextOriginal < nextPrice) return res.status(400).json({ message: 'Original price cannot be lower than selling price.' }); if (nextPrice > 0) values.priceOnRequest = false; }
    const item = await Model.findByIdAndUpdate(req.params.id, { $set: values }, { new: true, runValidators: true });
    if (!item) return res.status(404).json({ message: 'Record not found.' });
    await AuditLog.create({ actor: req.admin._id, action: 'update', resource: path, resourceId: item.id, ip: req.ip });
    const sheetsSync = Model === Product ? await exportProductToSheet(item) : undefined;
    res.json({ item, ...(sheetsSync ? { sheetsSync } : {}) });
  }));
  adminRouter.delete(`${path}/:id`, authorize(permission.delete || permission), handle(async (req, res) => {
    if (Model === Category && await Product.exists({ category: req.params.id, status: { $ne: 'archived' } })) return res.status(409).json({ message: 'This category is still assigned to products. Reassign or archive those products before deleting it.' });
    const item = softDelete ? await Model.findByIdAndUpdate(req.params.id, { $set: { status: 'archived', ...(Model === Product ? { adminArchived: true } : {}) } }, { new: true }) : await Model.findByIdAndDelete(req.params.id);
    if (!item) return res.status(404).json({ message: 'Record not found.' });
    await AuditLog.create({ actor: req.admin._id, action: softDelete ? 'archive' : 'delete', resource: path, resourceId: item.id, ip: req.ip });
    res.status(204).end();
  }));
}

registerCrud('/products', Product, { view: 'products.view', create: 'products.create', edit: 'products.edit', delete: 'products.delete' }, { populate: 'category subcategory', allowed: ['name','slug','category','subcategory','brand','code','keyFeatures','shortDescription','description','deliveryTerms','warranty','specifications','price','originalPrice','priceOnRequest','images','availability','featured','status','seoTitle','seoDescription'], softDelete: true });
registerCrud('/brands', Brand, { view: 'home.categories.view', create: 'home.categories.edit', edit: 'home.categories.edit', delete: 'home.categories.edit' }, { allowed: ['name','slug','active','logo'] });
registerCrud('/categories', Category, { view: 'home.categories.view', create: 'home.categories.edit', edit: 'home.categories.edit', delete: 'home.categories.edit' }, { allowed: ['name','slug','parent','description','image','sortOrder','published','seoTitle','seoDescription','startsAt','endsAt'] });
registerCrud('/advertisements', Advertisement, { view: 'ads.view', create: 'ads.create', edit: 'ads.edit', delete: 'ads.delete' }, { makeSlug: false, allowed: ['title','description','desktopImage','mobileImage','buttonText','destinationUrl','placement','priority','status','startsAt','endsAt'] });
registerCrud('/tickers', TickerMessage, { view: 'ads.view', create: 'ads.create', edit: 'ads.edit', delete: 'ads.delete' }, { makeSlug: false, allowed: ['text','url','enabled','startsAt','endsAt','backgroundColor','textColor','speedSeconds','sortOrder'] });
registerCrud('/services', Service, { view: 'settings.manage', create: 'settings.manage', edit: 'settings.manage', delete: 'settings.manage' }, { makeSlug: false, allowed: ['title','description','published','sortOrder'] });

adminRouter.get('/enquiries', authorize('enquiries.view'), handle(async (req, res) => {
  const { page, limit } = paging(req); const filter = req.query.status ? { status: String(req.query.status) } : {};
  const [items,total] = await Promise.all([Enquiry.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),Enquiry.countDocuments(filter)]); res.json(itemResponse(items,total,page,limit));
}));
adminRouter.patch('/enquiries/:id', authorize('enquiries.manage'), handle(async (req, res) => {
  const body = validate(z.object({ status: z.enum(['new','contacted','resolved','archived']).optional(), internalNotes: z.string().max(4000).optional() }), req.body);
  const item = await Enquiry.findByIdAndUpdate(req.params.id, { $set: body }, { new: true, runValidators: true }); if (!item) return res.status(404).json({ message: 'Enquiry not found.' }); await AuditLog.create({ actor: req.admin._id, action: 'update', resource: 'enquiries', resourceId: item.id, ip: req.ip }); res.json({ item });
}));
adminRouter.get('/bookings', authorize('bookings.manage'), handle(async (_req, res) => res.json({ items: await Booking.find().sort({ createdAt: -1 }).limit(100).lean() })));
adminRouter.patch('/bookings/:id', authorize('bookings.manage'), handle(async (req, res) => {
  const body = validate(z.object({ status: z.enum(['new','confirmed','declined','rescheduled','completed']).optional(), requestedDate: z.coerce.date().optional(), internalNotes: z.string().max(4000).optional() }), req.body); const item = await Booking.findByIdAndUpdate(req.params.id, { $set: body }, { new: true, runValidators: true }); if (!item) return res.status(404).json({ message: 'Booking not found.' }); res.json({ item });
}));
adminRouter.get('/orders', authorize('orders.view'), handle(async (req, res) => {
  const { page, limit } = paging(req);
  const filter = req.query.status ? { status: String(req.query.status) } : {};
  const [items, total] = await Promise.all([Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Order.countDocuments(filter)]);
  res.json(itemResponse(items, total, page, limit));
}));
adminRouter.patch('/orders/:id', authorize('orders.manage'), handle(async (req, res) => {
  const body = validate(z.object({ status: z.enum(['new','contacted','quoted','confirmed','completed','cancelled','archived']).optional(), internalNotes: z.string().max(4000).optional() }), req.body);
  const item = await Order.findByIdAndUpdate(req.params.id, { $set: body }, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: 'Order request not found.' });
  await AuditLog.create({ actor: req.admin._id, action: 'update', resource: 'orders', resourceId: item.id, ip: req.ip });
  res.json({ item });
}));
adminRouter.get('/settings', authorize('settings.manage'), handle(async (_req, res) => res.json({ settings: await WebsiteSettings.findOne({ key: 'main' }).lean() || {} })));
adminRouter.patch('/settings', authorize('settings.manage'), handle(async (req, res) => {
  const allowed = ['businessName','logoUrl','phone','localPhone','whatsapp','email','address','googleMapsUrl','hours','paymentPlan','homePage','deliveryText','theme','sections'];
  const values = Object.fromEntries(Object.entries(safeObject(req.body)).filter(([key]) => allowed.includes(key)));
  if (values.email && !z.string().email().safeParse(values.email).success) return res.status(400).json({ message: 'Enter a valid email address.' });
  if (values.whatsapp && !/^\d{8,15}$/.test(values.whatsapp)) return res.status(400).json({ message: 'WhatsApp must be an international number using digits only.' });
  if (values.phone && !/^\+?[0-9][0-9\s()-]{6,24}$/.test(values.phone)) return res.status(400).json({ message: 'Enter a valid international telephone number.' });
  if (values.googleMapsUrl && (!safePublicUrl(values.googleMapsUrl) || !values.googleMapsUrl.startsWith('https://'))) return res.status(400).json({ message: 'Google Maps URL must use HTTPS.' });
  if (values.homePage !== undefined) {
    const allowedHomeKeys = new Set(['headline','introduction','primaryButton','primaryUrl','secondaryButton','secondaryUrl']);
    if (!values.homePage || typeof values.homePage !== 'object' || Array.isArray(values.homePage) || Object.entries(values.homePage).some(([key,value]) => !allowedHomeKeys.has(key) || typeof value !== 'string' || value.length > 600 || (['primaryUrl','secondaryUrl'].includes(key) && !safePublicUrl(value)))) return res.status(400).json({ message: 'Homepage copy or CTA destination is invalid.' });
  }
  if (values.theme !== undefined) {
    const allowedThemeKeys = new Set(['background','surface','gold','orange','text','muted']);
    if (!values.theme || typeof values.theme !== 'object' || Array.isArray(values.theme) || Object.entries(values.theme).some(([key, color]) => !allowedThemeKeys.has(key) || typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color))) return res.status(400).json({ message: 'Theme colors must be six-digit hex values for supported brand color keys.' });
  }
  const settings = await WebsiteSettings.findOneAndUpdate({ key: 'main' }, { $set: values, $setOnInsert: { key: 'main' } }, { new: true, upsert: true, runValidators: true });
  await AuditLog.create({ actor: req.admin._id, action: 'update', resource: 'settings', ip: req.ip }); res.json({ settings });
}));

const HOME_PANEL_PERMISSIONS = {
  liveBanner: { view: 'home.live.view', edit: 'home.live.edit' },
  flipBanner: { view: 'home.flip.view', edit: 'home.flip.edit' },
  shopPlanner: { view: 'home.planner.view', edit: 'home.planner.edit' },
  categories: { view: 'home.categories.view', edit: 'home.categories.edit' }
};
function requirePanelPermission(req, res, permission) {
  const granted = new Set([...(permissionsForRole(req.admin?.role) || []), ...(req.admin?.permissions || [])]);
  const editPermission = permission.endsWith('.view') ? permission.slice(0, -5) + '.edit' : null;
  if (granted.has('*') || granted.has(permission) || (editPermission && granted.has(editPermission))) return true;
  res.status(403).json({ message: 'You do not have permission to access this homepage section.' });
  return false;
}
adminRouter.get('/home-panels/:panel', handle(async (req, res) => {
  const permissions = HOME_PANEL_PERMISSIONS[req.params.panel];
  if (!permissions) return res.status(404).json({ message: 'Homepage panel not found.' });
  if (!requirePanelPermission(req, res, permissions.view)) return;
  const settings = await WebsiteSettings.findOne({ key: 'main' }).lean();
  res.json({ panel: req.params.panel, config: settings?.homePanels?.[req.params.panel] || {} });
}));
adminRouter.patch('/home-panels/:panel', handle(async (req, res) => {
  const permissions = HOME_PANEL_PERMISSIONS[req.params.panel];
  if (!permissions) return res.status(404).json({ message: 'Homepage panel not found.' });
  if (!requirePanelPermission(req, res, permissions.edit)) return;
  const body = validate(z.object({
    enabled: z.boolean().optional(),
    selectionMode: z.enum(['all', 'selected']).optional(),
    productIds: z.array(z.string().max(64)).max(100).optional(),
    categoryIds: z.array(z.string().max(64)).max(100).optional(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    intervalMs: z.number().int().min(3000).max(60000).optional(),
    sortOrder: z.number().int().min(0).max(100).optional()
  }).strict(), req.body);
  const key = 'homePanels.' + req.params.panel;
  // Update only the submitted fields on this panel; preserve sibling panels and existing panel fields.
  if (body.productIds && !body.selectionMode) body.selectionMode = body.productIds.length ? 'selected' : 'all';
  const updates = Object.fromEntries(Object.entries(body).map(([field, value]) => [key + '.' + field, value]));
  const settings = await WebsiteSettings.findOneAndUpdate({ key: 'main' }, { $set: updates, $setOnInsert: { key: 'main' } }, { new: true, upsert: true, runValidators: true });
  await AuditLog.create({ actor: req.admin._id, action: 'update-home-panel', resource: req.params.panel, ip: req.ip });
  res.json({ panel: req.params.panel, config: settings.homePanels?.[req.params.panel] || body });
}));
adminRouter.get('/analytics', authorize('reports.view'), handle(async (req, res) => {
  const since = new Date(Date.now() - Math.min(Number(req.query.days) || 30, 365) * 86400000);
  const items = await AnalyticsEvent.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: '$type', count: { $sum: 1 } } }, { $sort: { count: -1 } }]); res.json({ items });
}));
adminRouter.get('/audit-logs', authorize('users.manage'), handle(async (req, res) => { const { page, limit } = paging(req); const items = await AuditLog.find().populate('actor','name email').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(); res.json({ items }); }));
adminRouter.get('/payments', authorize('payments.view'), handle(async (req, res) => { const { page, limit } = paging(req); const [items,total] = await Promise.all([Payment.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Payment.countDocuments()]); res.json(itemResponse(items,total,page,limit)); }));
adminRouter.get('/users', authorize('users.manage'), handle(async (_req, res) => res.json({ items: await AdminUser.find().select('-passwordHash').lean() })));
adminRouter.post('/users/invitations', authorize('users.manage'), handle(async (req, res) => {
  if (req.admin.role !== 'super-admin') return res.status(403).json({ message: 'Only a Super Administrator can invite staff.' });
  const body = validate(z.object({ name: z.string().trim().min(1).max(100), email: z.string().email().max(150), role: z.enum(['administrator','product-manager','marketing-manager','enquiry-manager']).default('administrator'), permissions: z.array(z.string()).max(permissionNames.size).default([]) }), req.body);
  const email = body.email.toLowerCase();
  if (await AdminUser.exists({ email })) return res.status(409).json({ message: 'An administrator already uses this email address.' });
  if (body.permissions.some((permission) => !permissionNames.has(permission))) return res.status(400).json({ message: 'One or more permissions are not supported.' });
  await AdminInvite.deleteMany({ email });
  const token = randomBytes(32).toString('hex');
  const invite = await AdminInvite.create({ ...body, email, permissions: [...new Set(body.permissions)], tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000), invitedBy: req.admin._id });
  const inviteUrl = `${process.env.FRONTEND_ORIGIN || 'http://localhost:5173'}/admin/accept-invitation?token=${encodeURIComponent(token)}`;
  try { await sendAdminMessage({ to: email, subject: 'Invitation to Rashid Golo Beauty Company administration', text: `Hello ${body.name},\n\nYou have been invited to the Rashid Golo Beauty Company administration dashboard. Accept within 48 hours using this secure one-time link:\n${inviteUrl}\n\nIf you were not expecting this invitation, you can ignore this email.` }); }
  catch (error) { await invite.deleteOne(); return res.status(503).json({ message: `Invitation was not sent. Check SMTP configuration. ${error.message}` }); }
  await AuditLog.create({ actor: req.admin._id, action: 'invite', resource: 'users', resourceId: invite.id, ip: req.ip });
  res.status(201).json({ message: 'Invitation email sent. The link expires in 48 hours.' });
}));
adminRouter.patch('/users/:id', authorize('users.manage'), handle(async (req, res) => {
  if (req.admin.role !== 'super-admin') return res.status(403).json({ message: 'Only a Super Administrator can change staff access.' });
  const body = validate(z.object({ role: z.enum(['super-admin','administrator','product-manager','marketing-manager','enquiry-manager']).optional(), permissions: z.array(z.string()).max(permissionNames.size).optional(), active: z.boolean().optional() }), req.body);
  if (body.permissions?.some((permission) => !permissionNames.has(permission))) return res.status(400).json({ message: 'One or more permissions are not supported.' });
  const target = await AdminUser.findById(req.params.id);
  if (!target) return res.status(404).json({ message: 'Administrator not found.' });
  if (target.id === req.admin.id && (body.active === false || (body.role && body.role !== 'super-admin'))) return res.status(400).json({ message: 'You cannot deactivate or demote your own Super Administrator account.' });
  const removesSuperAdmin = target.role === 'super-admin' && target.active && ((body.active === false) || (body.role && body.role !== 'super-admin'));
  if (removesSuperAdmin && await AdminUser.countDocuments({ role: 'super-admin', active: true }) <= 1) return res.status(400).json({ message: 'The last active Super Administrator cannot be removed.' });
  if (body.permissions) body.permissions = [...new Set(body.permissions)];
  Object.assign(target, body);
  await target.save();
  await AuditLog.create({ actor: req.admin._id, action: 'update-access', resource: 'users', resourceId: target.id, ip: req.ip });
  res.json({ user: { id: target.id, name: target.name, email: target.email, role: target.role, permissions: target.permissions, active: target.active } });
}));
adminRouter.get('/roles', authorize('users.manage'), (_req, res) => res.json({ items: [
  { name: 'super-admin', permissions: ['*'] },
  { name: 'product-manager', permissions: ['products.view','products.create','products.edit','media.manage'] },
  { name: 'marketing-manager', permissions: ['ads.view','ads.create','ads.edit','ads.delete','reports.view'] },
  { name: 'enquiry-manager', permissions: ['enquiries.view','enquiries.manage','bookings.manage','orders.view','orders.manage'] },
  { name: 'administrator', permissions: [] }
] }));

adminRouter.get('/media', authorize('media.manage'), handle(async (req, res) => {
  const { page, limit } = paging(req);
  const [items, total] = await Promise.all([MediaAsset.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), MediaAsset.countDocuments()]);
  res.json(itemResponse(items, total, page, limit));
}));
const handleImageUpload = handle(async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ message: 'Choose one or more JPG, PNG, WebP or AVIF images (maximum 6 MB each).' });
  const alt = String(req.body.alt || '').slice(0, 200);
  const uploaded = [];
  for (const file of req.files) {
    const cloud = await uploadImage(file.buffer, `${Date.now()}-${slugify(file.originalname).slice(0, 70)}`);
    const asset = await MediaAsset.create({ url: cloud.secure_url, publicId: cloud.public_id, alt, mimeType: file.mimetype, bytes: cloud.bytes, uploadedBy: req.admin._id });
    uploaded.push(asset);
  }
  res.status(201).json({ items: uploaded });
});
adminRouter.post('/media', authorize('media.manage'), imageUpload.array('images', 8), handleImageUpload);
adminRouter.post('/category-images', authorize('home.categories.edit'), imageUpload.array('images', 1), handleImageUpload);
adminRouter.patch('/media/:id', authorize('media.manage'), handle(async (req, res) => {
  const body = validate(z.object({ alt: z.string().max(200) }), req.body);
  const item = await MediaAsset.findByIdAndUpdate(req.params.id, { $set: body }, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: 'Media asset not found.' });
  res.json({ item });
}));
adminRouter.delete('/media/:id', authorize('media.manage'), handle(async (req, res) => {
  const item = await MediaAsset.findById(req.params.id);
  if (!item) return res.status(404).json({ message: 'Media asset not found.' });
  const [productUse, categoryUse, adUse] = await Promise.all([
    Product.exists({ 'images.url': item.url }), Category.exists({ 'image.url': item.url }), Advertisement.exists({ $or: [{ desktopImage: item.url }, { mobileImage: item.url }] })
  ]);
  if (productUse || categoryUse || adUse) return res.status(409).json({ message: 'This image is in use. Replace or remove it from products, categories, and advertisements first.' });
  if (item.publicId) await getCloudinary().uploader.destroy(item.publicId, { resource_type: 'image' });
  await item.deleteOne();
  res.status(204).end();
}));

publicRouter.post('/internal/google-sheets-sync/pull', handle(async (req, res) => {
  const expected = process.env.GOOGLE_SHEETS_SYNC_SECRET || '';
  const supplied = typeof req.body?.secret === 'string' ? req.body.secret : '';
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  if (!expected || expectedBuffer.length !== suppliedBuffer.length || !timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    return res.status(401).json({ message: 'Invalid sync credentials.' });
  }
  const sync = await syncProductsFromSheet();
  res.json({ success: true, sync });
}));

router.use(publicRouter);
router.use('/admin', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, authenticate, (req, res, next) => { if (['POST','PATCH','PUT','DELETE'].includes(req.method)) { res.on('finish', () => { if (res.statusCode < 400) AuditLog.create({ actor: req.admin._id, action: `admin:${req.method.toLowerCase()}`, resource: req.path.slice(1, 120), ip: req.ip }).catch((error) => console.error('Audit log write failed:', error.message)); }); } next(); }, adminRouter);
export default router;
