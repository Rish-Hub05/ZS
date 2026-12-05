// GET /api/quotes?syms=SUZLON,AGL,NIFTY[&tokens=12018,,99926000]
// Live price, day open/high/low, previous close and volume. Login required.
const { requireAuth, SECURITY_HEADERS } = require('../lib/auth');
const { quotes, cleanSym } = require('../lib/angel');

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  res.setHeader('Content-Type', 'application/json');
  const q = new URL(req.url, 'http://x').searchParams;
  const syms = (q.get('syms') || '').split(',').map(cleanSym).filter(Boolean).slice(0, 100);
  const toks = (q.get('tokens') || '').split(',');
  if (!syms.length) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'Need syms' })); }
  try {
    const out = await quotes(syms.map((sym, i) => ({ sym, token: toks[i] })));
    res.end(JSON.stringify(out));
  } catch (e) {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
};
