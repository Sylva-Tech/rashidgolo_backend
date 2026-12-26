import mongoose from 'mongoose';

const mediaAssetSchema = new mongoose.Schema({
  url: { type: String, required: true },
  publicId: { type: String, default: '' },
  alt: { type: String, default: '', maxlength: 200 },
  mimeType: { type: String, default: '' },
  bytes: { type: Number, default: 0 },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' }
}, { timestamps: true });

export default mongoose.model('MediaAsset', mediaAssetSchema);
