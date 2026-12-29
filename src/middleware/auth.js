import jwt from 'jsonwebtoken';
import AdminUser from '../models/AdminUser.js';

const rolePermissions = {
  'super-admin': ['*'],
  'product-manager': ['products.view', 'products.create', 'products.edit', 'media.manage'],
  'marketing-manager': ['ads.view', 'ads.create', 'ads.edit', 'ads.delete', 'reports.view'],
  'enquiry-manager': ['enquiries.view', 'enquiries.manage', 'bookings.manage', 'orders.view', 'orders.manage'],
  administrator: []
};

export async function authenticate(req, res, next) {
  const token = req.cookies?.admin_session;
  if (!token) {
    const customerToken=req.cookies?.customer_session;
    if(customerToken){
      try{
        const payload=jwt.verify(customerToken,process.env.JWT_SECRET,{issuer:'rashid-golo-api',audience:'rashid-golo-customer'});
        const {Customer}=await import('../routes/customer.js');
        const customer=await Customer.findById(payload.sub).select('sessionVersion');
        if(customer && (payload.sv??0)===(customer.sessionVersion??0))return res.status(403).json({message:"You don't have access."});
      }catch(error){if(error.name!=='JsonWebTokenError'&&error.name!=='TokenExpiredError')return next(error);}
    }
    return res.status(401).json({message:'Authentication required.'});
  }
  let payload;
  try {payload=jwt.verify(token,process.env.JWT_SECRET,{issuer:'rashid-golo-api',audience:'rashid-golo-admin'});}
  catch{return res.status(401).json({message:'Authentication required.'});}
  try{
    const user=await AdminUser.findById(payload.sub).select('name email role permissions savedProducts active sessionVersion');
    if(!user?.active||(payload.sv??0)!==(user.sessionVersion??0))return res.status(401).json({message:'This administrator session is no longer valid.'});
    req.admin=user;return next();
  }catch(error){return next(error);}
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
