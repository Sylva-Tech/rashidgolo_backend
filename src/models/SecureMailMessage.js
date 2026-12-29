import mongoose from 'mongoose';

const secureMailMessageSchema = new mongoose.Schema({
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true, index: true },
  recipients: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true }],
  encryptedSubject: { type: String, default: 'Encrypted message' },
  ciphertext: { type: String, required: true },
  iv: { type: String, required: true },
  signature: { type: String, required: true },
  wrappedKeys: [{
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true },
    encryptedKey: { type: String, required: true }
  }],
  readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser' }]
}, { timestamps: true });

secureMailMessageSchema.index({ recipients:  1, createdAt: -1 });
secureMailMessageSchema.index({ sender: 1, createdAt: -1 });

export default mongoose.model('SecureMailMessage', secureMailMessageSchema);
