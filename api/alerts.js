// GET  /api/alerts                 -> list of price alerts
// POST /api/alerts {action:'add', alerts:[{sym, cond, price, note}]}
//                  {action:'del', id} | {action:'reset', id} | {action:'clearFired'}
// Needs login and Upstash storage. The scheduler (api/cron) checks them and sends Telegram messages.
const crypto = require('crypto');
const { requireAuth, readJSON, sameOrigin, send, SECURITY_HEADERS } = require('../lib/auth');
const store = require('../lib/store');
const { cleanSym } = require('../lib/angel');
const KEY = 'zs:alerts';
const MAX = 200;

function valid(a) {
  const sym = cleanSym(a.sym);
  const price = Number(a.price);
  const cond = a.cond === 'above' ? 'above' : a.cond === 'below' ? 'below' : null;
  if (!sym || !cond || !(price > 0) || !isFinite(price)) return null;
  return { id: crypto.randomBytes(6).toString('hex'), sym, cond, price: Math.round(price * 100) / 100, note: String(a.note || '').slice(0, 100), created: Date.now(), fired: null, firedPrice: null };
}

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  if (!store.enabled()) return send(res, 501, { error: 'Alerts storage is not set up', setup: true });
  try {
    let list = (await store.get(KEY)) || [];
    if (req.method === 'GET') return send(res, 200, { alerts: list });
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    if (!sameOrigin(req)) return send(res, 403, { error: 'Blocked' });
    const b = await readJSON(req, 50000);
    if (b.action === 'add') {
      const add = (Array.isArray(b.alerts) ? b.alerts : []).map(valid).filter(Boolean);
      if (!add.length) return send(res, 400, { error: 'No valid alert' });
      // skip exact duplicates that are still active
      const fresh = add.filter(n => !list.some(o => !o.fired && o.sym === n.sym && o.cond === n.cond && o.price === n.price));
      list = list.concat(fresh);
      if (list.length > MAX) return send(res, 400, { error: 'Too many alerts (max ' + MAX + '). Delete some first.' });
    } else if (b.action === 'del') {
      list = list.filter(a => a.id !== String(b.id));
    } else if (b.action === 'reset') {
      list = list.map(a => a.id === String(b.id) ? { ...a, fired: null, firedPrice: null } : a);
    } else if (b.action === 'clearFired') {
      list = list.filter(a => !a.fired);
    } else return send(res, 400, { error: 'Unknown action' });
    await store.set(KEY, list);
    return send(res, 200, { alerts: list });
  } catch (e) {
    return send(res, 500, { error: String(e.message || e) });
  }
};
