import mongoose from 'mongoose';

const analyticsEventSchema = new mongoose.Schema({
  type: { type: String, required: true, enum: ['page-view', 'product-view', 'whatsapp-click', 'call-click', 'ad-impression', 'ad-click', 'ticker-click'] },
  path: { type: String, default: '' },
  resourceId: { type: String, default: '' },
  sessionId: { type: String, default: '' },
  referrer: { type: String, default: '' }
}, { timestamps: true });

analyticsEventSchema.index({ type: 1, createdAt: -1 });
export default mongoose.model('AnalyticsEvent', analyticsEventSchema);
