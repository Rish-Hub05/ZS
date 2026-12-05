// GET /api/holdings : your holdings at Angel One (read-only). Empty if you hold elsewhere.
const { requireAuth, send, SECURITY_HEADERS } = require('../lib/auth');
const { holdings } = require('../lib/angel');

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  try {
    return send(res, 200, { holdings: await holdings() });
  } catch (e) {
    return send(res, 502, { error: String(e.message || e) });
  }
};
