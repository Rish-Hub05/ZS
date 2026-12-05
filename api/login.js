const { checkPassword, makeCookie, isAuthed, readBody, sameOrigin, clientIp, SECURITY_HEADERS } = require('../lib/auth');
const store = require('../lib/store');
const MAX_FAILS = 5, LOCK_SEC = 15 * 60;

const page = msg => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Zone Scope</title>
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1240e0;font:16px/1.5 system-ui,sans-serif;padding:16px}
form{background:light-dark(#fff,#0a0d18);color:light-dark(#0b0f1c,#e7ebf7);border-radius:14px;padding:28px 24px;width:min(380px,100%);display:grid;gap:12px;box-shadow:0 20px 60px rgba(0,0,20,.35)}
h1{margin:0;font-size:32px;letter-spacing:-.02em}
p{margin:0;opacity:.7;font-size:15px}
input{min-height:48px;border:1px solid light-dark(#dde3f2,#222a45);border-radius:8px;padding:0 12px;font-size:18px;background:transparent;color:inherit}
input:focus-visible,button:focus-visible{outline:3px solid rgba(18,64,224,.5);outline-offset:2px}
button{min-height:48px;border:0;border-radius:8px;background:#1240e0;color:#fff;font-size:16px;font-weight:600;cursor:pointer}
.err{color:light-dark(#d1253a,#ff6474);font-size:14px;min-height:1.3em}
</style></head><body>
<form method="POST" action="/login">
<h1>Zone Scope</h1><p>Private desk. Enter your password.</p>
<input type="password" name="password" aria-label="Password" placeholder="Password" autocomplete="current-password" required autofocus>
<button type="submit">Log in</button>
<div class="err" role="alert">${msg || ''}</div>
</form></body></html>`;

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === 'POST') {
    if (!sameOrigin(req)) { res.statusCode = 403; res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(page('Blocked: the login form must be sent from this site.')); }
    const key = 'zs:fail:' + clientIp(req);
    if (store.enabled()) {
      try { const n = await store.get(key); if (n >= MAX_FAILS) { res.statusCode = 429; res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(page('Too many wrong attempts. Try again in 15 minutes.')); } } catch (e) {}
    }
    const body = await readBody(req);
    if (checkPassword(body.password || '')) {
      if (store.enabled()) { try { await store.del(key); } catch (e) {} }
      res.setHeader('Set-Cookie', makeCookie());
      res.statusCode = 303;
      res.setHeader('Location', '/');
      return res.end();
    }
    // Slow down guessing: every wrong attempt waits 1.5 s, and 5 wrong attempts lock this IP for 15 minutes.
    if (store.enabled()) { try { await store.incr(key, LOCK_SEC); } catch (e) {} }
    await new Promise(r => setTimeout(r, 1500));
    res.statusCode = 401;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(page('Wrong password.'));
  }
  if (isAuthed(req)) {
    res.statusCode = 302;
    res.setHeader('Location', '/');
    return res.end();
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(page(''));
};
