// GET /api/status : checks the four Angel One variables are set and that login works.
// Never returns the keys themselves. Login required.
const { requireAuth, SECURITY_HEADERS } = require('../lib/auth');
const { missingEnv, jwt } = require('../lib/angel');

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  res.setHeader('Content-Type', 'application/json');
  const missing = missingEnv();
  if (missing.length) return res.end(JSON.stringify({ ok: false, missing, error: 'Add these in Vercel > Settings > Environment Variables, then redeploy.' }));
  try {
    await jwt(true);
    res.end(JSON.stringify({ ok: true, message: 'Angel One login works.' }));
  } catch (e) {
    res.end(JSON.stringify({ ok: false, error: String(e.message || e) }));
  }
};
