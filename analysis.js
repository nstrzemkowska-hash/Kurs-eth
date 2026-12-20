// Analiza kursu ETH: wskaźniki, cykle halvingowe, cykle krótkie (widmo), sezonowość,
// sygnał kupna/sprzedaży i test historyczny strategii. Czysty moduł ES: działa w
// przeglądarce i w Node (skrypt powiadomień w tle).

export const DAY = 864e5;

// Halvingi Bitcoina wyznaczają 4-letni cykl całego rynku kryptowalut.
// 2028 to szacunek (ok. 210 000 bloków po 2024-04-20).
export const HALVINGS = ['2012-11-28', '2016-07-09', '2020-05-11', '2024-04-20', '2028-04-15']
  .map(d => Date.parse(d + 'T00:00:00Z'));

export function sma(v, n) {
  const out = new Array(v.length).fill(null);
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i];
    if (i >= n) s -= v[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

export function rsi(v, n = 14) {
  const out = new Array(v.length).fill(null);
  let g = 0, l = 0;
  for (let i = 1; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    const up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) {
      g += up / n; l += dn / n;
      if (i === n) out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    } else {
      g = (g * (n - 1) + up) / n;
      l = (l * (n - 1) + dn) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
  }
  return out;
}

export function volatility(v, n = 30) {
  if (v.length < n + 1) return null;
  const r = [];
  for (let i = v.length - n; i < v.length; i++) r.push(Math.log(v[i] / v[i - 1]));
  const m = r.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  return sd * Math.sqrt(365);
}

// ---------- Cykl halvingowy ----------

function lastHalvingIndex(t) {
  let k = -1;
  for (let i = 0; i < HALVINGS.length; i++) if (HALVINGS[i] <= t) k = i;
  return k;
}

// Dla każdego cyklu: szczyt (najwyższe zamknięcie po halvingu) i dno (najniższe po szczycie).
// Cykl jest "zamknięty", gdy przyszedł kolejny halving. Tylko dane do `upTo` (bez zaglądania w przyszłość).
export function halvingCycles(candles, upTo = Infinity) {
  const out = [];
  for (let k = 0; k < HALVINGS.length - 1; k++) {
    const h = HALVINGS[k], next = HALVINGS[k + 1];
    if (h > upTo) break;
    const end = Math.min(next, upTo);
    const w = candles.filter(c => c.t >= h && c.t < end);
    if (w.length < 60) continue;
    let pi = 0;
    for (let i = 1; i < w.length; i++) if (w[i].c > w[pi].c) pi = i;
    let ti = pi;
    for (let i = pi; i < w.length; i++) if (w[i].c < w[ti].c) ti = i;
    const closed = next <= upTo;
    const last = w[w.length - 1];
    // W bieżącym cyklu szczyt uznajemy za potwierdzony po 90 dniach i spadku o 35%+
    const peakConfirmed = closed || (last.t - w[pi].t > 90 * DAY && last.c < w[pi].c * 0.65);
    const troughConfirmed = closed || (peakConfirmed && last.t - w[ti].t > 120 * DAY && last.c > w[ti].c * 1.5);
    out.push({
      halving: h, closed, peakConfirmed, troughConfirmed,
      peakT: w[pi].t, peakPrice: w[pi].c, peakDays: Math.round((w[pi].t - h) / DAY),
      troughT: w[ti].t, troughPrice: w[ti].c, troughDays: Math.round((w[ti].t - h) / DAY),
      drop: w[ti].c / w[pi].c - 1,
      dataFrom: w[0].t,
    });
  }
  return out;
}

// Faza bieżącego cyklu na podstawie zamkniętych cykli.
export function cyclePhase(candles, t = candles[candles.length - 1].t) {
  const cycles = halvingCycles(candles, t);
  const done = cycles.filter(c => c.closed);
  const k = lastHalvingIndex(t);
  const h = HALVINGS[k];
  const d = Math.round((t - h) / DAY);
  const cur = cycles.find(c => c.halving === h) || null;
  if (!done.length) return { d, halving: h, next: HALVINGS[k + 1], phase: 'brak danych', pts: 0, cycles, cur, done };
  const pk = done.map(c => c.peakDays), tr = done.map(c => c.troughDays);
  const win = {
    peakFrom: Math.min(...pk) - 60, peakTo: Math.max(...pk) + 60,
    troughFrom: Math.min(...tr) - 60, troughTo: Math.max(...tr) + 60,
  };
  let phase, pts, note;
  if (d < win.peakFrom) {
    phase = 'Hossa po halvingu'; pts = 10;
    note = 'Historycznie kurs rośnie przez ok. 1,5 roku po halvingu.';
  } else if (d <= win.peakTo && !(cur && cur.peakConfirmed)) {
    phase = 'Strefa szczytu cyklu'; pts = -25;
    note = 'W tym oknie wypadały poprzednie szczyty. Rozważ realizację zysków.';
  } else if (d < win.troughFrom) {
    phase = 'Bessa po szczycie'; pts = -10;
    note = 'Po szczycie cyklu kurs zwykle spadał przez ok. rok.';
  } else if (d <= win.troughTo && !(cur && cur.troughConfirmed)) {
    phase = 'Strefa dna cyklu'; pts = 25;
    note = 'W tym oknie wypadały poprzednie dna bessy. Historycznie dobry czas na akumulację.';
  } else {
    phase = 'Akumulacja przed halvingiem'; pts = 15;
    note = 'Po dnie kurs zwykle odbijał przed kolejnym halvingiem.';
  }
  const ms = x => h + x * DAY;
  return {
    d, halving: h, next: HALVINGS[k + 1], phase, pts, note, cycles, cur, done,
    windows: {
      peak: [ms(win.peakFrom), ms(win.peakTo)],
      trough: [ms(win.troughFrom), ms(win.troughTo)],
    },
    avgPeakDays: avg(pk), avgTroughDays: avg(tr), avgDrop: avg(done.map(c => c.drop)),
  };
}

const avg = a => a.reduce((x, y) => x + y, 0) / a.length;

// ---------- Cykle krótkie (analiza widmowa) ----------

// Usuwa trend (wielomian 2. stopnia) z logarytmu ceny i szuka okresów o największej amplitudzie.
export function spectralCycles(closes, { lookback = 540, minP = 14, maxP = 180 } = {}) {
  const x0 = closes.slice(-lookback).map(Math.log);
  const N = x0.length;
  if (N < maxP * 2) maxP = Math.floor(N / 2);
  // dopasowanie a + b*i + c*i^2 (najmniejsze kwadraty, normalizacja i -> [-1,1])
  const u = x0.map((_, i) => (2 * i) / (N - 1) - 1);
  const S = p => u.reduce((s, ui) => s + ui ** p, 0);
  const Sy = p => u.reduce((s, ui, i) => s + ui ** p * x0[i], 0);
  const A = [[N, S(1), S(2)], [S(1), S(2), S(3)], [S(2), S(3), S(4)]];
  const B = [Sy(0), Sy(1), Sy(2)];
  const [a, b, c] = solve3(A, B);
  const x = x0.map((v, i) => v - (a + b * u[i] + c * u[i] ** 2));
  const resSd = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / N);
  const spec = [];
  for (let p = minP; p <= maxP; p++) {
    let re = 0, im = 0;
    for (let i = 0; i < N; i++) {
      const w = (2 * Math.PI * i) / p;
      re += x[i] * Math.cos(w); im += x[i] * Math.sin(w);
    }
    spec.push({ p, amp: (2 / N) * Math.hypot(re, im), phi: Math.atan2(im, re) });
  }
  const peaks = spec.filter((s, i) => i > 0 && i < spec.length - 1 && s.amp > spec[i - 1].amp && s.amp >= spec[i + 1].amp)
    .sort((m, n) => n.amp - m.amp).slice(0, 3);
  const cyc = peaks.map(s => {
    // y_i = amp*cos(2πi/p − φ); dziś i = N−1
    const th = mod((2 * Math.PI * (N - 1)) / s.p - s.phi, 2 * Math.PI);
    const toPeak = (mod(-th, 2 * Math.PI) / (2 * Math.PI)) * s.p;
    const toTrough = (mod(Math.PI - th, 2 * Math.PI) / (2 * Math.PI)) * s.p;
    // stan: rośnie, gdy zbliżamy się do szczytu szybciej niż do dna
    const rising = toPeak < toTrough;
    return {
      period: s.p, amp: s.amp, strength: s.amp / (resSd * Math.SQRT2), // ~udział w zmienności
      swing: Math.exp(2 * s.amp) - 1, // typowy ruch dołek→szczyt
      toPeak: Math.round(toPeak), toTrough: Math.round(toTrough), rising,
      position: Math.cos(th), // 1 = szczyt, -1 = dołek
    };
  });
  return { cycles: cyc, spectrum: spec, resSd };
}

