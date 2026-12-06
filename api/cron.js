// Called by a free scheduler (cron-job.org) with your secret key:
//   .../api/cron?key=KEY               price alerts (every 5 min, 09:15-15:35)
//   .../api/cron?key=KEY&job=swing     swing ideas scan, in batches (every 5 min, 15:45-17:00)
//   .../api/cron?key=KEY&job=intraday  intraday ideas (every 15 min, 09:45-14:30)
// It runs only during NSE hours (Mon-Fri 09:15-15:35 IST), makes ONE quotes call for all
// alert symbols, and sends a Telegram message for each alert that is crossed.
const crypto = require('crypto');
const { send, SECURITY_HEADERS } = require('../lib/auth');
const store = require('../lib/store');
const tg = require('../lib/telegram');
const { quotes } = require('../lib/angel');

function keyOk(given) {
  const real = process.env.ZS_CRON_KEY;
  if (!real || real.length < 20) return false;
  const h = v => crypto.createHash('sha256').update(String(v)).digest();
  return crypto.timingSafeEqual(h(given || ''), h(real));
}

function marketOpen(now = Date.now()) {
  const d = new Date(now + 5.5 * 3600 * 1000);
  const dow = d.getUTCDay(), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return dow >= 1 && dow <= 5 && m >= 9 * 60 + 15 && m <= 15 * 60 + 35;
}

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  const q = new URL(req.url, 'http://x').searchParams;
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!keyOk(q.get('key') || auth)) return send(res, 401, { error: 'bad key' });
  const job = q.get('job') || 'alerts';
  if (job === 'swing' || job === 'intraday') {
    try {
      const ideas = require('../lib/ideas');
      const force = q.get('force') === '1';
      return send(res, 200, job === 'swing' ? await ideas.stepSwing({ force }) : await ideas.stepIntraday({ force }));
    } catch (e) { return send(res, 200, { ok: false, error: String(e.message || e) }); }
  }
  if (!marketOpen() && q.get('force') !== '1') return send(res, 200, { ok: true, skipped: 'market closed' });
  if (!store.enabled()) return send(res, 200, { ok: false, error: 'storage not set up' });
  try {
    const list = (await store.get('zs:alerts')) || [];
    const active = list.filter(a => !a.fired);
    if (!active.length) return send(res, 200, { ok: true, checked: 0 });
    const syms = [...new Set(active.map(a => a.sym))].slice(0, 100);
    const { quotes: qs } = await quotes(syms.map(sym => ({ sym })));
    const fired = [];
    for (const a of active) {
      const ql = qs[a.sym];
      if (!ql || !(ql.ltp > 0)) continue;
      const hit = a.cond === 'above' ? ql.ltp >= a.price : ql.ltp <= a.price;
      if (hit) { a.fired = Date.now(); a.firedPrice = ql.ltp; fired.push(a); }
    }
    if (fired.length) {
      await store.set('zs:alerts', list);
      if (tg.enabled()) {
        const lines = fired.map(a => `${a.sym} ${a.cond === 'above' ? 'rose to' : 'fell to'} ₹${a.firedPrice} (alert ${a.cond} ₹${a.price})${a.note ? ' · ' + a.note : ''}`);
        try { await tg.send('Zone Scope alert\n' + lines.join('\n')); } catch (e) { return send(res, 200, { ok: false, fired: fired.length, error: e.message }); }
      }
    }
    return send(res, 200, { ok: true, checked: active.length, fired: fired.length });
  } catch (e) {
    return send(res, 200, { ok: false, error: String(e.message || e) });
  }
};
module.exports.marketOpen = marketOpen;
