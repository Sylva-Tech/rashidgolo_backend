import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true },
  provider: { type: String, default: 'unconfigured' },
  amount: { type: Number, min: 0, required: true },
  currency: { type: String, default: 'KES' },
  status: { type: String, enum: ['pending', 'paid', 'failed', 'cancelled'], default: 'pending', index: true },
  providerReference: { type: String, default: '' },
  confirmedAt: Date,
  notes: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('Payment', paymentSchema);
