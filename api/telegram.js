// POST /api/telegram : sends a test message to your Telegram. Login required, same-site only.
const { requireAuth, sameOrigin, send, SECURITY_HEADERS } = require('../lib/auth');
const tg = require('../lib/telegram');

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  if (!sameOrigin(req)) return send(res, 403, { error: 'Blocked' });
  try {
    await tg.send('Zone Scope: Telegram alerts are working.');
    return send(res, 200, { ok: true });
  } catch (e) {
    return send(res, 200, { ok: false, error: String(e.message || e) });
  }
};
