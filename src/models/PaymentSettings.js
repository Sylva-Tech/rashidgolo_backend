import mongoose from 'mongoose';

// Provider credentials are intentionally NOT stored in MongoDB; keep secrets in environment variables/secret manager.
const paymentSettingsSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  provider: { type: String, enum: ['unconfigured', 'mpesa', 'card'], default: 'unconfigured' },
  publicLabel: { type: String, default: 'Contact us to arrange payment' }
}, { timestamps: true });

export default mongoose.model('PaymentSettings', paymentSettingsSchema);
