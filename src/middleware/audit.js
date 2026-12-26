import AuditLog from '../models/AuditLog.js';

export function audit(action, resource) {
  return (req, _res, next) => {
    resTrack(req, action, resource);
    next();
  };
}

function resTrack(req, action, resource) {
  req.auditEvent = () => AuditLog.create({
    actor: req.admin?._id,
    action,
    resource,
    resourceId: req.params.id || '',
    ip: req.ip
  }).catch((error) => console.error('Audit log write failed:', error.message));
}
