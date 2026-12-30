import Product from '../models/Product.js';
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
    brand: p.brand || '', imageUrl: p.images?.find(x => x.isPrimary)?.url || p.images?.[0]?.url || '',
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
async function resolveCategory(name, subname) {
 const parent = await Category.findOne({name:new RegExp('^'+String(name||'').trim().replace(/[.*+?^${}()|[\]\\]/g,'\\async function resolveCategory(name) {
  const categoryName = String(name || '').trim();
  if (!categoryName) throw new Error('Every product must have a category.');
  const slug = slugify(categoryName);
  let category = await Category.findOne({ slug });
  if (!category) category = await Category.create({ name: categoryName, slug, published: true });
  return category;
}')+'
export async function exportProductToSheet(product) {
  return { skipped: true, reason: 'Product details are managed in Google Sheets.' };
  if (!product?.code || !String(product.code).trim()) return { skipped: true, reason: 'Product has no catalogue code.' };
  try {
    const populated = await Product.findById(product._id).populate('category');
    if (!populated) return { skipped: true, reason: 'Product no longer exists.' };
    const result = await callAppsScript('upsert', toSheetRow(populated));
    await updateState({ status: 'success', lastAttemptAt: new Date(), lastSuccessAt: new Date(), exported: 1, errors: [] });
    return result;
  } catch (error) {
    await updateState({ status: 'completed_with_errors', lastAttemptAt: new Date(), errors: [{ code: product.code, message: error.message }].slice(0, 50) });
    return { synced: false, warning: error.message };
  }
}
export async function syncProductsFromSheet() {
  const attemptAt = new Date();
  await updateState({ status: 'running', lastAttemptAt: attemptAt, errors: [] });
  try {
    const result = await callAppsScript('list');
    if (!Array.isArray(result.products)) throw new Error('Google Sheets returned an invalid product list.');
    const errors = []; const seen = new Set(); let imported = 0;
    for (const row of result.products) {
      try {
        const code = String(row.code || '').trim(); const name = String(row.name || '').trim();
        const publish = String(row.publish || '').trim().toLowerCase();
        if (!['yes','no'].includes(publish)) throw new Error('Publish must be yes or no.');
        if (!code || !name) throw new Error('Product code and name are required.');
        if (seen.has(code)) throw new Error(`Duplicate product code in sheet: ${code}`);
        seen.add(code);
        const {parent:category,sub} = await resolveCategory(row.category,row.subcategory);
        const brand = await Brand.findOne({name:new RegExp('^'+String(row.brand||'').trim().replace(/[.*+?^${}()|[\]\\]/g,'\\const category = await resolveCategory(row.category);
        const price = numericOrNull(row.price); const originalPrice = numericOrNull(row.originalPrice);')+'
        const matches = await Product.find({ code }).select('_id').limit(2);
        if (matches.length > 1) throw new Error(`This product code already exists on multiple website products: ${code}`);
        const existing = matches[0] ? await Product.findById(matches[0]._id) : null;
        const imageUrl = String(row.imageUrl || '').trim();
        const images = imageUrl ? [{ url: imageUrl, alt: name, isPrimary: true }] : (existing?.images || []);
        const stock = String(row.stockStatus||'').trim().toLowerCase();
        if(!['in stock','out of stock','pre-order'].includes(stock)) throw new Error('Invalid stock status.');
        const availability = stock==='in stock'?'available':stock==='out of stock'?'unavailable':'unknown';
        if(imageUrl && !/^https?:\/\//i.test(imageUrl)) throw new Error('Invalid image URL.');
        const values = {
          name, category: category._id, subcategory:sub._id, brand: brand.name,
          keyFeatures: parseFeatures(row.keyFeature), shortDescription: String(row.shortDescription || ''),
          specifications: parseSpecifications(row.specifications), description: String(row.description || ''),
          price, originalPrice, priceOnRequest: price === null, images, availability,
          featured: existing?.featured || false, status:publish==='yes'?'published':'archived',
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
,'i'),published:true,parent:null});
 if(!parent) throw new Error('Unknown or inactive category.');
 const sub = await Category.findOne({name:new RegExp('^'+String(subname||'').trim().replace(/[.*+?^${}()|[\]\\]/g,'\\async function resolveCategory(name) {
  const categoryName = String(name || '').trim();
  if (!categoryName) throw new Error('Every product must have a category.');
  const slug = slugify(categoryName);
  let category = await Category.findOne({ slug });
  if (!category) category = await Category.create({ name: categoryName, slug, published: true });
  return category;
}')+'
export async function exportProductToSheet(product) {
  if (!product?.code || !String(product.code).trim()) return { skipped: true, reason: 'Product has no catalogue code.' };
  try {
    const populated = await Product.findById(product._id).populate('category');
    if (!populated) return { skipped: true, reason: 'Product no longer exists.' };
    const result = await callAppsScript('upsert', toSheetRow(populated));
    await updateState({ status: 'success', lastAttemptAt: new Date(), lastSuccessAt: new Date(), exported: 1, errors: [] });
    return result;
  } catch (error) {
    await updateState({ status: 'completed_with_errors', lastAttemptAt: new Date(), errors: [{ code: product.code, message: error.message }].slice(0, 50) });
    return { synced: false, warning: error.message };
  }
}
export async function syncProductsFromSheet() {
  const attemptAt = new Date();
  await updateState({ status: 'running', lastAttemptAt: attemptAt, errors: [] });
  try {
    const result = await callAppsScript('list');
    if (!Array.isArray(result.products)) throw new Error('Google Sheets returned an invalid product list.');
    const errors = []; const seen = new Set(); let imported = 0;
    for (const row of result.products) {
      try {
        const code = String(row.code || '').trim(); const name = String(row.name || '').trim();
        if (!code || !name) throw new Error('Product code and name are required.');
        if (seen.has(code)) throw new Error(`Duplicate product code in sheet: ${code}`);
        seen.add(code);
        const category = await resolveCategory(row.category);
        const price = numericOrNull(row.price); const originalPrice = numericOrNull(row.originalPrice);
        const matches = await Product.find({ code }).select('_id').limit(2);
        if (matches.length > 1) throw new Error(`This product code already exists on multiple website products: ${code}`);
        const existing = matches[0] ? await Product.findById(matches[0]._id) : null;
        const imageUrl = String(row.imageUrl || '').trim();
        const images = imageUrl ? [{ url: imageUrl, alt: name, isPrimary: true }] : (existing?.images || []);
        const availability = ['unknown','available','unavailable'].includes(String(row.availability || '').toLowerCase()) ? String(row.availability).toLowerCase() : 'unknown';
        const values = {
          name, category: category._id, brand: String(row.brand || ''),
          keyFeatures: parseFeatures(row.keyFeature), shortDescription: String(row.shortDescription || ''),
          specifications: parseSpecifications(row.specifications), description: String(row.description || ''),
          price, originalPrice, priceOnRequest: price === null, images, availability,
          featured: row.featured === true || String(row.featured).toLowerCase() === 'true',
          seoTitle: String(row.seoTitle || ''), seoDescription: String(row.seoDescription || ''),
          catalogueSource: 'google-sheets', ...(existing ? {} : { status: 'draft' })
        };
        if (existing) { Object.assign(existing, values); await existing.save(); }
        else await Product.create({ ...values, code, slug: slugify(name) + '-' + slugify(code) });
        imported++;
      } catch (error) { errors.push({ code: String(row.code || ''), message: error.message }); }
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
,'i'),published:true,parent:parent._id});
 if(!sub) throw new Error('Unknown or inactive subcategory.');
 return {parent,sub};
}
export async function exportProductToSheet(product) {
  if (!product?.code || !String(product.code).trim()) return { skipped: true, reason: 'Product has no catalogue code.' };
  try {
    const populated = await Product.findById(product._id).populate('category');
    if (!populated) return { skipped: true, reason: 'Product no longer exists.' };
    const result = await callAppsScript('upsert', toSheetRow(populated));
    await updateState({ status: 'success', lastAttemptAt: new Date(), lastSuccessAt: new Date(), exported: 1, errors: [] });
    return result;
  } catch (error) {
    await updateState({ status: 'completed_with_errors', lastAttemptAt: new Date(), errors: [{ code: product.code, message: error.message }].slice(0, 50) });
    return { synced: false, warning: error.message };
  }
}
export async function syncProductsFromSheet() {
  const attemptAt = new Date();
  await updateState({ status: 'running', lastAttemptAt: attemptAt, errors: [] });
  try {
    const result = await callAppsScript('list');
    if (!Array.isArray(result.products)) throw new Error('Google Sheets returned an invalid product list.');
    const errors = []; const seen = new Set(); let imported = 0;
    for (const row of result.products) {
      try {
        const code = String(row.code || '').trim(); const name = String(row.name || '').trim();
        if (!code || !name) throw new Error('Product code and name are required.');
        if (seen.has(code)) throw new Error(`Duplicate product code in sheet: ${code}`);
        seen.add(code);
        const category = await resolveCategory(row.category);
        const price = numericOrNull(row.price); const originalPrice = numericOrNull(row.originalPrice);
        const matches = await Product.find({ code }).select('_id').limit(2);
        if (matches.length > 1) throw new Error(`This product code already exists on multiple website products: ${code}`);
        const existing = matches[0] ? await Product.findById(matches[0]._id) : null;
        const imageUrl = String(row.imageUrl || '').trim();
        const images = imageUrl ? [{ url: imageUrl, alt: name, isPrimary: true }] : (existing?.images || []);
        const availability = ['unknown','available','unavailable'].includes(String(row.availability || '').toLowerCase()) ? String(row.availability).toLowerCase() : 'unknown';
        const values = {
          name, category: category._id, brand: String(row.brand || ''),
          keyFeatures: parseFeatures(row.keyFeature), shortDescription: String(row.shortDescription || ''),
          specifications: parseSpecifications(row.specifications), description: String(row.description || ''),
          price, originalPrice, priceOnRequest: price === null, images, availability,
          featured: row.featured === true || String(row.featured).toLowerCase() === 'true',
          seoTitle: String(row.seoTitle || ''), seoDescription: String(row.seoDescription || ''),
          catalogueSource: 'google-sheets', ...(existing ? {} : { status: 'draft' })
        };
        if (existing) { Object.assign(existing, values); await existing.save(); }
        else await Product.create({ ...values, code, slug: slugify(name) + '-' + slugify(code) });
        imported++;
      } catch (error) { errors.push({ code: String(row.code || ''), message: error.message }); }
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
,'i')});
        if (!brand) throw new Error('Unknown brand.');
        const originalPrice = numericOrNull(row.price); const offer = numericOrNull(row.offerPrice);
        if(offer!==null && (originalPrice===null || offer>originalPrice)) throw new Error('Offer price requires a regular price and cannot exceed it.');
        const price = offer ?? originalPrice;
        const matches = await Product.find({ code }).select('_id').limit(2);
        if (matches.length > 1) throw new Error(`This product code already exists on multiple website products: ${code}`);
        const existing = matches[0] ? await Product.findById(matches[0]._id) : null;
        const imageUrl = String(row.imageUrl || '').trim();
        const images = imageUrl ? [{ url: imageUrl, alt: name, isPrimary: true }] : (existing?.images || []);
        const availability = ['unknown','available','unavailable'].includes(String(row.availability || '').toLowerCase()) ? String(row.availability).toLowerCase() : 'unknown';
        const values = {
          name, category: category._id, brand: String(row.brand || ''),
          keyFeatures: parseFeatures(row.keyFeature), shortDescription: String(row.shortDescription || ''),
          specifications: parseSpecifications(row.specifications), description: String(row.description || ''),
          price, originalPrice, priceOnRequest: price === null, images, availability,
          featured: row.featured === true || String(row.featured).toLowerCase() === 'true',
          seoTitle: String(row.seoTitle || ''), seoDescription: String(row.seoDescription || ''),
          catalogueSource: 'google-sheets', ...(existing ? {} : { status: 'draft' })
        };
        if (existing) { Object.assign(existing, values); await existing.save(); }
        else await Product.create({ ...values, code, slug: slugify(name) + '-' + slugify(code) });
        imported++;
      } catch (error) { errors.push({ code: String(row.code || ''), message: error.message }); }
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
,'i'),published:true,parent:null});
 if(!parent) throw new Error('Unknown or inactive category.');
 const sub = await Category.findOne({name:new RegExp('^'+String(subname||'').trim().replace(/[.*+?^${}()|[\]\\]/g,'\\async function resolveCategory(name) {
  const categoryName = String(name || '').trim();
  if (!categoryName) throw new Error('Every product must have a category.');
  const slug = slugify(categoryName);
  let category = await Category.findOne({ slug });
  if (!category) category = await Category.create({ name: categoryName, slug, published: true });
  return category;
}')+'
export async function exportProductToSheet(product) {
  if (!product?.code || !String(product.code).trim()) return { skipped: true, reason: 'Product has no catalogue code.' };
  try {
    const populated = await Product.findById(product._id).populate('category');
    if (!populated) return { skipped: true, reason: 'Product no longer exists.' };
    const result = await callAppsScript('upsert', toSheetRow(populated));
    await updateState({ status: 'success', lastAttemptAt: new Date(), lastSuccessAt: new Date(), exported: 1, errors: [] });
    return result;
  } catch (error) {
    await updateState({ status: 'completed_with_errors', lastAttemptAt: new Date(), errors: [{ code: product.code, message: error.message }].slice(0, 50) });
    return { synced: false, warning: error.message };
  }
}
export async function syncProductsFromSheet() {
  const attemptAt = new Date();
  await updateState({ status: 'running', lastAttemptAt: attemptAt, errors: [] });
  try {
    const result = await callAppsScript('list');
    if (!Array.isArray(result.products)) throw new Error('Google Sheets returned an invalid product list.');
    const errors = []; const seen = new Set(); let imported = 0;
    for (const row of result.products) {
      try {
        const code = String(row.code || '').trim(); const name = String(row.name || '').trim();
        if (!code || !name) throw new Error('Product code and name are required.');
        if (seen.has(code)) throw new Error(`Duplicate product code in sheet: ${code}`);
        seen.add(code);
        const category = await resolveCategory(row.category);
        const price = numericOrNull(row.price); const originalPrice = numericOrNull(row.originalPrice);
        const matches = await Product.find({ code }).select('_id').limit(2);
        if (matches.length > 1) throw new Error(`This product code already exists on multiple website products: ${code}`);
        const existing = matches[0] ? await Product.findById(matches[0]._id) : null;
        const imageUrl = String(row.imageUrl || '').trim();
        const images = imageUrl ? [{ url: imageUrl, alt: name, isPrimary: true }] : (existing?.images || []);
        const availability = ['unknown','available','unavailable'].includes(String(row.availability || '').toLowerCase()) ? String(row.availability).toLowerCase() : 'unknown';
        const values = {
          name, category: category._id, brand: String(row.brand || ''),
          keyFeatures: parseFeatures(row.keyFeature), shortDescription: String(row.shortDescription || ''),
          specifications: parseSpecifications(row.specifications), description: String(row.description || ''),
          price, originalPrice, priceOnRequest: price === null, images, availability,
          featured: row.featured === true || String(row.featured).toLowerCase() === 'true',
          seoTitle: String(row.seoTitle || ''), seoDescription: String(row.seoDescription || ''),
          catalogueSource: 'google-sheets', ...(existing ? {} : { status: 'draft' })
        };
        if (existing) { Object.assign(existing, values); await existing.save(); }
        else await Product.create({ ...values, code, slug: slugify(name) + '-' + slugify(code) });
        imported++;
      } catch (error) { errors.push({ code: String(row.code || ''), message: error.message }); }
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
,'i'),published:true,parent:parent._id});
 if(!sub) throw new Error('Unknown or inactive subcategory.');
 return {parent,sub};
}
export async function exportProductToSheet(product) {
  if (!product?.code || !String(product.code).trim()) return { skipped: true, reason: 'Product has no catalogue code.' };
  try {
    const populated = await Product.findById(product._id).populate('category');
    if (!populated) return { skipped: true, reason: 'Product no longer exists.' };
    const result = await callAppsScript('upsert', toSheetRow(populated));
    await updateState({ status: 'success', lastAttemptAt: new Date(), lastSuccessAt: new Date(), exported: 1, errors: [] });
    return result;
  } catch (error) {
    await updateState({ status: 'completed_with_errors', lastAttemptAt: new Date(), errors: [{ code: product.code, message: error.message }].slice(0, 50) });
    return { synced: false, warning: error.message };
  }
}
export async function syncProductsFromSheet() {
  const attemptAt = new Date();
  await updateState({ status: 'running', lastAttemptAt: attemptAt, errors: [] });
  try {
    const result = await callAppsScript('list');
    if (!Array.isArray(result.products)) throw new Error('Google Sheets returned an invalid product list.');
    const errors = []; const seen = new Set(); let imported = 0;
    for (const row of result.products) {
      try {
        const code = String(row.code || '').trim(); const name = String(row.name || '').trim();
        if (!code || !name) throw new Error('Product code and name are required.');
        if (seen.has(code)) throw new Error(`Duplicate product code in sheet: ${code}`);
        seen.add(code);
        const category = await resolveCategory(row.category);
        const price = numericOrNull(row.price); const originalPrice = numericOrNull(row.originalPrice);
        const matches = await Product.find({ code }).select('_id').limit(2);
        if (matches.length > 1) throw new Error(`This product code already exists on multiple website products: ${code}`);
        const existing = matches[0] ? await Product.findById(matches[0]._id) : null;
        const imageUrl = String(row.imageUrl || '').trim();
        const images = imageUrl ? [{ url: imageUrl, alt: name, isPrimary: true }] : (existing?.images || []);
        const availability = ['unknown','available','unavailable'].includes(String(row.availability || '').toLowerCase()) ? String(row.availability).toLowerCase() : 'unknown';
        const values = {
          name, category: category._id, brand: String(row.brand || ''),
          keyFeatures: parseFeatures(row.keyFeature), shortDescription: String(row.shortDescription || ''),
          specifications: parseSpecifications(row.specifications), description: String(row.description || ''),
          price, originalPrice, priceOnRequest: price === null, images, availability,
          featured: row.featured === true || String(row.featured).toLowerCase() === 'true',
          seoTitle: String(row.seoTitle || ''), seoDescription: String(row.seoDescription || ''),
          catalogueSource: 'google-sheets', ...(existing ? {} : { status: 'draft' })
        };
        if (existing) { Object.assign(existing, values); await existing.save(); }
        else await Product.create({ ...values, code, slug: slugify(name) + '-' + slugify(code) });
        imported++;
      } catch (error) { errors.push({ code: String(row.code || ''), message: error.message }); }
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
