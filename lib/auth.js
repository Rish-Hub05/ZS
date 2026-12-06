// Server-side login for Zone Scope on Vercel.
// The page and every /api route check a signed, HttpOnly session cookie.
// Set these in Vercel > Project > Settings > Environment Variables:
//   ZS_PASSWORD  your login password (use 12+ characters)
//   ZS_SECRET    a long random string used to sign the cookie (40+ characters)
const crypto = require('crypto');

const COOKIE = 'zs_session';
const MAX_AGE = 60 * 60 * 12; // 12 hours, then log in again

function secret() {
  const s = process.env.ZS_SECRET;
  if (!s || s.length < 20) throw new Error('ZS_SECRET is missing or too short');
  return s;
}

function sign(value) {
  return crypto.createHmac('sha256', secret()).update(value).digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function checkPassword(given) {
  const real = process.env.ZS_PASSWORD;
  if (!real) return false;
  // Compare fixed-length hashes so the check takes the same time for any input.
  const h = v => crypto.createHash('sha256').update(String(v)).digest('hex');
  return safeEqual(h(given), h(real));
}

function makeCookie() {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const nonce = crypto.randomBytes(8).toString('hex');
  const val = exp + '.' + nonce;
  return `${COOKIE}=${val}.${sign(val)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE}`;
}

function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

function isAuthed(req) {
  try {
    const raw = req.headers.cookie || '';
    const m = raw.split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
    if (!m) return false;
    const parts = decodeURIComponent(m.slice(COOKIE.length + 1)).split('.');
    if (parts.length !== 3) return false;
    const [exp, nonce, sig] = parts;
    if (!safeEqual(sign(exp + '.' + nonce), sig)) return false;
    return Number(exp) > Math.floor(Date.now() / 1000);
  } catch (e) {
    return false;
  }
}

// Use at the top of any API route: if (!requireAuth(req, res)) return;
function requireAuth(req, res) {
  if (isAuthed(req)) return true;
  res.statusCode = 401;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error: 'not logged in' }));
  return false;
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string') return Promise.resolve(Object.fromEntries(new URLSearchParams(req.body)));
  return new Promise(resolve => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 1e4) req.destroy(); });
    req.on('end', () => resolve(Object.fromEntries(new URLSearchParams(d))));
    req.on('error', () => resolve({}));
  });
}

function readJSON(req, maxBytes = 300000) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string') { try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.reject(new Error('Bad JSON')); } }
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > maxBytes) { reject(new Error('Too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(new Error('Bad JSON')); } });
    req.on('error', reject);
  });
}

// Blocks requests that change data unless they come from this site's own page.
// Modern browsers send Sec-Fetch-Site; it is the most reliable signal. Fall back to Origin.
function sameOrigin(req) {
  const sfs = req.headers['sec-fetch-site'];
  if (sfs) return sfs === 'same-origin';
  const o = req.headers.origin;
  if (!o || o === 'null') return false;
  try {
    const host = new URL(o).host;
    const fwd = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    return host === req.headers.host || (fwd && host === fwd);
  } catch (e) { return false; }
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim().slice(0, 64);
}

function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

const SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'no-store'
};

module.exports = { checkPassword, makeCookie, clearCookie, isAuthed, requireAuth, readBody, readJSON, sameOrigin, clientIp, send, SECURITY_HEADERS };
