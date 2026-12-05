// Keeps Zone Scope well inside Angel One's API limits so the account is never throttled or blocked.
// Every Angel call waits its turn: calls of one kind are spaced out and capped per minute.
// The page and the scanner pace themselves too; this is the server-side safety net.
const RULES = {
  hist:   { gapMs: 600,  perMin: 90 },  // historical candles (Angel allows more; we stay at about half)
  quote:  { gapMs: 1100, perMin: 40 },  // live quotes (up to 50 symbols per call)
  search: { gapMs: 1100, perMin: 30 },  // symbol search (results cached for 24 h)
  login:  { gapMs: 5000, perMin: 6 },   // logins (session is shared and reused for hours)
  other:  { gapMs: 1100, perMin: 30 }
};
const state = {};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function wait(kind) {
  const rule = RULES[kind] || RULES.other;
  const s = state[kind] || (state[kind] = { next: 0, hits: [] });
  for (;;) {
    const now = Date.now();
    s.hits = s.hits.filter(t => now - t < 60000);
    if (s.hits.length >= rule.perMin) { await sleep(60000 - (now - s.hits[0]) + 50); continue; }
    const at = Math.max(now, s.next);
    s.next = at + rule.gapMs;
    s.hits.push(at);
    if (at > now) await sleep(at - now);
    return;
  }
}

function kindOf(path) {
  if (path.includes('getCandleData')) return 'hist';
  if (path.includes('/quote')) return 'quote';
  if (path.includes('searchScrip')) return 'search';
  if (path.includes('loginByPassword')) return 'login';
  return 'other';
}

module.exports = { wait, kindOf, RULES, _reset: () => { for (const k in state) delete state[k]; } };