const mod = (a, m) => ((a % m) + m) % m;

function solve3(A, B) {
  const M = A.map((r, i) => [...r, B[i]]);
  for (let i = 0; i < 3; i++) {
    let p = i;
    for (let j = i + 1; j < 3; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
    [M[i], M[p]] = [M[p], M[i]];
    for (let j = 0; j < 3; j++) if (j !== i) {
      const f = M[j][i] / M[i][i];
      for (let k = i; k < 4; k++) M[j][k] -= f * M[i][k];
    }
  }
  return M.map((r, i) => r[3] / r[i]);
}

// ---------- Sezonowość ----------

export function seasonality(candles) {
  const byYm = new Map();
  for (const c of candles) {
    const d = new Date(c.t);
    const k = d.getUTCFullYear() * 12 + d.getUTCMonth();
    if (!byYm.has(k)) byYm.set(k, { o: c.o, c: c.c, n: 0 });
    const e = byYm.get(k); e.c = c.c; e.n++;
  }
  const months = Array.from({ length: 12 }, () => []);
  for (const [k, e] of byYm) if (e.n >= 25) months[k % 12].push(e.c / e.o - 1);
  const wd = Array.from({ length: 7 }, () => []);
  for (const c of candles) wd[new Date(c.t).getUTCDay()].push(c.c / c.o - 1);
  const stat = a => a.length ? {
    avg: avg(a), median: [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)],
    win: a.filter(x => x > 0).length / a.length, n: a.length,
  } : { avg: 0, median: 0, win: 0, n: 0 };
  return { months: months.map(stat), weekdays: wd.map(stat) };
}

