import mongoose from 'mongoose';

const bookingSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 30 },
  email: { type: String, trim: true, lowercase: true, maxlength: 150 },
  requestedDate: { type: Date, required: true },
  message: { type: String, default: '', maxlength: 1000 },
  status: { type: String, enum: ['new', 'confirmed', 'declined', 'rescheduled', 'completed'], default: 'new', index: true },
  internalNotes: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('Booking', bookingSchema);
