import 'dotenv/config';
import mongoose from 'mongoose';
import Category from '../src/models/Category.js';

// Preserve the nine existing storefront categories and add three distinct ones.
// This migration is additive: it never deletes, renames, or reparents categories.
const names = [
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
const slugify = name => name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
const apply = process.argv.includes('--apply');

try {
  await mongoose.connect(process.env.MONGODB_URI);

  const existingRoots = await Category.find({ parent: null }).select('name slug').lean();
  const allowedSlugs = new Set(names.map(slugify));
  const unexpected = existingRoots.filter(category => !allowedSlugs.has(category.slug));
  if (unexpected.length) {
    throw new Error(
      'Unexpected existing root categories found. No changes were made: ' +
      unexpected.map(category => category.name + ' (' + category.slug + ')').join(', ')
    );
  }

  for (const [index, name] of names.entries()) {
    const slug = slugify(name);
    const existing = await Category.findOne({ slug });
    if (existing?.parent) {
      throw new Error('Category "' + name + '" already exists as a subcategory. No changes were made.');
    }
    if (!existing) {
      console.log((apply ? 'Creating: ' : 'Would create: ') + name);
      if (apply) {
        await Category.create({
          name,
          slug,
          parent: null,
          sortOrder: index + 1,
          published: true,
          description: ''
        });
      }
    } else {
      console.log((apply ? 'Ordering: ' : 'Would order: ') + name);
      if (apply) {
        await Category.updateOne({ _id: existing._id }, { $set: { sortOrder: index + 1, published: true } });
      }
    }
  }

  const total = await Category.countDocuments({ parent: null, published: true });
  console.log('Published main categories after migration: ' + (apply ? total : 'will be 12 when applied'));
  if (apply && total !== 12) {
    throw new Error('Expected exactly 12 published main categories; found ' + total + '. Review the category records.');
  }
} finally {
  await mongoose.disconnect();
}
