import mongoose from 'mongoose';

const pageContentSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true, lowercase: true },
  title: { type: String, required: true, maxlength: 140 },
  content: { type: mongoose.Schema.Types.Mixed, default: {} },
  seoTitle: { type: String, default: '' },
  seoDescription: { type: String, default: '' },
  published: { type: Boolean, default: true }
}, { timestamps: true });

export default mongoose.model('PageContent', pageContentSchema);
