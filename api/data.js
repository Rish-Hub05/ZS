// GET  /api/data  -> your synced watchlist, holdings, journal and settings
// PUT  /api/data  -> save them (same-site only). Needs login and Upstash storage.
const { requireAuth, readJSON, sameOrigin, send, SECURITY_HEADERS } = require('../lib/auth');
const store = require('../lib/store');
const KEY = 'zs:data';

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  if (!store.enabled()) return send(res, 501, { error: 'Sync is not set up', setup: true });
  try {
    if (req.method === 'GET') return send(res, 200, { data: await store.get(KEY) });
    if (req.method === 'PUT') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'Blocked' });
      const b = await readJSON(req, 400000);
      const clean = {
        at: Date.now(),
        wl: Array.isArray(b.wl) ? b.wl.map(String).slice(0, 300) : [],
        hold: b.hold && typeof b.hold === 'object' ? b.hold : {},
        journal: Array.isArray(b.journal) ? b.journal.slice(0, 5000) : [],
        settings: b.settings && typeof b.settings === 'object' ? b.settings : {},
        universe: typeof b.universe === 'string' ? b.universe.slice(0, 20000) : ''
      };
      await store.set(KEY, clean);
      return send(res, 200, { ok: true, at: clean.at });
    }
    return send(res, 405, { error: 'Method not allowed' });
  } catch (e) {
    return send(res, 500, { error: String(e.message || e) });
  }
};
