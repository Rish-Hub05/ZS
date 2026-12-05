// Serves the Zone Scope page only to a logged-in browser.
// The page lives in /app (not /public), so it is never reachable without this check.
const fs = require('fs');
const path = require('path');
const { isAuthed, SECURITY_HEADERS } = require('../lib/auth');

let html = null;

module.exports = (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!isAuthed(req)) {
    res.statusCode = 302;
    res.setHeader('Location', '/login');
    return res.end();
  }
  if (!html) html = fs.readFileSync(path.join(process.cwd(), 'app', 'index.html'), 'utf8');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'"
  ].join('; '));
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(html);
};