// ---------- Sygnał ----------

export const LABELS = [
  { min: 45, label: 'Kupuj', tone: 'buy' },
  { min: 15, label: 'Dokupuj stopniowo', tone: 'buy' },
  { min: -15, label: 'Trzymaj', tone: 'hold' },
  { min: -45, label: 'Realizuj część zysków', tone: 'sell' },
  { min: -Infinity, label: 'Sprzedawaj', tone: 'sell' },
];

export function labelFor(score) { return LABELS.find(l => score >= l.min); }

export function mayerPts(m) {
  if (m == null) return 0;
  if (m < 0.75) return 30;
  if (m < 0.95) return 15;
  if (m < 1.4) return 0;
  if (m < 1.9) return -15;
  return -30;
}
export function rsiPts(r) {
  if (r == null) return 0;
  if (r < 30) return 20;
  if (r < 40) return 10;
  if (r > 75) return -20;
  if (r > 65) return -10;
  return 0;
}

export function analyze(candles, events = [], now = Date.now()) {
  const closes = candles.map(c => c.c);
  const last = candles[candles.length - 1];
  const price = last.c;
  const ma50 = sma(closes, 50).at(-1), ma200 = sma(closes, 200).at(-1);
  const r = rsi(closes).at(-1);
  const mayer = ma200 ? price / ma200 : null;
  const ath = candles.reduce((m, c) => (c.h > m.h ? c : m), candles[0]);
  const dd = price / ath.h - 1;
  const vol = volatility(closes);
  const phase = cyclePhase(candles, last.t);
  const spec = spectralCycles(closes);
  const sc = spec.cycles[0]; // najsilniejsza fala
  const seas = seasonality(candles);
  const m = new Date(now).getUTCMonth();
  const seasNow = seas.months[m];

  const comps = [];
  comps.push({ key: 'mayer', name: 'Cena / średnia 200 dni', value: mayer?.toFixed(2), pts: mayerPts(mayer),
    note: mayer == null ? '' : mayer < 0.95 ? 'Kurs wyraźnie poniżej średniej rocznej: historycznie tanio.' : mayer > 1.4 ? 'Kurs wysoko ponad średnią roczną: rynek rozgrzany.' : 'Kurs blisko średniej rocznej.' });
  comps.push({ key: 'rsi', name: 'RSI (14 dni)', value: r?.toFixed(0), pts: rsiPts(r),
    note: r < 30 ? 'Rynek wyprzedany.' : r > 70 ? 'Rynek wykupiony.' : 'Neutralnie.' });
  comps.push({ key: 'phase', name: 'Faza cyklu 4-letniego', value: phase.phase, pts: phase.pts, note: phase.note || '' });
  let scPts = 0, scNote = '';
  if (sc && sc.strength > 0.25) {
    if (sc.toTrough <= Math.max(3, sc.period * 0.1)) { scPts = 15; scNote = `Cykliczny dołek za ok. ${sc.toTrough} dni.`; }
    else if (sc.toPeak <= Math.max(3, sc.period * 0.1)) { scPts = -15; scNote = `Cykliczny szczyt za ok. ${sc.toPeak} dni.`; }
    else if (sc.rising) { scPts = 5; scNote = `Faza wzrostowa, szczyt za ok. ${sc.toPeak} dni.`; }
    else { scPts = -5; scNote = `Faza spadkowa, dołek za ok. ${sc.toTrough} dni.`; }
  } else scNote = 'Brak wyraźnego krótkiego cyklu.';
  comps.push({ key: 'short', name: sc ? `Cykl ${sc.period}-dniowy` : 'Cykl krótki', value: sc ? (sc.rising ? 'wzrost' : 'spadek') : '-', pts: scPts, note: scNote });
  const sPts = Math.round(Math.max(-10, Math.min(10, seasNow.avg * 100)));
  comps.push({ key: 'season', name: 'Sezonowość miesiąca', value: pct(seasNow.avg), pts: sPts,
    note: `Średnio ${pct(seasNow.avg)} w tym miesiącu, wzrost w ${Math.round(seasNow.win * 100)}% lat.` });
  const trendPts = ma50 && ma200 ? (ma50 > ma200 ? 5 : -5) : 0;
  comps.push({ key: 'trend', name: 'Trend (średnie 50/200)', value: ma50 > ma200 ? 'wzrostowy' : 'spadkowy', pts: trendPts,
    note: ma50 > ma200 ? 'Średnia 50-dniowa nad 200-dniową.' : 'Średnia 50-dniowa pod 200-dniową.' });

  const score = Math.max(-100, Math.min(100, comps.reduce((s, c) => s + c.pts, 0)));
  const lab = labelFor(score);
  const upcoming = events.filter(e => e.t > now).sort((a, b) => a.t - b.t);
  const soon = upcoming.filter(e => e.t - now < 48 * 3600e3 && e.impact >= 2);
  return {
    price, t: last.t, ma50, ma200, rsi: r, mayer, ath, dd, vol, phase, spec, short: sc, seas, seasNow,
    comps, score, ...lab, targetAlloc: targetAlloc(score), upcoming, soon,
  };
}

