import mongoose from 'mongoose';

const advertisementSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 300 },
  desktopImage: { type: String, default: '' },
  mobileImage: { type: String, default: '' },
  offerPrice: { type: Number, min: 0, default: null },
  originalPrice: { type: Number, min: 0, default: null },
  offerMessage: { type: String, trim: true, maxlength: 120, default: '' },
  buttonText: { type: String, default: '' },
  destinationUrl: { type: String, default: '' },
  placement: { type: String, enum: ['home-hero', 'home-spotlight', 'home-planner', 'below-hero', 'catalogue', 'services', 'footer'], default: 'home-hero', index: true },
  priority: { type: Number, default: 0 },
  status: { type: String, enum: ['draft', 'scheduled', 'active', 'inactive'], default: 'draft', index: true },
  startsAt: Date,
  endsAt: Date,
  impressions: { type: Number, default: 0 },
  clicks: { type: Number, default: 0 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' }
}, { timestamps: true });

advertisementSchema.index({ placement: 1, status: 1, priority: -1, startsAt: 1, endsAt: 1 });
export default mongoose.model('Advertisement', advertisementSchema);
