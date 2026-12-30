import Product from '../models/Product.js';
import Category from '../models/Category.js';

const HEADERS = ['code','name','price','originalPrice','keyFeature','shortDescription','specifications','description','category','brand','imageUrl','availability','featured','seoTitle','seoDescription'];
let lastSync = { status: 'never', lastAttemptAt: null, lastSuccessAt: null, imported: 0, errors: [] };

function parseFeatures(value) {
  if (Array.isArray(value)) return value.map(String).map(x => x.trim()).filter(Boolean);
  return String(value || '').split(/[\n;|]/).map(x => x.trim()).filter(Boolean);
}

function parseSpecifications(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try { return JSON.parse(String(value)); }
  catch { return { details: String(value) }; }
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

async function resolveCategory(name) {
  const categoryName = String(name || '').trim();
  if (!categoryName) throw new Error('Every product must have a category.');
  const slug = slugify(categoryName);
  let category = await Category.findOne({ slug });
  if (!category) category = await Category.create({ name: categoryName, slug, published: true });
  return category;
}

async function callAppsScript(action) {
  const url = process.env.GOOGLE_SHEETS_SYNC_URL;
  const secret = process.env.GOOGLE_SHEETS_SYNC_SECRET;
  if (!url || !secret) throw new Error('Google Sheets sync is not configured. Set GOOGLE_SHEETS_SYNC_URL and GOOGLE_SHEETS_SYNC_SECRET.');
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, secret }),
    signal: AbortSignal.timeout(30000),
    redirect: 'follow'
  });
  if (!response.ok) throw new Error(`Google Sheets endpoint returned HTTP ${response.status}.`);
  const result = await response.json();
  if (!result?.success) throw new Error(result?.error || 'Google Sheets request failed.');
  return result;
}

export function getSheetsSyncStatus() {
  return {
    configured: Boolean(process.env.GOOGLE_SHEETS_SYNC_URL && process.env.GOOGLE_SHEETS_SYNC_SECRET),
    ...lastSync
  };
}

export async function syncProductsFromSheet() {
  lastSync = { ...lastSync, status: 'running', lastAttemptAt: new Date().toISOString(), errors: [] };
  try {
    const result = await callAppsScript('list');
    if (!Array.isArray(result.products)) throw new Error('Google Sheets returned an invalid product list.');
    let imported = 0;
    const errors = [];
    const seen = new Set();

    for (const row of result.products) {
      try {
        const code = String(row.code || '').trim();
        const name = String(row.name || '').trim();
        if (!code || !name) throw new Error('Product code and name are required.');
        if (seen.has(code)) throw new Error(`Duplicate product code in sheet: ${code}`);
        seen.add(code);
        const category = await resolveCategory(row.category);
        const price = numericOrNull(row.price);
        const originalPrice = numericOrNull(row.originalPrice);
        const existing = await Product.findOne({ code });
        const imageUrl = String(row.imageUrl || '').trim();
        const images = imageUrl
          ? [{ url: imageUrl, alt: name, isPrimary: true }]
          : (existing?.images || []);
        const availability = ['unknown','available','unavailable'].includes(String(row.availability || '').toLowerCase())
          ? String(row.availability).toLowerCase() : 'unknown';
        const values = {
          name, category: category._id, brand: String(row.brand || ''),
          keyFeatures: parseFeatures(row.keyFeature), shortDescription: String(row.shortDescription || ''),
          specifications: parseSpecifications(row.specifications), description: String(row.description || ''),
          price, originalPrice, priceOnRequest: price === null, images, availability,
          featured: row.featured === true || String(row.featured).toLowerCase() === 'true',
          seoTitle: String(row.seoTitle || ''), seoDescription: String(row.seoDescription || ''),
          ...(existing ? {} : { status: 'draft' })
        };
        if (existing) {
          Object.assign(existing, values);
          await existing.save();
        } else {
          await Product.create({ ...values, code, slug: slugify(name) + '-' + slugify(code) });
        }
        imported += 1;
      } catch (error) {
        errors.push({ code: String(row.code || ''), message: error.message });
      }
    }

    lastSync = {
      status: errors.length ? 'completed_with_errors' : 'success',
      lastAttemptAt: lastSync.lastAttemptAt,
      lastSuccessAt: new Date().toISOString(),
      imported,
      errors: errors.slice(0, 50)
    };
    return { ...getSheetsSyncStatus(), sheetCount: result.products.length };
  } catch (error) {
    lastSync = { ...lastSync, status: 'failed', errors: [{ message: error.message }] };
    throw error;
  }
}
