/**
 * Blocks simulation/test-only endpoints in production unless
 * ALLOW_SIMULATION_ENDPOINTS=true is explicitly set.
 */
function requireSimulationEnabled(_req, res, next) {
  const isProd = process.env.NODE_ENV === 'production';
  const explicitAllow = String(process.env.ALLOW_SIMULATION_ENDPOINTS || '').toLowerCase() === 'true';
  if (isProd && !explicitAllow) {
    return res.status(404).json({ error: 'Not found' });
  }
  return next();
}

module.exports = {
  requireSimulationEnabled,
};
