import 'dotenv/config';
import mongoose from 'mongoose';
import argon2 from 'argon2';
import Category from './models/Category.js';
import Product from './models/Product.js';
import Service from './models/Service.js';
import WebsiteSettings from './models/WebsiteSettings.js';
import AdminUser from './models/AdminUser.js';

const categories = [
  'Barber chairs and jumbo seats', 'Salon styling chairs', 'Shampoo and backwash units', 'LED mirrors', 'Hood dryers', 'Massage beds and pedicure chairs', 'Clippers, guards and barber accessories'
];
const slugify = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI before seeding.');
if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 14) throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 14 characters before seeding.');
await mongoose.connect(process.env.MONGODB_URI);
for (const [index, name] of categories.entries()) {
  const category = await Category.findOneAndUpdate({ slug: slugify(name) }, { $setOnInsert: { name, slug: slugify(name), sortOrder: index, published: true } }, { upsert: true, new: true });
  const productName = name;
  await Product.updateOne({ slug: slugify(name) }, { $setOnInsert: { name: productName, slug: slugify(name), category: category._id, shortDescription: `Contact us to ask about current ${name.toLowerCase()}.`, priceOnRequest: true, price: null, availability: 'unknown', featured: index < 3, status: 'published' } }, { upsert: true });
}
const initialServices = [
  ['Wholesale and retail equipment supply', 'Equipment supply for wholesale and retail enquiries.'],
  ['Barbershop and salon setup', 'Ask about setting up your barbershop or salon.'],
  ['Countrywide delivery', 'Countrywide delivery; ask us about your location.'],
  ['Lipa Mdogo Mdogo payment plan', '5% deposit, then KSh 300 per day. Ask us for full terms.']
];
for (const [index, [title, description]] of initialServices.entries()) await Service.updateOne({ title }, { $setOnInsert: { title, description, sortOrder: index, published: true } }, { upsert: true });
await WebsiteSettings.updateOne({ key: 'main' }, { $setOnInsert: { key: 'main' } }, { upsert: true });
const email = process.env.ADMIN_EMAIL.toLowerCase();
const hash = await argon2.hash(process.env.ADMIN_PASSWORD, { type: argon2.argon2id });
await AdminUser.updateOne({ email }, { $setOnInsert: { name: 'Super Administrator', email, passwordHash: hash, role: 'super-admin', active: true } }, { upsert: true });
console.log(`Seed complete. Initial super administrator: ${email}`);
await mongoose.disconnect();
