// GET  /api/ideas                          -> swing + intraday ideas, market regime, track record
// POST /api/ideas {action:'step', job:'swing'|'intraday', restart?}  -> run one batch now (same-site only)
const { requireAuth, readJSON, sameOrigin, send, SECURITY_HEADERS } = require('../lib/auth');
const ideas = require('../lib/ideas');

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  try {
    if (req.method === 'GET') return send(res, 200, await ideas.getAll());
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    if (!sameOrigin(req)) return send(res, 403, { error: 'Blocked' });
    const b = await readJSON(req, 2000);
    if (b.action !== 'step') return send(res, 400, { error: 'Unknown action' });
    const out = b.job === 'intraday'
      ? await ideas.stepIntraday({ force: true, budget: 25000 })
      : await ideas.stepSwing({ force: true, restart: !!b.restart, budget: 25000 });
    return send(res, 200, out);
  } catch (e) {
    return send(res, 500, { error: String(e.message || e) });
  }
};
