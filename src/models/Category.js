import mongoose from 'mongoose';

const categorySchema = new mongoose.Schema({
  parent: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
  redirectTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  description: { type: String, default: '', maxlength: 160 },
  image: { url: { type: String, default: '', validate: { validator: value => !value || /^https:\/\//i.test(value), message: 'Category image must use HTTPS.' } }, alt: { type: String, default: '' } },
  sortOrder: { type: Number, default: 0 },
  startsAt: { type: Date, default: null },
  endsAt: { type: Date, default: null },
  published: { type: Boolean, default: true },
  seoTitle: { type: String, default: '' },
  seoDescription: { type: String, default: '' }
}, { timestamps: true });

categorySchema.index({ published: 1, sortOrder: 1 });
export default mongoose.model('Category', categorySchema);
