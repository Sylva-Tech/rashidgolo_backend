import mongoose from 'mongoose';

const orderItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  slug: { type: String, required: true },
  name: { type: String, required: true },
  quantity: { type: Number, required: true, min: 1, max: 100 },
  unitPrice: { type: Number, min: 0, default: null },
  priceOnRequest: { type: Boolean, default: true }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', index: true },
  reference: { type: String, required: true, unique: true, index: true },
  customerName: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 30 },
  email: { type: String, trim: true, lowercase: true, maxlength: 150 },
  items: { type: [orderItemSchema], required: true, validate: [(items) => items.length > 0 && items.length <= 30, 'Order must contain 1 to 30 products.'] },
  customerNote: { type: String, default: '', maxlength: 2000 },
  status: { type: String, enum: ['new','contacted','quoted','confirmed','completed','cancelled','archived'], default: 'new', index: true },
  internalNotes: { type: String, default: '', maxlength: 4000 },
  currency: { type: String, default: 'KES' },
  source: { type: String, default: 'website' }
}, { timestamps: true });

orderSchema.index({ createdAt: -1, status: 1 });
export default mongoose.model('Order', orderSchema);
