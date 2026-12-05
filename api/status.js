// GET /api/status : what is set up and whether the Angel One login works. Never returns keys.
const { requireAuth, send, SECURITY_HEADERS } = require('../lib/auth');
const { missingEnv, jwt } = require('../lib/angel');
const store = require('../lib/store');
const tg = require('../lib/telegram');

module.exports = async (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  if (!requireAuth(req, res)) return;
  const out = {
    angel: { ok: false, missing: missingEnv() },
    storage: store.enabled(),
    telegram: tg.enabled(),
    cronKey: !!(process.env.ZS_CRON_KEY && process.env.ZS_CRON_KEY.length >= 20)
  };
  if (!out.angel.missing.length) {
    try { await jwt(false); out.angel.ok = true; } catch (e) { out.angel.error = String(e.message || e); }
  }
  out.ok = out.angel.ok;
  return send(res, 200, out);
};
