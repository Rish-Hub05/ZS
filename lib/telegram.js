// Sends alert messages to your Telegram chat.
// Vercel environment variables: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
let fetchImpl = (...a) => fetch(...a);
const _setFetch = f => { fetchImpl = f; };
const enabled = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);

async function send(text) {
  if (!enabled()) throw new Error('Telegram is not set up (add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID)');
  const r = await fetchImpl('https://api.telegram.org/bot' + process.env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text: String(text).slice(0, 3500), disable_web_page_preview: true })
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error('Telegram: ' + (j.description || 'send failed'));
  return true;
}

module.exports = { enabled, send, _setFetch };
