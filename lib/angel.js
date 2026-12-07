// Angel One SmartAPI client for Zone Scope (read-only: login, symbol search, candles, quotes).
// It never places orders. Keys come only from Vercel environment variables:
//   ANGEL_API_KEY, ANGEL_CLIENT_ID, ANGEL_PIN, ANGEL_TOTP_SECRET
const { totp } = require('./totp');
const limit = require('./limit');
const store = require('./store');

const BASE = 'https://apiconnect.angelone.in';
const IST_MS = 5.5 * 3600 * 1000;
const NIFTY = { sym: 'NIFTY', token: '99926000', name: 'Nifty 50' };

const ENV_KEYS = ['ANGEL_API_KEY', 'ANGEL_CLIENT_ID', 'ANGEL_PIN', 'ANGEL_TOTP_SECRET'];
const missingEnv = () => ENV_KEYS.filter(k => !process.env[k]);

let fetchImpl = (...a) => fetch(...a);
const _setFetch = f => { fetchImpl = f; }; // for tests

function headers(jwt) {
  const h = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-UserType': 'USER',
    'X-SourceID': 'WEB',
    'X-ClientLocalIP': '127.0.0.1',
    'X-ClientPublicIP': '127.0.0.1',
    'X-MACAddress': '00:00:00:00:00:00',
    'X-PrivateKey': process.env.ANGEL_API_KEY || ''
  };
  if (jwt) h.Authorization = 'Bearer ' + jwt;
  return h;
}

const isRateLimit = (status, text) => /exceed\w*\s+access\s+rate|too many requests|rate limit/i.test(text || '') || status === 429;

async function post(path, body, jwt) {
  for (let attempt = 0; ; attempt++) {
    try { return await postOnce(path, body, jwt); }
    catch (e) {
      if (!e.rateLimited || attempt >= 3) {
        if (e.rateLimited) throw new Error('Angel One asked us to slow down. Zone Scope will retry automatically; try again in a minute.');
        throw e;
      }
      await limit.sleep(1500 * Math.pow(2, attempt) + Math.floor(Math.random() * 400));
    }
  }
}

