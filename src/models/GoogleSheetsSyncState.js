import mongoose from 'mongoose';

const syncStateSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'google-sheets-products' },
  status: { type: String, default: 'never' },
  configured: { type: Boolean, default: false },
  lastAttemptAt: { type: Date, default: null },
  lastSuccessAt: { type: Date, default: null },
  imported: { type: Number, default: 0 },
  exported: { type: Number, default: 0 },
  archived: { type: Number, default: 0 },
  errors: { type: [mongoose.Schema.Types.Mixed], default: [] }
}, { timestamps: true });

export default mongoose.model('GoogleSheetsSyncState', syncStateSchema);
