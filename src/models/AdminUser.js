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
  secureMailPublicKey: { type: mongoose.Schema.Types.Mixed, default: null, select: false },
  secureMailSigningPublicKey: { type: mongoose.Schema.Types.Mixed, default: null, select: false },
  secureMailPrivateKeyCiphertext: { type: String, default: null, select: false },
  secureMailPrivateKeyIv: { type: String, default: null, select: false },
  secureMailPrivateKeySalt: { type: String, default: null, select: false },
  secureMailKdfIterations: { type: Number, default: 310000, select: false },
  secureMailKeyCreatedAt: { type: Date, default: null },
  lastLoginAt: Date
}, { timestamps: true });

export default mongoose.model('AdminUser', adminUserSchema);
