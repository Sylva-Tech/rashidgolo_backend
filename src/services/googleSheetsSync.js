import Product from '../models/Product.js';
import { ensureCatalogueTaxonomy } from './catalogueTaxonomy.js';
import Category from '../models/Category.js';
import Brand from '../models/Brand.js';
import GoogleSheetsSyncState from '../models/GoogleSheetsSyncState.js';

function parseFeatures(value) {
  if (Array.isArray(value)) return value.map(String).map(x => x.trim()).filter(Boolean);
  return String(value || '').split(/[\n;|]/).map(x => x.trim()).filter(Boolean);
}
function parseSpecifications(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try { return JSON.parse(String(value)); } catch { return { details: String(value) }; }
}
function numericOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = Number(String(value).replace(/[,\s]/g, ''));
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error('Price values must be non-negative numbers.');
  return parsed;
}
function slugify(value) {
  return String(value || '').trim().toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
function toSheetRow(product) {
  const p = product.toObject ? product.toObject() : product;
  return {
    code: String(p.code || '').trim(), name: p.name, price: p.price ?? '',
    originalPrice: p.originalPrice ?? '', keyFeature: (p.keyFeatures || []).join('\n'),
    shortDescription: p.shortDescription || '', specifications: JSON.stringify(p.specifications || {}),
    description: p.description || '', category: p.category?.name || p.categoryName || '',
    subcategory: p.subcategory?.name || '', brand: p.brand || '', imageUrl: p.images?.find(x => x.isPrimary)?.url || p.images?.[0]?.url || '',
    availability: p.availability || 'unknown', featured: Boolean(p.featured),
    seoTitle: p.seoTitle || '', seoDescription: p.seoDescription || ''
  };
}
async function callAppsScript(action, product) {
  const url = process.env.GOOGLE_SHEETS_SYNC_URL;
  const secret = process.env.GOOGLE_SHEETS_SYNC_SECRET;
  if (!url || !secret) throw new Error('Google Sheets sync is not configured. Set GOOGLE_SHEETS_SYNC_URL and GOOGLE_SHEETS_SYNC_SECRET.');
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, secret, ...(product ? { product } : {}) }),
    signal: AbortSignal.timeout(30000), redirect: 'follow'
  });
  if (!response.ok) throw new Error(`Google Sheets endpoint returned HTTP ${response.status}.`);
  const result = await response.json();
  if (!result?.success) throw new Error(result?.error || 'Google Sheets request failed.');
  return result;
}
async function updateState(patch) {
  return GoogleSheetsSyncState.findOneAndUpdate(
    { key: 'google-sheets-products' },
    { $set: { ...patch, configured: Boolean(process.env.GOOGLE_SHEETS_SYNC_URL && process.env.GOOGLE_SHEETS_SYNC_SECRET) } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
}
export async function getSheetsSyncStatus() {
  const state = await GoogleSheetsSyncState.findOne({ key: 'google-sheets-products' }).lean();
  return {
    configured: Boolean(process.env.GOOGLE_SHEETS_SYNC_URL && process.env.GOOGLE_SHEETS_SYNC_SECRET),
    status: state?.status || 'never', lastAttemptAt: state?.lastAttemptAt || null,
    lastSuccessAt: state?.lastSuccessAt || null, imported: state?.imported || 0,
    exported: state?.exported || 0, archived: state?.archived || 0, errors: state?.errors || []
  };
}
// Accept legacy/customer-facing sheet category labels and resolve them
// to the canonical parent categories used by the website catalogue.
const CATEGORY_ALIASES = {
  'nails-manicure-and-pedicure': 'nail-care-equipment',
  'manicure-and-pedicure': 'nail-care-equipment',
  'barber-chairs-and-jumbo-seats': 'barber-furniture',
  'salon-styling-chairs': 'salon-furniture',
  'shampoo-and-backwash-units': 'wash-area',
  'led-mirrors': 'mirrors-and-lighting',
  'hood-dryers': 'electrical-equipment',
  'massage-beds-and-pedicure-chairs': 'spa-and-massage',
  'clippers-guards-and-barber-accessories': 'clippers-and-barber-tools',
  'salon-chairs': 'salon-furniture',
  'wash-stations': 'wash-area',
  'barber-chairs': 'barber-furniture',
  'clippers-trimmers': 'clippers-and-barber-tools',
  'station-furniture': 'barber-furniture',
  'sterilizers-warmers': 'electrical-equipment',
  'sterilisers-warmers': 'electrical-equipment',
  'reception-furniture': 'salon-furniture'
};

const SUBCATEGORY_ALIASES = {
  'nails-manicure-and-pedicure': 'manicure-and-pedicure',
  'manicure-and-pedicure': 'manicure-and-pedicure',
  'salon-styling-chairs': 'styling-chairs',
  'shampoo-and-backwash-units': 'shampoo-and-backwash-units',
  'led-mirrors': 'led-mirrors',
  'hood-dryers': 'hood-dryers',
  'salon-chairs': 'styling-chairs',
  'wash-stations': 'shampoo-and-backwash-units',
  'barber-chairs': 'barber-chairs',
  'clippers-trimmers': 'clippers',
  'sterilizers-warmers': 'sterilisers',
  'sterilisers-warmers': 'sterilisers',
  'reception-furniture': 'reception-desks'
};

// Explicit compatibility for legacy spreadsheet labels whose canonical child belongs
// to a different storefront parent. Do not silently remap arbitrary invalid pairs.
const SHEET_CATEGORY_PAIRS = {
  'mirrors-and-lighting:styling-stations': ['salon-furniture', 'styling-stations'],
  'barber-furniture:trolleys': ['salon-furniture', 'trolleys'],
  'salon-reception-furniture:waiting-chairs': ['barber-furniture', 'waiting-chairs']
};
const isBlankCategoryCell = value => !value || /^[-–—]+$/.test(value);
const BRAND_ALIASES = { jumbo: 'unbranded' };

async function resolveCategory(name, subname) {
  const categoryName = String(name || '').trim();
  let subcategoryName = String(subname || '').trim();
  if (!categoryName) throw new Error('Every product must have a category.');

  const sourceSlug = slugify(categoryName);
  let canonicalSlug = CATEGORY_ALIASES[sourceSlug] || sourceSlug;
  if (isBlankCategoryCell(subcategoryName)) subcategoryName = '';
  const pair = SHEET_CATEGORY_PAIRS[sourceSlug + ':' + slugify(subcategoryName)];
  if (pair) { canonicalSlug = pair[0]; subcategoryName = pair[1]; }
  const category = await Category.findOne({
    slug: canonicalSlug, published: true, parent: null
  });
  if (!category) throw new Error('Unknown or inactive category: ' + categoryName);

  if (!subcategoryName && SUBCATEGORY_ALIASES[sourceSlug]) {
    subcategoryName = SUBCATEGORY_ALIASES[sourceSlug];
  }
  if (!subcategoryName) return { category, subcategory: null };

  const subSlug = slugify(subcategoryName);
  const subcategory = await Category.findOne({
    slug: subSlug, published: true, parent: category._id
  });
  if (!subcategory) {
    throw new Error(
      'Unknown or inactive subcategory for ' + categoryName + ': ' + subcategoryName
    );
  }
  return { category, subcategory };
}
export async function exportProductToSheet() { return {skipped:true,reason:'Product details are managed in Google Sheets.'}; }
export async function syncProductsFromSheet() {
  const attemptAt = new Date();
  await updateState({ status: 'running', lastAttemptAt: attemptAt, errors: [] });
  try {
    const result = await callAppsScript('list');
    await ensureCatalogueTaxonomy();
    if (!Array.isArray(result.products)) throw new Error('Google Sheets returned an invalid product list.');
    const errors = []; const seen = new Set(); let imported = 0;
    for (const row of result.products) {
      try {
        const code = String(row.code || '').trim(); const name = String(row.name || '').trim();
        const publish = String(row.publish || '').trim().toLowerCase();
        if (publish && !['yes','no'].includes(publish)) throw new Error('Publish must be yes or no.');
        if (!code || !name) throw new Error('Product code and name are required.');
        if (seen.has(code)) throw new Error(`Duplicate product code in sheet: ${code}`);
        seen.add(code);
        const { category, subcategory } = await resolveCategory(row.category, row.subcategory);
        const brandName = String(row.brand || '').trim();
        const brand = brandName ? await Brand.findOne({ slug: BRAND_ALIASES[slugify(brandName)] || slugify(brandName) }) : null;
        if (brandName && !brand) throw new Error('Unknown brand: ' + brandName);
        const price = numericOrNull(row.price); const sheetOriginalPrice = numericOrNull(row.originalPrice);
        if (price !== null && price <= 0) throw new Error('Selling price must be greater than zero.');
        
        const matches = await Product.find({ code }).select('_id').limit(2);
        if (matches.length > 1) throw new Error(`This product code already exists on multiple website products: ${code}`);
        const existing = matches[0] ? await Product.findById(matches[0]._id) : null;
        // An empty spreadsheet cell means no discount change, not delete the saved discount.
        const originalPrice = sheetOriginalPrice ?? existing?.originalPrice ?? null;
        if (price !== null && originalPrice !== null && originalPrice < price) throw new Error('Original price cannot be lower than selling price. Update the original price explicitly.');
        const imageUrl = String(row.imageUrl || '').trim();
        const images = imageUrl ? [{ url: imageUrl, alt: name, isPrimary: true }] : (existing?.images || []);
        const stock = String(row.availability || '').trim().toLowerCase();
        const stockMap = { 'in stock':'available', 'available':'available', 'out of stock':'unavailable', 'unavailable':'unavailable', 'pre-order':'unknown', 'unknown':'unknown', '':'unknown' };
        if (!Object.hasOwn(stockMap, stock)) throw new Error('Invalid availability. Use available, unavailable or unknown.');
        const availability = stockMap[stock];
        const featuredValue = String(row.featured ?? '').trim().toLowerCase();
        if (!['', 'true', 'false', 'yes', 'no', '1', '0'].includes(featuredValue)) throw new Error('Featured must be yes or no.');
        const featured = ['true', 'yes', '1'].includes(featuredValue);
        if(imageUrl && !imageUrl.startsWith('https://') && !imageUrl.startsWith('http://')) throw new Error('Invalid image URL.');
        const values = {
          name, category: category._id, subcategory: subcategory?._id || null, brand: brand?.name || '',
          keyFeatures: parseFeatures(row.keyFeature), shortDescription: String(row.shortDescription || ''),
          specifications: parseSpecifications(row.specifications), description: String(row.description || ''),
          price, originalPrice, priceOnRequest: price === null, images, availability,
          featured: existing?.featuredOverride ?? featured, status: existing?.adminArchived ? 'archived' : publish === 'no' ? 'archived' : price === null ? 'draft' : publish === 'yes' ? 'published' : (existing?.status || 'published'),
          seoTitle: String(row.seoTitle || ''), seoDescription: String(row.seoDescription || ''),
          catalogueSource: 'google-sheets'
        };
        if (existing) { Object.assign(existing, values); await existing.save(); }
        else await Product.create({ ...values, code, slug: slugify(name) + '-' + slugify(code) });
        imported++;
      } catch (error) { errors.push({ row: row._row || null, code: String(row.code || ''), message: error.message }); }
    }
    // Never interpret an empty sheet as an instruction to archive the entire sheet-managed catalogue.
    if (result.products.length === 0) errors.push({ message: 'The sheet returned zero products; automatic archival was skipped for safety.' });
    // Only archive records previously marked as sheet-managed, and only after a complete, non-empty, error-free read.
    let archived = 0;
    if (!errors.length && result.products.length > 0) {
      const stale = await Product.find({ catalogueSource: 'google-sheets', code: { $nin: [...seen] }, status: { $ne: 'archived' } }).select('_id');
      if (stale.length) {
        const ids = stale.map(x => x._id);
        const resultArchive = await Product.updateMany({ _id: { $in: ids } }, { $set: { status: 'archived' } });
        archived = resultArchive.modifiedCount || 0;
      }
    }
    const status = errors.length ? 'completed_with_errors' : 'success';
    const state = await updateState({ status, lastAttemptAt: attemptAt, ...(errors.length ? {} : { lastSuccessAt: new Date() }), imported, archived, errors: errors.slice(0, 50) });
    return { configured: state.configured, status: state.status, lastAttemptAt: state.lastAttemptAt, lastSuccessAt: state.lastSuccessAt, imported, archived, errors: state.errors, sheetCount: result.products.length };
  } catch (error) {
    await updateState({ status: 'failed', lastAttemptAt: attemptAt, errors: [{ message: error.message }] });
    throw error;
  }
}
