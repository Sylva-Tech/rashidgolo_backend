import mongoose from 'mongoose';

const adminUserSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['super-admin', 'product-manager', 'marketing-manager', 'enquiry-manager', 'administrator'], default: 'administrator' },
  permissions: { type: [String], default: [] },
  savedProducts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
  sessionVersion: { type: Number, default: 0 },
  active: { type: Boolean, default: true, index: true },
  lastLoginAt: Date
}, { timestamps: true });

export default mongoose.model('AdminUser', adminUserSchema);