export function targetAlloc(score) {
  // 50% ETH przy sygnale neutralnym, od 0% do 100% przy skrajnych; krok 10 pp.
  return Math.max(0, Math.min(1, Math.round((0.5 + score / 140) * 10) / 10));
}

export const pct = (x, d = 1) => (x >= 0 ? '+' : '') + (x * 100).toFixed(d).replace('.', ',') + '%';

// ---------- Test historyczny ----------

// Strategia "sygnał": codziennie wyznacza docelowy udział ETH z sygnału (bez danych z przyszłości:
// cykle i sezonowość liczone tylko z przeszłości; cykl krótki pominięty, bo jest kosztowny).
// Zyski są w całości reinwestowane, więc wynik pokazuje efekt procentu składanego.
export function backtest(candles, { fee = 0.001, start = 1000, band = 0.2 } = {}) {
  const closes = candles.map(c => c.c);
  const ma50 = sma(closes, 50), ma200 = sma(closes, 200), r = rsi(closes);
  const i0 = 200;
  let usd = start * 0.5, eth = (start * 0.5) / closes[i0], trades = 0, feesPaid = 0;
  const curve = [], hodl = [], dca = [];
  let peak = start, mdd = 0, hPeak = start, hMdd = 0;
  const hEth = start / closes[i0];
  // DCA: tyle samo kapitału wpłacane co miesiąc przez cały okres
  const months = Math.max(1, Math.round((candles.length - i0) / 30));
  let dEth = 0, dUsd = start, dPer = start / months;
  let phaseCache = { t: 0, pts: 0 };
  const seasonAt = new Map();
  for (let i = i0; i < candles.length; i++) {
    const p = closes[i], t = candles[i].t;
    if (t - phaseCache.t > 7 * DAY) {
      phaseCache = { t, pts: cyclePhase(candles.slice(0, i + 1), t).pts };
    }
    const mon = new Date(t).getUTCMonth(), yr = new Date(t).getUTCFullYear();
    const sk = yr * 12 + mon;
    if (!seasonAt.has(sk)) {
      const past = seasonality(candles.slice(0, i + 1).filter(c => c.t < Date.UTC(yr, mon, 1)));
      seasonAt.set(sk, past.months[mon].n >= 2 ? past.months[mon].avg : 0);
    }
    const s = mayerPts(p / ma200[i]) + rsiPts(r[i]) + phaseCache.pts +
      Math.round(Math.max(-10, Math.min(10, seasonAt.get(sk) * 100))) + (ma50[i] > ma200[i] ? 5 : -5);
    const tgt = targetAlloc(s);
    const val = usd + eth * p;
    const cur = (eth * p) / val;
    if (Math.abs(tgt - cur) >= band || (tgt === 0 && cur > 0.05) || (tgt === 1 && cur < 0.95)) {
      const delta = tgt * val - eth * p; // >0 kup
      const f = Math.abs(delta) * fee;
      feesPaid += f;
      if (delta > 0) { usd -= delta; eth += (delta - f) / p; } else { eth += delta / p; usd += -delta - f; }
      trades++;
    }
    const v = usd + eth * p;
    peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1);
    const hv = hEth * p; hPeak = Math.max(hPeak, hv); hMdd = Math.min(hMdd, hv / hPeak - 1);
    if ((i - i0) % 30 === 0 && dUsd > 0) { const q = Math.min(dPer, dUsd); dUsd -= q; dEth += (q * (1 - fee)) / p; }
    curve.push(v); hodl.push(hv); dca.push(dUsd + dEth * p);
  }
  const years = (candles.at(-1).t - candles[i0].t) / (365.25 * DAY);
  const cagr = v => (v / start) ** (1 / years) - 1;
  return {
    from: candles[i0].t, to: candles.at(-1).t, years, start, trades, feesPaid,
    strategy: { final: curve.at(-1), cagr: cagr(curve.at(-1)), mdd },
    hodl: { final: hodl.at(-1), cagr: cagr(hodl.at(-1)), mdd: hMdd },
    dca: { final: dca.at(-1), cagr: cagr(dca.at(-1)) },
    curve, hodlCurve: hodl,
  };
}

