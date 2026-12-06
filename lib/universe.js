// The stock list Ideas scans: every NSE stock that has futures (the F&O list, about 200 liquid names)
// plus your watchlist. Built once a day from Angel One's public instrument file, cached in storage.
const store = require('./store');

const MASTER = 'https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json';
let fetchImpl = (...a) => fetch(...a);
const _setFetch = f => { fetchImpl = f; };

const istDate = (ms = Date.now()) => new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

async function build(extraSyms) {
  const r = await fetchImpl(MASTER, { signal: AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined });
  if (!r.ok) throw new Error('Could not download the instrument list (HTTP ' + r.status + ')');
  const list = await r.json();
  const lots = new Map();     // underlying -> lot size (from stock futures)
  const eq = new Map();       // symbol -> NSE cash token
  for (const x of list) {
    if (x.exch_seg === 'NFO' && x.instrumenttype === 'FUTSTK' && x.name) {
      if (!lots.has(x.name)) lots.set(x.name, +x.lotsize || 1);
    } else if (x.exch_seg === 'NSE' && /-EQ$/.test(x.symbol || '')) {
      eq.set(String(x.symbol).replace(/-EQ$/, ''), String(x.token));
    }
  }
  const out = [];
  for (const [sym, lot] of lots) if (eq.has(sym)) out.push({ sym, token: eq.get(sym), lot, fno: true });
  for (const s of extraSyms || []) {
    if (!out.some(o => o.sym === s) && eq.has(s)) out.push({ sym: s, token: eq.get(s), lot: 1, fno: false });
  }
  out.sort((a, b) => a.sym.localeCompare(b.sym));
  if (out.length < 50) throw new Error('Instrument list looked wrong (only ' + out.length + ' stocks)');
  return out;
}

async function getUniverse(extraSyms) {
  const today = istDate();
  if (store.enabled()) {
    const c = await store.get('zs:universe');
    if (c && c.date === today && Array.isArray(c.list)) {
      // add watchlist symbols that are already known; new ones are picked up at the next daily rebuild
      return c.list;
    }
  }
  const list = await build(extraSyms);
  if (store.enabled()) await store.set('zs:universe', { date: today, list }, 3 * 86400);
  return list;
}

module.exports = { getUniverse, build, istDate, MASTER, _setFetch };
