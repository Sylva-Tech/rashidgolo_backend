import mongoose from 'mongoose';

const adminInviteSchema = new mongoose.Schema({
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  name: { type: String, required: true, trim: true },
  role: { type: String, enum: ['administrator','product-manager','marketing-manager','enquiry-manager'], default: 'administrator' },
  permissions: { type: [String], default: [] },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  acceptedAt: Date,
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true }
}, { timestamps: true });

export default mongoose.model('AdminInvite', adminInviteSchema);