// ---------- Ostrzeżenia ----------

// Lista ostrzeżeń do wysłania; każde ma unikalny klucz, by nie wysyłać dwa razy.
export function alertsFor(a, now = Date.now(), prev = {}) {
  const out = [];
  const dayKey = new Date(now).toISOString().slice(0, 10);
  if (prev.label && prev.label !== a.label) {
    out.push({ key: `sig-${dayKey}-${a.label}`, prio: 4, tags: a.tone === 'buy' ? 'chart_with_upwards_trend' : a.tone === 'sell' ? 'chart_with_downwards_trend' : 'pause_button',
      title: `Sygnał ETH: ${a.label}`,
      body: `Wynik ${a.score} (było: ${prev.label}). Cena ${usd(a.price)}. Docelowo ${Math.round(a.targetAlloc * 100)}% portfela w ETH.` });
  }
  const s = a.short;
  if (s && s.strength > 0.25) {
    if (s.toTrough <= 3) out.push({ key: `trough-${s.period}-${dateKey(now + s.toTrough * DAY)}`, prio: 4, tags: 'arrow_down_small',
      title: 'Możliwy cykliczny dołek ETH', body: `Cykl ${s.period}-dniowy wskazuje dołek za ok. ${s.toTrough} dni. Historycznie po nim następował wzrost o ok. ${Math.round(s.swing * 100)}%. Cena ${usd(a.price)}.` });
    if (s.toPeak <= 3) out.push({ key: `peak-${s.period}-${dateKey(now + s.toPeak * DAY)}`, prio: 4, tags: 'arrow_up_small',
      title: 'Możliwy cykliczny szczyt ETH', body: `Cykl ${s.period}-dniowy wskazuje szczyt za ok. ${s.toPeak} dni, po którym zwykle przychodził spadek. Cena ${usd(a.price)}.` });
  }
  for (const e of a.upcoming) {
    const h = (e.t - now) / 3600e3;
    if (e.impact >= 2 && h <= 24 && h > 2) out.push({ key: `ev24-${e.id}`, prio: 3, tags: 'calendar',
      title: `Jutro: ${e.name}`, body: `${e.desc} Godzina: ${plTime(e.t)}. Spodziewaj się większej zmienności ETH.` });
    if (e.impact >= 2 && h <= 2 && h > 0) out.push({ key: `ev2-${e.id}`, prio: 5, tags: 'warning',
      title: `Za ${Math.max(1, Math.round(h * 60))} min: ${e.name}`, body: `${e.desc} Rozważ wstrzymanie transakcji do czasu publikacji.` });
  }
  if (a.change24 != null && Math.abs(a.change24) >= 0.07) out.push({ key: `move-${dayKey}-${a.change24 > 0 ? 'up' : 'dn'}`, prio: 4, tags: 'zap',
    title: `ETH ${a.change24 > 0 ? 'wzrósł' : 'spadł'} o ${pct(Math.abs(a.change24)).slice(1)} w 24 h`, body: `Cena ${usd(a.price)}. Sygnał: ${a.label}.` });
  return out;
}

const dateKey = t => new Date(t).toISOString().slice(0, 10);
export const usd = x => '$' + x.toLocaleString('pl-PL', { maximumFractionDigits: x < 100 ? 2 : 0 });
export const plTime = t => new Date(t).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
