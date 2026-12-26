import mongoose from 'mongoose';

const enquirySchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 30 },
  email: { type: String, trim: true, lowercase: true, maxlength: 150 },
  product: { type: String, default: '', maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 2000 },
  status: { type: String, enum: ['new', 'contacted', 'resolved', 'archived'], default: 'new', index: true },
  internalNotes: { type: String, default: '', maxlength: 4000 },
  source: { type: String, default: 'website' }
}, { timestamps: true });

enquirySchema.index({ createdAt: -1, status: 1 });
export default mongoose.model('Enquiry', enquirySchema);
