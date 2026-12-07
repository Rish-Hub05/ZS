// Keeps Zone Scope well inside Angel One's API limits.
// Vercel can run several copies of the server at once, so the pace is enforced through
// Upstash (shared by every copy). Without storage it falls back to a per-copy queue.
const store = require('./store');

// Minimum gap between two calls of one kind, shared across all server copies. Roughly half of Angel One's limits.
const RULES = {
  hist:   { windowMs: 1200, gapMs: 1200 },   // candles: ≤ 50 a minute
  quote:  { windowMs: 1200, gapMs: 1200 },   // quotes (up to 50 symbols per call)
  search: { windowMs: 2500, gapMs: 2500 },   // symbol search (cached for 30 days)
  login:  { windowMs: 10000, gapMs: 10000 }, // logins (session shared for 6 hours)
  other:  { windowMs: 2000, gapMs: 2000 }
};
const local = {};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitLocal(kind) {
  const rule = RULES[kind] || RULES.other;
  const s = local[kind] || (local[kind] = { next: 0 });
  const now = Date.now(), at = Math.max(now, s.next);
  s.next = at + rule.gapMs;
  if (at > now) await sleep(at - now);
}

async function wait(kind, maxWaitMs = 40000) {
  const rule = RULES[kind] || RULES.other;
  if (!store.enabled()) return waitLocal(kind);
  const t0 = Date.now(), key = 'zs:rl:' + kind;
  for (;;) {
    let got;
    try { got = await store.lock(key, rule.gapMs); }   // only one caller per gap, across all server copies
    catch (e) { return waitLocal(kind); }              // storage hiccup: fall back, never block forever
    if (got) return;
    if (Date.now() - t0 > maxWaitMs) throw new Error('Angel One is busy right now. Try again in a minute.');
    let left = rule.gapMs;
    try { left = await store.pttl(key); } catch (e) {}
    await sleep(Math.max(40, left) + 10 + Math.floor(Math.random() * 150));
  }
}

function kindOf(path) {
  if (path.includes('getCandleData')) return 'hist';
  if (path.includes('/quote')) return 'quote';
  if (path.includes('searchScrip')) return 'search';
  if (path.includes('loginByPassword')) return 'login';
  return 'other';
}

module.exports = { wait, kindOf, RULES, sleep, _reset: () => { for (const k in local) delete local[k]; } };
