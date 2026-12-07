// Small key-value store on Upstash Redis (free tier) via its REST API.
// Works with either variable pair:
//   UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN   (Upstash directly)
//   KV_REST_API_URL + KV_REST_API_TOKEN                 (Vercel Marketplace integration)
// If neither is set, enabled() is false and callers fall back gracefully.
const URL_ = () => process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOK = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const enabled = () => !!(URL_() && TOK());

let fetchImpl = (...a) => fetch(...a);
const _setFetch = f => { fetchImpl = f; };

async function cmd(...args) {
  if (!enabled()) throw new Error('Storage is not set up (add Upstash Redis in Vercel)');
  const r = await fetchImpl(URL_(), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOK(), 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  const j = await r.json();
  if (j.error) throw new Error('Storage error: ' + j.error);
  return j.result;
}

async function get(key) {
  const v = await cmd('GET', key);
  if (v == null) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}
const set = (key, val, exSec) => cmd('SET', key, JSON.stringify(val), ...(exSec ? ['EX', String(exSec)] : []));
const del = key => cmd('DEL', key);
async function incr(key, exSec) {
  const n = await cmd('INCR', key);
  if (n === 1 && exSec) await cmd('EXPIRE', key, String(exSec));
  return n;
}

// Takes a short lock: true if this caller got it (nobody else can for ms milliseconds).
async function lock(key, ms) { return (await cmd('SET', key, '1', 'NX', 'PX', String(ms))) === 'OK'; }
async function pttl(key) { const n = await cmd('PTTL', key); return n > 0 ? n : 0; }

module.exports = { enabled, get, set, del, incr, lock, pttl, _setFetch };
