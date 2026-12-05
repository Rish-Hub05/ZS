// Generates the 6-digit TOTP code Angel One needs at login, from ANGEL_TOTP_SECRET
// (the text key shown under the QR code on smartapi.angelbroking.com/enable-totp).
const crypto = require('crypto');

function base32Decode(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  s = String(s).replace(/[\s=-]/g, '').toUpperCase();
  let bits = '';
  for (const c of s) {
    const v = A.indexOf(c);
    if (v < 0) throw new Error('ANGEL_TOTP_SECRET has an invalid character');
    bits += v.toString(2).padStart(5, '0');
  }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

function totp(secret, now = Date.now()) {
  const key = base32Decode(secret);
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const h = crypto.createHmac('sha1', key).update(b).digest();
  const o = h[h.length - 1] & 15;
  const n = (((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000;
  return String(n).padStart(6, '0');
}

module.exports = { totp, base32Decode };
