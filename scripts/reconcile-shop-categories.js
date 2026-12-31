import 'dotenv/config';
import mongoose from 'mongoose';
import Category from '../src/models/Category.js';

const names = ['Barber Chairs','Barber Furniture','Barber Stations','Blades','Brushes','Capes','Clippers','Combs','Conditioner','Curlers','Disposables','Facial Beds'];
const slugify = name => name.toLowerCase().replace(/\s+/g, '-');
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
const apply = process.argv.includes('--apply');
try {
  await mongoose.connect(process.env.MONGODB_URI);
  for (const [index,name] of names.entries()) {
    const slug = slugify(name);
    const existing = await Category.findOne({slug});
    if (existing?.parent) {
      console.error('CONFLICT: '+slug+' is currently a subcategory; review before reassigning products.');
      continue;
    }
    if (!existing) {
      console.log((apply?'Creating: ':'Would create: ')+name);
      if (apply) await Category.create({name,slug,parent:null,sortOrder:index+1,published:true});
    } else {
      console.log((apply?'Ordering: ':'Would order: ')+name);
      if (apply) await Category.updateOne({_id:existing._id},{$set:{sortOrder:index+1}});
    }
  }
} finally { await mongoose.disconnect(); }
