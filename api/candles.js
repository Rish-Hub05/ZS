// GET /api/candles?sym=SUZLON&tf=15m[&token=12018]
// tf: 1m 3m 5m 15m 30m 1h 75m 1D. Login required.
const { requireAuth, SECURITY_HEADERS } = require('../lib/auth');
const { candles, cleanSym, TF } = require('../lib/angel');

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  res.setHeader('Content-Type', 'application/json');
  const q = new URL(req.url, 'http://x').searchParams;
  const sym = cleanSym(q.get('sym'));
  const tf = q.get('tf') || '1D';
  if (!sym || !TF[tf]) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'Need sym and a valid tf' })); }
  try {
    const { token, rows } = await candles(sym, tf, q.get('token'));
    res.end(JSON.stringify({ sym, tf, token, rows }));
  } catch (e) {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
};
