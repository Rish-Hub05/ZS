// Loads the analysis engine (order blocks, levels, score, plans) from the page itself,
// so the server's Ideas and the Desk always use exactly the same rules.
const fs = require('fs');
const path = require('path');

const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const f2 = x => x == null || !isFinite(x) ? '—' : '₹' + Number(x).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = x => x == null || !isFinite(x) ? '—' : (x >= 0 ? '+' : '') + x.toFixed(2) + '%';

const S = { cap: 100000, rp: 1, lev: 5, dl: 2 };
let E = null;

function load(htmlPath) {
  if (E) return E;
  const file = htmlPath || path.join(process.cwd(), 'app', 'index.html');
  const html = fs.readFileSync(file, 'utf8');
  const m = html.match(/\/\*ENGINE-START\*\/([\s\S]*?)\/\*ENGINE-END\*\//);
  if (!m) throw new Error('Engine block not found in app/index.html');
  // eslint-disable-next-line no-new-func
  E = new Function('S', 'pad', 'ymd', 'f2', 'pct', m[1] + '\nreturn { ema, ret, weekly, wdir, analyze, makePlans, flags };')(S, pad, ymd, f2, pct);
  return E;
}

module.exports = { load, S, pad, ymd, f2, pct, _reset: () => { E = null; } };