async function postOnce(path, body, jwt) {
  await limit.wait(limit.kindOf(path));
  const isGet = /getAllHolding|getHolding|getPosition/.test(path);
  const r = await fetchImpl(BASE + path, isGet ? { method: 'GET', headers: headers(jwt) } : { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  let j;
  if (isRateLimit(r.status, text)) { const err = new Error('rate limited'); err.rateLimited = true; throw err; }
  try { j = JSON.parse(text); } catch (e) {
    const err = new Error('Angel One returned an unexpected reply (HTTP ' + r.status + '): ' + text.slice(0, 120));
    err.http = r.status;
    throw err;
  }
  if (j && j.status === false && isRateLimit(0, j.message)) { const err = new Error('rate limited'); err.rateLimited = true; throw err; }
  return j;
}

// ---- session (one login reused while this server instance is warm) ----
let sess = null;      // { jwt, at }
let loginP = null;
const SESSION_MS = 6 * 3600 * 1000;

async function login() {
  const miss = missingEnv();
  if (miss.length) throw new Error('Missing Vercel environment variables: ' + miss.join(', '));
  const j = await post('/rest/auth/angelbroking/user/v1/loginByPassword', {
    clientcode: process.env.ANGEL_CLIENT_ID,
    password: process.env.ANGEL_PIN,
    totp: totp(process.env.ANGEL_TOTP_SECRET)
  });
  if (!j.status || !j.data || !j.data.jwtToken) {
    throw new Error('Angel One login failed: ' + (j.message || 'unknown') + (j.errorcode ? ' (' + j.errorcode + ')' : ''));
  }
  sess = { jwt: j.data.jwtToken, at: Date.now() };
  return sess.jwt;
}

// One Angel One session is shared by every server instance through the store (if set up),
// so Vercel starting extra instances never causes a burst of logins.
const SKEY = 'zs:angel:session';
async function jwt(force) {
  if (!force && sess && Date.now() - sess.at < SESSION_MS) return sess.jwt;
  if (!force && store.enabled()) {
    try { const s = await store.get(SKEY); if (s && s.jwt && Date.now() - s.at < SESSION_MS) { sess = s; return s.jwt; } } catch (e) {}
  }
  // Only one server copy logs in; the others wait for its session.
  if (!loginP && store.enabled()) {
    let mine = true;
    try { mine = await store.lock('zs:angel:loginlock', 15000); } catch (e) {}
    if (!mine) {
      for (let i = 0; i < 24; i++) {
        await limit.sleep(600);
        try { const s = await store.get(SKEY); if (s && s.jwt && Date.now() - s.at < SESSION_MS && (!force || s.at > Date.now() - 20000)) { sess = s; return s.jwt; } } catch (e) {}
      }
    }
  }
  if (!loginP) loginP = login().then(async t => {
    if (store.enabled()) { try { await store.set(SKEY, sess, Math.floor(SESSION_MS / 1000)); } catch (e) {} }
    return t;
  }).finally(() => { loginP = null; });
  return loginP;
}

const isTokenError = j => j && !j.status && (/AG800[123]/.test(j.errorcode || '') || /invalid token|token expired/i.test(j.message || ''));

// Authenticated call with one automatic re-login if the session has expired.
async function call(path, body) {
  let j = await post(path, body, await jwt(false));
  if (isTokenError(j)) j = await post(path, body, await jwt(true));
  if (!j.status) throw new Error((j.message || 'Angel One error') + (j.errorcode ? ' (' + j.errorcode + ')' : ''));
  return j.data;
}

// ---- small in-memory cache ----
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.val;
  const val = await fn();
  cache.set(key, { at: Date.now(), val });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return val;
}

// ---- symbols ----
const cleanSym = s => String(s || '').toUpperCase().replace(/[^A-Z0-9&-]/g, '').slice(0, 20);

async function resolveToken(sym) {
  sym = cleanSym(sym);
  if (sym === 'NIFTY' || sym === 'NIFTY50') return NIFTY.token;
  return cached('tok|' + sym, 24 * 3600 * 1000, async () => {
    if (store.enabled()) {
      try {
        const t = await store.get('zs:tok:' + sym);
        if (t) return String(t);
        const u = await store.get('zs:universe');
        const hit = u && Array.isArray(u.list) && u.list.find(x => x.sym === sym);
        if (hit && hit.token) { await store.set('zs:tok:' + sym, hit.token, 30 * 86400); return String(hit.token); }
      } catch (e) {}
    }
    const tok = await searchToken(sym);
    if (store.enabled()) { try { await store.set('zs:tok:' + sym, tok, 30 * 86400); } catch (e) {} }
    return tok;
  });
}

async function searchToken(sym) {
  {
    const list = (await call('/rest/secure/angelbroking/order/v1/searchScrip', { exchange: 'NSE', searchscrip: sym })) || [];
    const pick = ['-EQ', '-BE', '-BZ', '-SM', '-ST'].map(suf => list.find(x => x.tradingsymbol === sym + suf)).find(Boolean)
      || list.find(x => (x.tradingsymbol || '').startsWith(sym + '-'));
    if (!pick) throw new Error('Symbol not found on NSE: ' + sym);
    return String(pick.symboltoken);
  }
}

// ---- time helpers (Angel works in IST) ----
const pad = n => String(n).padStart(2, '0');
function istString(ms) { // "YYYY-MM-DD HH:mm" in IST
  const d = new Date(ms + IST_MS);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
}

// ---- candles ----
const TF = {
  '1m': { iv: 'ONE_MINUTE', days: 5, ttl: 15e3 },
  '3m': { iv: 'THREE_MINUTE', days: 10, ttl: 15e3 },
  '5m': { iv: 'FIVE_MINUTE', days: 20, ttl: 20e3 },
  '15m': { iv: 'FIFTEEN_MINUTE', days: 45, ttl: 30e3 },
  '30m': { iv: 'THIRTY_MINUTE', days: 90, ttl: 30e3 },
  '1h': { iv: 'ONE_HOUR', days: 180, ttl: 60e3 },
  '75m': { iv: 'FIFTEEN_MINUTE', days: 90, ttl: 60e3, agg: 75 },
  '1D': { iv: 'ONE_DAY', days: 450, ttl: 120e3 }
};

// Intraday times are returned as Unix seconds shifted by +5:30, so a chart that
// displays UTC shows Indian market time. Daily bars use "YYYY-MM-DD".
function toRows(data, daily) {
  return (data || []).map(c => {
    const ts = String(c[0]);
    return {
      t: daily ? ts.slice(0, 10) : Math.floor(Date.parse(ts) / 1000) + 19800,
      o: +c[1], h: +c[2], l: +c[3], c: +c[4], v: +c[5] || 0
    };
  }).filter(r => isFinite(r.o) && isFinite(r.c));
}

// Build 75-minute bars from 15-minute bars: 5 per session, starting 09:15 IST.
function agg75(rows) {
  const out = [];
  let cur = null, key = null;
  for (const r of rows) {
    const day = Math.floor(r.t / 86400);
    const mins = Math.floor((r.t % 86400) / 60) - (9 * 60 + 15);
    const k = day + ':' + Math.max(0, Math.floor(mins / 75));
    if (k !== key) {
      if (cur) out.push(cur);
      key = k;
      cur = { t: r.t, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v };
    } else {
      cur.h = Math.max(cur.h, r.h); cur.l = Math.min(cur.l, r.l); cur.c = r.c; cur.v += r.v;
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function candles(sym, tf, token) {
  const cfg = TF[tf];
  if (!cfg) throw new Error('Unknown timeframe: ' + tf);
  const tok = token && /^\d{1,10}$/.test(token) ? token : await resolveToken(sym);
  const rows = await cached('c|' + tok + '|' + tf, cfg.ttl, async () => {
    const skey = 'zs:c:' + tok + ':' + tf;
    if (store.enabled()) { try { const c = await store.get(skey); if (c && Array.isArray(c.rows)) return c.rows; } catch (e) {} }
    const fresh = await fetchCandles(tok, tf, cfg);
    if (store.enabled()) { try { await store.set(skey, { rows: fresh }, sharedTtl(tf)); } catch (e) {} }
    return fresh;
  });
  return { token: tok, rows };
}

// How long candles are shared between server copies (seconds).
function sharedTtl(tf) {
  const d = new Date(Date.now() + IST_MS), m = d.getUTCHours() * 60 + d.getUTCMinutes(), wk = d.getUTCDay() >= 1 && d.getUTCDay() <= 5;
  const live = wk && m >= 9 * 60 && m <= 15 * 60 + 45;
  if (tf === '1D') return live ? 600 : 6 * 3600;
  return live ? Math.max(30, Math.round(TF[tf].ttl / 1000)) : 3 * 3600;
}

async function fetchCandles(tok, tf, cfg) {
  {
    const now = Date.now();
    const data = await call('/rest/secure/angelbroking/historical/v1/getCandleData', {
      exchange: 'NSE', symboltoken: tok, interval: cfg.iv,
      fromdate: istString(now - cfg.days * 86400000).slice(0, 11) + '09:15',
      todate: istString(now)
    });
    const r = toRows(data, tf === '1D');
    return cfg.agg ? agg75(r) : r;
  }
}

// ---- quotes ----
const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
function feedDate(s) { // "05-Dec-2026 15:29:59" -> "2026-12-05"
  const m = String(s || '').match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  return m && MON[m[2]] ? m[3] + '-' + pad(MON[m[2]]) + '-' + pad(+m[1]) : null;
}

async function quotes(pairs) { // pairs: [{sym, token?}]
  const toks = {};
  for (const p of pairs) {
    toks[p.sym] = p.token && /^\d{1,10}$/.test(p.token) ? p.token : await resolveToken(p.sym);
  }
  const list = [...new Set(Object.values(toks))];
  const out = {};
  for (let i = 0; i < list.length; i += 50) {
    const part = list.slice(i, i + 50);
    const data = await cached('q|' + part.join(','), 5e3, () =>
      call('/rest/secure/angelbroking/market/v1/quote/', { mode: 'FULL', exchangeTokens: { NSE: part } }));
    for (const q of (data && data.fetched) || []) {
      for (const [sym, t] of Object.entries(toks)) {
        if (String(q.symbolToken) === String(t)) {
          out[sym] = {
            token: String(t), ltp: +q.ltp, open: +q.open, high: +q.high, low: +q.low, prevClose: +q.close,
            volume: +q.tradeVolume || 0, chgPct: +q.percentChange || 0, date: feedDate(q.exchFeedTime), time: q.exchFeedTime || null
          };
        }
      }
    }
  }
  return { quotes: out, tokens: toks };
}

// Read-only portfolio: holdings held at Angel One (empty if you hold elsewhere).
async function holdings() {
  const d = await call('/rest/secure/angelbroking/portfolio/v1/getAllHolding', {});
  const list = (d && (d.holdings || d)) || [];
  return (Array.isArray(list) ? list : []).map(x => ({
    sym: cleanSym(String(x.tradingsymbol || '').replace(/-(EQ|BE|BZ|SM|ST)$/, '')),
    token: String(x.symboltoken || ''),
    qty: +x.quantity || 0,
    avg: +x.averageprice || 0,
    ltp: +x.ltp || 0
  })).filter(x => x.sym && x.qty > 0);
}

module.exports = { holdings, missingEnv, jwt, candles, quotes, resolveToken, cleanSym, agg75, toRows, feedDate, TF, NIFTY, _setFetch, _reset: () => { sess = null; cache.clear(); } };
