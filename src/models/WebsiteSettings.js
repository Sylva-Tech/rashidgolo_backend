import mongoose from 'mongoose';

const websiteSettingsSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'main' },
  businessName: { type: String, default: 'Rashid Golo Beauty Company' },
  logoUrl: { type: String, default: '' },
  phone: { type: String, default: '+254 208 264 705' },
  localPhone: { type: String, default: '0208 264 705' },
  whatsapp: { type: String, default: '254208264705' },
  email: { type: String, default: 'rashidgolo44@gmail.com' },
  address: { type: String, default: 'Popman House, Nyakach Lane, Moi Avenue, Nairobi CBD' },
  googleMapsUrl: { type: String, default: 'https://www.google.com/maps/search/?api=1&query=-1.281192%2C36.8219642&query_place_id=ChIJu8vjdiMRLxgROhfIms8KR24' },
  hours: { type: String, default: 'Monday to Saturday, 8:00am to 6:00pm; Sunday: awaiting confirmation' },
  paymentPlan: { type: mongoose.Schema.Types.Mixed, default: () => ({ deposit: '10%', dailyPayment: 'KSh 300 per day', note: 'Ask us for full terms.' }) },
  homePage: { type: mongoose.Schema.Types.Mixed, default: () => ({ headline: 'Barber, Salon and Spa Equipment, Wholesale and Retail', introduction: 'Equipment for your barbershop, salon or spa—supplied from the heart of Nairobi. Visit our Moi Avenue showroom or ask our team what is available.' }) },
  deliveryText: { type: String, default: 'Countrywide delivery. Ask us about your location.' },
  theme: { type: mongoose.Schema.Types.Mixed, default: { background: '#121212', surface: '#1E1E1E', gold: '#D4AF37', orange: '#F97316' } },
  homePanels: { type: mongoose.Schema.Types.Mixed, default: () => ({ liveBanner: { enabled: true, productIds: [], intervalMs: 6000, sortOrder: 1 }, flipBanner: { enabled: true, productIds: [], intervalMs: 9000, sortOrder: 2 }, shopPlanner: { enabled: true, productIds: [], sortOrder: 3 }, categories: { enabled: true, categoryIds: [], sortOrder: 4 } }) },
  sections: { type: [mongoose.Schema.Types.Mixed], default: [
    { key: 'hero', label: 'Hero', visible: true, order: 1 },
    { key: 'benefits', label: 'Highlights', visible: true, order: 2 },
    { key: 'categories', label: 'Categories', visible: true, order: 3 },
    { key: 'featured', label: 'Featured products', visible: true, order: 4 },
    { key: 'payment', label: 'Payment plan', visible: true, order: 5 },
    { key: 'services', label: 'Services', visible: true, order: 6 },
    { key: 'showroom', label: 'Showroom call to action', visible: true, order: 7 }
  ] }
}, { timestamps: true });

export default mongoose.model('WebsiteSettings', websiteSettingsSchema);
