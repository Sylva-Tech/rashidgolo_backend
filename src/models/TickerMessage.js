import mongoose from 'mongoose';

const tickerMessageSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true, maxlength: 180 },
  url: { type: String, default: '' },
  enabled: { type: Boolean, default: true, index: true },
  startsAt: Date,
  endsAt: Date,
  backgroundColor: { type: String, enum: ['#121212','#1E1E1E','#D4AF37','#F97316','#F5F5F5','#B0B0B0','#221f17'], default: '#221f17' },
  textColor: { type: String, enum: ['#121212','#1E1E1E','#D4AF37','#F97316','#F5F5F5','#B0B0B0','#221f17'], default: '#D4AF37' },
  speedSeconds: { type: Number, min: 12, max: 180, default: 48 },
  sortOrder: { type: Number, default: 0 }
}, { timestamps: true });

export default mongoose.model('TickerMessage', tickerMessageSchema);
