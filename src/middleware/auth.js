import jwt from 'jsonwebtoken';
import AdminUser from '../models/AdminUser.js';

const rolePermissions = {
  'super-admin': ['*'],
  'product-manager': ['products.view', 'products.create', 'products.edit', 'home.categories.view', 'home.categories.edit', 'media.manage'],
  'marketing-manager': ['ads.view', 'ads.create', 'ads.edit', 'ads.delete', 'home.live.view', 'home.live.edit', 'home.flip.view', 'home.flip.edit', 'home.planner.view', 'home.planner.edit', 'reports.view'],
  'enquiry-manager': ['enquiries.view', 'enquiries.manage', 'bookings.manage', 'orders.view', 'orders.manage'],
  administrator: []
};

export async function authenticate(req, res, next) {
  try {
    const token = req.cookies?.admin_session;
    if (!token) return res.status(401).json({ message: 'Authentication required.' });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'rashid-golo-api', audience: 'rashid-golo-admin' });
    const user = await AdminUser.findById(payload.sub).select('name email role permissions active sessionVersion');
    if (!user?.active || (payload.sv ?? 0) !== (user.sessionVersion ?? 0)) return res.status(401).json({ message: 'This administrator session is no longer valid.' });
    req.admin = user;
    next();
  } catch {
    res.status(401).json({ message: 'Authentication required.' });
  }
}

export function authorize(permission) {
  return (req, res, next) => {
    const granted = new Set([...(rolePermissions[req.admin?.role] || []), ...(req.admin?.permissions || [])]);
    const impliedEdit = permission.endsWith('.view') ? permission.slice(0, -5) + '.edit' : null;
    const legacyCategoryGrant = permission.startsWith('home.categories.') && granted.has('categories.manage');
    if (granted.has('*') || granted.has(permission) || (impliedEdit && granted.has(impliedEdit)) || legacyCategoryGrant) return next();
    return res.status(403).json({ message: 'You do not have permission to perform this action.' });
  };
}

export function permissionsForRole(role) {
  return rolePermissions[role] || [];
}
