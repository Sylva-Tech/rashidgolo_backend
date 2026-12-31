import mongoose from 'mongoose';

const imageSchema = new mongoose.Schema({
  url: { type: String, required: true },
  alt: { type: String, default: '' },
  isPrimary: { type: Boolean, default: false }
}, { _id: false });

const productSchema = new mongoose.Schema({
  subcategory: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  code: { type: String, trim: true, maxlength: 100, default: '' },
  catalogueSource: { type: String, enum: ['website', 'google-sheets'], default: 'website', index: true },
  keyFeatures: { type: [String], default: [] },
  brand: { type: String, trim: true, maxlength: 100, default: '' },
  shortDescription: { type: String, default: '', maxlength: 240 },
  description: { type: String, default: '', maxlength: 8000 },
  deliveryTerms: { type: String, default: '', maxlength: 2000 },
  warranty: { type: String, default: '', maxlength: 2000 },
  specifications: { type: mongoose.Schema.Types.Mixed, default: {} },
  price: { type: Number, min: 0, default: null },
  originalPrice: { type: Number, min: 0, default: null },
  priceOnRequest: { type: Boolean, default: true },
  images: { type: [imageSchema], default: [] },
  availability: { type: String, enum: ['in_stock', 'low_stock', 'out_of_stock', 'unknown', 'available', 'unavailable'], default: 'out_of_stock', set: value => ({ available: 'in_stock', unavailable: 'out_of_stock', unknown: 'out_of_stock' }[value] || value) },
  featured: { type: Boolean, default: false },
  featuredOverride: { type: Boolean, default: null },
  adminArchived: { type: Boolean, default: false },
  status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft', index: true },
  seoTitle: { type: String, maxlength: 70, default: '' },
  seoDescription: { type: String, maxlength: 160, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' }
}, { timestamps: true });

productSchema.index({ status: 1, featured: -1, createdAt: -1 });
productSchema.index({ name: 'text', shortDescription: 'text', description: 'text' });

productSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string', $gt: '' } } });

export default mongoose.model('Product', productSchema);
