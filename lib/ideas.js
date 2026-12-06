// Ideas: ranked swing (long) and intraday (long + short) suggestions from the order-block engine.
// Swing scan runs after the close in small batches; intraday ideas are built in the morning from
// the evening's shortlist. Every A/B idea is tracked so the real hit rate can be shown.
const store = require('./store');
const tg = require('./telegram');
const A = require('./angel');
const U = require('./universe');
const eng = require('./engine');

const IST = 5.5 * 3600 * 1000;
const K = { state: 'zs:ideas:state', swing: 'zs:ideas:swing', intra: 'zs:ideas:intraday', cands: 'zs:ideas:cands', track: 'zs:ideas:track' };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const grade = s => s >= 70 ? 'A' : s >= 55 ? 'B' : s >= 40 ? 'C' : null;
const roundStep = p => p >= 2000 ? 100 : p >= 500 ? 50 : p >= 100 ? 10 : p >= 20 ? 5 : 1;
const barDate = t => new Date(t * 1000).toISOString().slice(0, 10); // intraday bar times are IST-shifted
function istNow(ms = Date.now()) {
  const d = new Date(ms + IST);
  return { date: d.toISOString().slice(0, 10), dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

// ---------- swing: one stock ----------
function scoreSwing(E, sym, rows, ctx) {
  const n = rows.length;
  if (n < 120) return { skip: 'short history' };
  const C = rows.map(r => r.c), last = C[n - 1];
  const turn = rows.slice(-20).reduce((t, r) => t + r.c * r.v, 0) / 20;
  const wk = E.wdir(E.weekly(rows)), rs = ctx.br != null ? E.ret(rows, 20) - ctx.br : null;
  const a = E.analyze(rows, { wk, rs });
  const e50 = E.ema(C, 50)[n - 1], e200 = E.ema(C, 200)[n - 1];
  const summary = { sym, token: ctx.token, lot: ctx.lot, fno: ctx.fno, last, score: a.score, wk, rs, turn, atrPct: a.atr / last * 100, above50: last > e50, prevH: rows[n - 1].h, prevL: rows[n - 1].l, prevC: last };
  if (turn < 1e8 || last < 30) return { summary, skip: 'illiquid' };
  if (a.score < 20) return { summary };

  const plans = E.makePlans(a, 100000, 1, 'L', 'CNC').filter(p => !p.none && p.rr >= 2);
  const near = plans.filter(p => p.key !== 'brk' ? (last - p.entry) / last <= 0.03 && p.entry <= last * 1.002 : (p.entry - last) / last <= 0.02);
  const p = near.sort((x, y) => y.rr - x.rr)[0];
  if (!p) return { summary };

  const why = []; let sc = 0;
  sc += clamp((a.score - 20) / 80 * 25, 0, 25);
  why.push('Daily score +' + a.score + (wk > 0 ? ', weekly up' : wk < 0 ? ', weekly down' : ', weekly sideways'));
  if (wk < 0) sc -= 10;
  const z = a.bullA[0];
  const atOB = p.key !== 'brk' && z && Math.abs(p.entry - Math.min(z.top, last)) <= 0.25 * a.atr;
  if (atOB) {
    const fresh = z.tests === 0 ? 1 : z.tests === 1 ? 0.7 : 0.3;
    const disp = (rows[z.bos].c - z.top) / a.atr;
    const pre = rows.slice(Math.max(0, z.bos - 20), z.bos);
    const vb = pre.length ? rows[z.bos].v / (pre.reduce((t, r) => t + r.v, 0) / pre.length || 1) : 1;
    const size = (z.top - z.bot) / a.atr;
    const cw = [];
    if (a.fvgs.some(f => f.end == null && f.type === 'bull' && f.bot <= z.top && f.top >= z.bot)) cw.push('gap (FVG)');
    if (a.sup.some(s => s.p >= z.bot - 0.3 * a.atr && s.p <= z.top + 0.3 * a.atr)) cw.push('support level');
    const st = roundStep(last), rn = Math.round(z.top / st) * st;
    if (rn >= z.bot - 0.2 * a.atr && rn <= z.top + 0.2 * a.atr) cw.push('round number ₹' + rn);
    if (e200 >= z.bot - 0.5 * a.atr && e200 <= z.top + 0.5 * a.atr) cw.push('200-day EMA');
    sc += fresh * 8 + clamp(disp / 3, 0, 1) * 8 + clamp((vb - 1) / 1.5, 0, 1) * 6 + (size <= 1.5 ? 5 : size <= 2.5 ? 2 : 0) + Math.min(cw.length, 3) * 2.7;
    why.push((z.tests === 0 ? 'Fresh' : z.tests === 1 ? 'Once-tested' : 'Well-tested') + ' bull OB ' + eng.f2(z.bot) + '–' + eng.f2(z.top).slice(1) + (disp >= 2 ? ', strong move away' : '') + (vb >= 1.5 ? ', volume spike' : ''));
    if (cw.length) why.push('Confluence: ' + cw.join(', '));
  } else if (p.key === 'brk') {
    sc += 12; why.push('Breakout trigger ' + eng.pct((p.entry / last - 1) * 100) + ' above the close');
  } else {
    const sl = a.sup[0];
    sc += 8; why.push((p.key === 'sweep' ? 'Sweep and reclaim of ' : 'Pullback to support ') + eng.f2(sl ? sl.p : p.entry) + (sl ? ' (' + sl.k + ' touches)' : ''));
  }
  sc += clamp((p.rr - 2) / 2 * 15, 0, 15); why.push('Reward:risk ' + p.rr.toFixed(1));
  if (rs != null) {
    sc += clamp(rs, 0, 10);
    if (rs > 2) why.push('Beating Nifty by ' + rs.toFixed(1) + '% (20 days)');
    else if (rs < -2) { sc -= 5; why.push('Lagging Nifty by ' + (-rs).toFixed(1) + '%'); }
  }
  const b = a.bt.bull;
  if (b.w + b.l >= 4) { sc += clamp((b.w / (b.w + b.l) - 0.3) / 0.4, 0, 1) * 10; why.push('Past bull-OB trades here: ' + b.w + ' wins, ' + b.l + ' losses'); }
  const g = a.gaps[a.gaps.length - 1];
  if (g && g.i >= n - 5) { sc -= 10; why.push('Caution: news gap ' + eng.pct(g.pct) + ' in the last 5 days'); }
  if (a.bearA[0] && (a.bearA[0].bot - last) / a.atr < 1.5) { sc -= 8; why.push('Caution: bear OB just above'); }
  sc = Math.round(clamp(sc, 0, 100));
  const idea = { type: 'swing', sym, token: ctx.token, lot: ctx.lot, fno: ctx.fno, side: 'L', setup: p.name, trig: p.trig,
    entry: +p.entry.toFixed(2), stop: +p.stop.toFixed(2), t1: +p.t1.toFixed(2), t2: +p.t2.toFixed(2), rr: +p.rr.toFixed(2), score: sc, grade: grade(sc), last, why };
  return { summary, idea };
}

function regimeOf(E, nrows, sums) {
  let trend = 'Mixed';
  if (nrows && nrows.length > 60) {
    const C = nrows.map(r => r.c), n = C.length, e20 = E.ema(C, 20)[n - 1], e50 = E.ema(C, 50)[n - 1];
    if (C[n - 1] > e50 && e20 > e50) trend = 'Up'; else if (C[n - 1] < e50 && e20 < e50) trend = 'Down';
  }
  const breadth = sums.length ? Math.round(sums.filter(s => s.above50).length / sums.length * 100) : null;
  const mode = trend === 'Up' && (breadth == null || breadth >= 50) ? 'Risk-on' : (trend === 'Down' || (breadth != null && breadth < 40)) ? 'Risk-off' : 'Mixed';
  return { nifty: trend, breadth, mode, niftyLast: nrows && nrows.length ? nrows[nrows.length - 1].c : null, niftyRet20: nrows && nrows.length > 21 ? +E.ret(nrows, 20).toFixed(2) : null };
}

// ---------- tracking ----------
const newTrack = (i, date) => ({ id: i.type[0] + '-' + date + '-' + i.sym + '-' + i.side, date, ts: Date.now(), type: i.type, sym: i.sym, token: i.token, side: i.side, setup: i.setup, grade: i.grade, entry: i.entry, stop: i.stop, t1: i.t1, last: i.last, status: 'open', result: null, R: null });

function walk(t, bars, maxWait, maxHold) {
  const up = t.side === 'L', rk = Math.abs(t.entry - t.stop), needUp = t.entry > t.last;
  let trig = t.status === 'triggered', waited = 0, held = 0;
  for (const b of bars) {
    if (!trig) {
      waited++;
      if (needUp ? b.h >= t.entry : b.l <= t.entry) { trig = true; t.status = 'triggered'; }
      else { if (maxWait && waited >= maxWait) { t.result = 'expired'; return true; } continue; }
    }
    held++;
    if (up ? b.l <= t.stop : b.h >= t.stop) { t.result = 'loss'; t.R = -1; return true; }
    if (up ? b.h >= t.t1 : b.l <= t.t1) { t.result = 'win'; t.R = +(Math.abs(t.t1 - t.entry) / rk).toFixed(2); return true; }
    if (maxHold && held >= maxHold) { t.result = 'closed'; t.R = +(((b.c - t.entry) * (up ? 1 : -1)) / rk).toFixed(2); return true; }
  }
  return trig;
}

function evalSwingTrack(track, sym, rows) {
  let ch = false;
  for (const t of track) {
    if (t.type !== 'swing' || t.sym !== sym || t.result) continue;
    const after = rows.filter(r => r.t > t.date);
    if (!after.length) continue;
    const before = t.status;
    t.status = 'open';
    walk(t, after, 10, 20);
    if (t.result) t.closedAt = after[after.length - 1].t;
    if (t.result || t.status !== before) ch = true;
  }
  return ch;
}

async function evalIntraday(track, date) {
  let ch = false;
  for (const t of track) {
    if (t.type !== 'intraday' || t.result || t.date !== date) continue;
    try {
      const { rows } = await A.candles(t.sym, '15m', t.token);
      const bars = rows.filter(r => barDate(r.t) === date && (r.t - 19800) * 1000 >= t.ts - 15 * 60000);
      t.status = 'open';
      const trig = walk(t, bars, 0, 0);
      if (!t.result) {
        if (trig && bars.length) { const c = bars[bars.length - 1].c; t.result = 'closed'; t.R = +(((c - t.entry) * (t.side === 'L' ? 1 : -1)) / Math.abs(t.entry - t.stop)).toFixed(2); }
        else t.result = 'expired';
      }
      t.closedAt = date; ch = true;
    } catch (e) { /* try again tomorrow */ }
  }
  return ch;
}

function stats(track) {
  const g = {};
  for (const t of track) {
    if (!t.result || t.result === 'expired') continue;
    const k = t.type + '|' + t.grade;
    const o = g[k] || (g[k] = { type: t.type, grade: t.grade, n: 0, w: 0, l: 0, sumR: 0 });
    o.n++; if (t.result === 'win') o.w++; if (t.result === 'loss') o.l++; o.sumR += t.R || 0;
  }
  return Object.values(g).map(o => ({ type: o.type, grade: o.grade, n: o.n, wins: o.w, losses: o.l, winRate: Math.round(o.w / o.n * 100), avgR: +(o.sumR / o.n).toFixed(2) }))
    .sort((a, b) => a.type.localeCompare(b.type) || a.grade.localeCompare(b.grade));
}

// ---------- swing scan (batched) ----------
async function stepSwing(opts = {}) {
  if (!store.enabled()) return { ok: false, error: 'Add Upstash storage first (see Help).' };
  const E = eng.load(), now = istNow(), t0 = Date.now(), budget = opts.budget || 40000;
  let st = (await store.get(K.state)) || {};
  if (st.date !== now.date || opts.restart) {
    if (!opts.force && !(now.dow >= 1 && now.dow <= 5 && now.min >= 15 * 60 + 40)) return { ok: true, skipped: 'The swing scan runs after 15:40 IST on weekdays.' };
    const data = await store.get('zs:data');
    const extra = (data && Array.isArray(data.wl) ? data.wl : []).filter(s => s && s !== 'NIFTY');
    const uni = await U.getUniverse(extra);
    let nrows = null;
    try { nrows = (await A.candles('NIFTY', '1D')).rows.slice(-260); } catch (e) {}
    st = { date: now.date, idx: 0, list: uni.map(u => ({ sym: u.sym, token: u.token, lot: u.lot, fno: u.fno })), sums: [], ideas: [], errs: 0, done: false, nifty: nrows, intraEval: false };
  }
  if (st.done) return { ok: true, done: true, progress: 1, count: st.list.length };
  const track = (await store.get(K.track)) || [];
  let tch = false;
  if (!st.intraEval) { tch = await evalIntraday(track, now.date) || tch; st.intraEval = true; }
  const br = st.nifty && st.nifty.length > 21 ? E.ret(st.nifty, 20) : null;
  while (st.idx < st.list.length && Date.now() - t0 < budget) {
    const u = st.list[st.idx++];
    try {
      const { rows } = await A.candles(u.sym, '1D', u.token);
      const r = scoreSwing(E, u.sym, rows, { br, lot: u.lot, fno: u.fno, token: u.token });
      if (r.summary) st.sums.push(r.summary);
      if (r.idea && r.idea.grade) st.ideas.push(r.idea);
      if (evalSwingTrack(track, u.sym, rows)) tch = true;
    } catch (e) {
      st.errs++;
      if (/login failed|Missing Vercel/i.test(e.message)) { await store.set(K.state, st, 2 * 86400); throw e; }
    }
  }
  let fin = null;
  if (st.idx >= st.list.length) { fin = await finalizeSwing(E, st, track); st.done = true; tch = true; st.sums = []; st.nifty = null; }
  await store.set(K.state, st, 2 * 86400);
  if (tch) await store.set(K.track, track.slice(-400));
  return { ok: true, done: st.done, progress: +(st.idx / st.list.length).toFixed(3), scanned: st.idx, count: st.list.length, ideas: fin ? fin.ideas.length : undefined };
}

async function finalizeSwing(E, st, track) {
  const regime = regimeOf(E, st.nifty, st.sums);
  let ideas = st.ideas.slice().sort((a, b) => b.score - a.score);
  if (regime.mode === 'Risk-off') ideas = ideas.filter(i => i.grade === 'A').map(i => ({ ...i, why: [...i.why, 'Market is risk-off: consider half size'] }));
  ideas = ideas.slice(0, 20);
  const out = { at: Date.now(), date: st.date, regime, ideas, scanned: st.sums.length, errors: st.errs };
  await store.set(K.swing, out);
  const liq = st.sums.filter(s => s.fno && s.atrPct >= 1.2 && s.turn >= 2e8);
  const longs = liq.filter(s => s.score >= 20).sort((a, b) => b.score - a.score).slice(0, 20).map(s => ({ ...s, dir: 1 }));
  const shorts = liq.filter(s => s.score <= -20).sort((a, b) => a.score - b.score).slice(0, 15).map(s => ({ ...s, dir: -1 }));
  await store.set(K.cands, { date: st.date, regime, list: longs.concat(shorts) });
  for (const i of ideas) if ((i.grade === 'A' || i.grade === 'B') && !track.some(t => t.type === 'swing' && t.sym === i.sym && !t.result)) track.push(newTrack(i, st.date));
  if (tg.enabled() && ideas.length) {
    try { await tg.send('Zone Scope · swing ideas (' + regime.mode + ', Nifty ' + regime.nifty.toLowerCase() + ')\n' + ideas.slice(0, 5).map(i => `${i.grade} ${i.sym}: ${i.setup} · entry ₹${i.entry}, stop ₹${i.stop}, T1 ₹${i.t1} (R:R ${i.rr})`).join('\n')); } catch (e) {}
  }
  return out;
}

// ---------- intraday ----------
function intradayIdea(E, s, rows, q, regime, nowMs = Date.now()) {
  if (!rows || rows.length < 60) return null;
  const lastBar = rows[rows.length - 1], day = barDate(lastBar.t);
  if (day !== istNow(nowMs).date) return null;
  const today = rows.filter(r => barDate(r.t) === day);
  if (today.length < 2) return null;
  const prior = rows.filter(r => barDate(r.t) < day);
  const a = E.analyze(rows), atr = a.atr;
  const last = q && q.ltp > 0 ? q.ltp : lastBar.c;
  let pv = 0, vv = 0;
  for (const r of today) { pv += (r.h + r.l + r.c) / 3 * r.v; vv += r.v; }
  const vwap = vv ? pv / vv : last;
  const orbH = Math.max(today[0].h, today[1].h), orbL = Math.min(today[0].l, today[1].l);
  const gap = (today[0].o / s.prevC - 1) * 100;
  if (Math.abs(gap) > 2.5) return null;
  const P = (s.prevH + s.prevL + s.prevC) / 3, BC = (s.prevH + s.prevL) / 2, TC = 2 * P - BC, cprT = Math.max(TC, BC), cprB = Math.min(TC, BC);
  const byDay = {};
  for (const r of prior) (byDay[barDate(r.t)] = byDay[barDate(r.t)] || []).push(r);
  const firsts = Object.values(byDay).slice(-10).map(b => (b[0] ? b[0].v : 0) + (b[1] ? b[1].v : 0)).filter(Boolean);
  const avgFirst = firsts.length ? firsts.reduce((t, x) => t + x, 0) / firsts.length : 0;
  const volx = avgFirst ? (today[0].v + today[1].v) / avgFirst : 1;
  const L = s.dir > 0;
  let setup = null, entry, stop;
  if (L) {
    if (last <= vwap) return null;
    if (last > orbH && last - orbH <= 1.2 * atr) { setup = 'Opening range breakout'; entry = orbH + 0.05 * atr; stop = Math.max(orbL, vwap - 0.5 * atr); }
    else if (a.bullA[0] && last - a.bullA[0].top <= 0.6 * atr && a.bullA[0].bot > vwap - 1.5 * atr) { setup = 'Pullback to 15m bull OB'; entry = Math.min(a.bullA[0].top, last); stop = a.bullA[0].bot - 0.3 * atr; }
    else if (last - vwap <= 0.5 * atr) { setup = 'VWAP pullback'; entry = vwap + 0.05 * atr; stop = vwap - 0.8 * atr; }
    else return null;
    if (entry - stop < atr) stop = entry - atr;
    if (entry - stop > 3 * atr) return null;
  } else {
    if (last >= vwap) return null;
    if (last < orbL && orbL - last <= 1.2 * atr) { setup = 'Opening range breakdown'; entry = orbL - 0.05 * atr; stop = Math.min(orbH, vwap + 0.5 * atr); }
    else if (a.bearA[0] && a.bearA[0].bot - last <= 0.6 * atr && a.bearA[0].top < vwap + 1.5 * atr) { setup = 'Rally to 15m bear OB'; entry = Math.max(a.bearA[0].bot, last); stop = a.bearA[0].top + 0.3 * atr; }
    else if (vwap - last <= 0.5 * atr) { setup = 'VWAP rejection'; entry = vwap - 0.05 * atr; stop = vwap + 0.8 * atr; }
    else return null;
    if (stop - entry < atr) stop = entry + atr;
    if (stop - entry > 3 * atr) return null;
  }
  const rk = Math.abs(entry - stop);
  const lv = (L ? [s.prevH, orbH > entry ? orbH : null, ...a.res.map(x => x.p), ...a.bearA.map(z => z.bot), cprT > entry ? cprT : null].filter(p => p && p > entry + 0.3 * rk).sort((x, y) => x - y)
               : [s.prevL, orbL < entry ? orbL : null, ...a.sup.map(x => x.p), ...a.bullA.map(z => z.top), cprB < entry ? cprB : null].filter(p => p && p < entry - 0.3 * rk).sort((x, y) => y - x));
  let t1 = lv.find(p => Math.abs(p - entry) >= 1.5 * rk); if (t1 == null) t1 = entry + (L ? 2 : -2) * rk;
  let t2 = lv.find(p => L ? p > t1 * 1.003 : p < t1 * 0.997); if (t2 == null) t2 = entry + (L ? 3 : -3) * rk;
  const rr = Math.abs(t1 - entry) / rk;
  if (rr < 1.5) return null;
  const why = []; let sc = 0;
  sc += clamp((Math.abs(s.score) - 20) / 80 * 25, 0, 25); why.push('Daily score ' + (s.score > 0 ? '+' : '') + s.score + (L ? ', trend up' : ', trend down'));
  sc += clamp(((L ? a.score : -a.score) + 20) / 100 * 20, 0, 20); why.push('15m score ' + (a.score > 0 ? '+' : '') + a.score);
  sc += 10; why.push((L ? 'Above' : 'Below') + ' VWAP ' + eng.f2(vwap));
  if (/Opening range/.test(setup)) { sc += 15; why.push('Broke the 09:15–09:45 range (' + eng.f2(orbL) + '–' + eng.f2(orbH).slice(1) + ')'); }
  else if (/OB/.test(setup)) { sc += 12; why.push('At a 15m order block'); } else sc += 8;
  if (volx >= 1.5) { sc += 10; why.push('Opening volume ' + volx.toFixed(1) + '× normal'); } else if (volx < 0.7) { sc -= 5; why.push('Light opening volume'); }
  sc += clamp((rr - 1.5) / 2 * 10, 0, 10); why.push('Reward:risk ' + rr.toFixed(1));
  if (L ? last > cprT : last < cprB) { sc += 10; why.push((L ? 'Above' : 'Below') + ' the CPR (' + eng.f2(cprB) + '–' + eng.f2(cprT).slice(1) + ')'); }
  if (Math.abs(gap) > 1) { sc -= 5; why.push('Gap ' + eng.pct(gap) + ' at the open'); }
  if (regime && ((L && regime.mode === 'Risk-off') || (!L && regime.mode === 'Risk-on'))) { sc -= 8; why.push('Against the market mood (' + regime.mode + ')'); }
  sc = Math.round(clamp(sc, 0, 100));
  return { type: 'intraday', sym: s.sym, token: s.token, lot: s.lot, fno: s.fno, side: L ? 'L' : 'S', setup, entry: +entry.toFixed(2), stop: +stop.toFixed(2), t1: +t1.toFixed(2), t2: +t2.toFixed(2), rr: +rr.toFixed(2), score: sc, grade: grade(sc), last, vwap: +vwap.toFixed(2), orbH, orbL, why };
}

async function stepIntraday(opts = {}) {
  if (!store.enabled()) return { ok: false, error: 'Add Upstash storage first (see Help).' };
  const E = eng.load(), now = istNow(), t0 = Date.now();
  if (!opts.force && !(now.dow >= 1 && now.dow <= 5 && now.min >= 9 * 60 + 44 && now.min <= 14 * 60 + 46)) return { ok: true, skipped: 'Intraday ideas are built 09:45–14:45 IST on weekdays.' };
  const c = await store.get(K.cands);
  if (!c || !Array.isArray(c.list) || !c.list.length) return { ok: false, error: 'No shortlist yet. The evening swing scan builds it; run "Build swing ideas" first.' };
  let qs = {};
  try { qs = (await A.quotes(c.list.map(s => ({ sym: s.sym, token: s.token })))).quotes; } catch (e) {}
  const ideas = []; let errs = 0, checked = 0;
  for (const s of c.list) {
    if (Date.now() - t0 > (opts.budget || 45000)) break;
    checked++;
    try { const { rows } = await A.candles(s.sym, '15m', s.token); const i = intradayIdea(E, s, rows, qs[s.sym], c.regime); if (i && i.grade) ideas.push(i); }
    catch (e) { errs++; }
  }
  ideas.sort((a, b) => b.score - a.score);
  const top = ideas.slice(0, 15);
  const prev = await store.get(K.intra);
  const out = { at: Date.now(), date: now.date, regime: c.regime, ideas: top, checked, errors: errs, open: now.min >= 9 * 60 + 15 && now.min <= 15 * 60 + 30 && now.dow >= 1 && now.dow <= 5 };
  await store.set(K.intra, out);
  const track = (await store.get(K.track)) || []; let ch = false;
  for (const i of top) if ((i.grade === 'A' || i.grade === 'B') && !track.some(t => t.type === 'intraday' && t.date === now.date && t.sym === i.sym && t.side === i.side)) { track.push(newTrack(i, now.date)); ch = true; }
  if (ch) await store.set(K.track, track.slice(-400));
  if (tg.enabled() && top.length && (!prev || prev.date !== now.date)) {
    try { await tg.send('Zone Scope · intraday ideas\n' + top.slice(0, 5).map(i => `${i.grade} ${i.side === 'L' ? 'BUY' : 'SELL'} ${i.sym}: ${i.setup} · entry ₹${i.entry}, stop ₹${i.stop}, T1 ₹${i.t1}`).join('\n') + '\nNo new entries after 14:45.'); } catch (e) {}
  }
  return { ok: true, ideas: top.length, checked };
}

async function getAll() {
  if (!store.enabled()) return { storage: false };
  const [swing, intraday, state, track] = await Promise.all([store.get(K.swing), store.get(K.intra), store.get(K.state), store.get(K.track)]);
  const tr = track || [];
  return {
    storage: true, swing, intraday,
    scan: state ? { date: state.date, done: !!state.done, scanned: state.idx, count: state.list ? state.list.length : 0 } : null,
    stats: stats(tr),
    recent: tr.filter(t => t.result).slice(-25).reverse(),
    open: tr.filter(t => !t.result).slice(-25).reverse()
  };
}

module.exports = { stepSwing, stepIntraday, getAll, scoreSwing, intradayIdea, regimeOf, stats, walk, istNow, K };
