/**
 * Role-based authorization middleware for CyclePro ERP.
 * Strictly relies on the server-verified JWT claim `req.user.role`.
 */

function requireOwner(req, res, next) {
  const role = String(req.user?.role || '').toUpperCase();
  if (role !== 'OWNER') {
    return res.status(403).json({
      error: 'Forbidden: Owner role required for this action',
      code: 'OWNER_ONLY',
    });
  }
  return next();
}

function requireRole(allowedRoles = []) {
  const normalized = new Set(allowedRoles.map((r) => String(r).toUpperCase()));
  return (req, res, next) => {
    const role = String(req.user?.role || '').toUpperCase();
    if (!normalized.has(role)) {
      return res.status(403).json({
        error: `Forbidden: Requires one of [${Array.from(normalized).join(', ')}]`,
        code: 'ROLE_FORBIDDEN',
      });
    }
    return next();
  };
}

module.exports = {
  requireOwner,
  requireRole,
};
