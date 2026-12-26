import { analyze, backtest, alertsFor, pct, usd, plTime, sma, HALVINGS, DAY, LABELS, VENUES, venue, swingState, swingBacktest, swingAlerts, trend50State, trend50Backtest, trend50Alerts } from './analysis.js';
import { fetchDaily, fetchHourly, fetchTicker, fetchUsdPln } from './data.js';
import { macroEvents, SOURCES } from './events.js';

{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* pełna pamięć lub brak */ } },
};
const K = { candles: 'eth.candles.v1', ev: 'eth.events.v1', set: 'eth.settings.v1', log: 'eth.log.v1', sent: 'eth.sent.v1', prev: 'eth.prev.v1' };

const S = {
  candles: (store.get(K.candles, [])).map(([t, o, h, l, c]) => ({ t, o, h, l, c })),
  hourly: [], ticker: null, pln: null, a: null, bt: null, range: 365, source: '',
  settings: Object.assign({ ntfy: 'eth-eaf8651563', mine: null, venue: 'revx', aSwing: true, aT50: true, aSig: true, aCyc: true, aEv: true, aMove: true, hEth: '0', hUsd: '1000' }, store.get(K.set, {})),
};

const allEvents = () => [...macroEvents(), ...store.get(K.ev, []).map(e => ({ ...e, impact: 2, kind: 'Własne', desc: 'Twoje wydarzenie.', own: true }))]
  .sort((a, b) => a.t - b.t);

// ---------- dane ----------
async function loadDaily() {
  const since = S.candles.length ? S.candles.at(-2).t : undefined;
  const { candles, source } = await fetchDaily(since, n => setStatus(`Pobieram historię kursu… ${n} dni`));
  const map = new Map(S.candles.map(c => [c.t, c]));
  for (const c of candles) map.set(c.t, c);
  S.candles = [...map.values()].sort((a, b) => a.t - b.t);
  S.source = source;
  store.set(K.candles, S.candles.map(c => [c.t, c.o, c.h, c.l, c.c]));
}

async function refresh(full) {
  try {
    if (full || !S.candles.length) await loadDaily();
    const [tk, hr, pln] = await Promise.all([fetchTicker(), fetchHourly().catch(() => S.hourly), S.pln ? S.pln : fetchUsdPln()]);
    S.ticker = tk; S.hourly = hr; S.pln = pln;
    const last = S.candles.at(-1);
    if (last && Date.now() - last.t < DAY) { last.c = tk.price; last.h = Math.max(last.h, tk.price); last.l = Math.min(last.l, tk.price); }
    compute();
    setStatus(`${tk.source} · ${new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`);
  } catch (e) {
    if (S.candles.length) { compute(); setStatus('Brak połączenia, dane z pamięci'); }
    else setStatus('Nie udało się pobrać kursu. Sprawdź internet.');
    console.warn(e);
  }
}

function compute() {
  S.a = analyze(S.candles, allEvents(), Date.now());
  S.a.change24 = S.ticker?.change24 ?? null;
  if (!S.bt || S.bt.to < S.candles.at(-1).t - DAY) S.bt = backtest(S.candles);
  const fee = venue(S.settings.venue).fee;
  S.sw = swingState(S.candles, fee);
  S.t50 = trend50State(S.candles);
  if (!S.t50bt || S.t50bt.fee !== fee || S.t50bt.n !== S.candles.length) S.t50bt = Object.assign(trend50Backtest(S.candles, fee), { fee, n: S.candles.length });
  if (!S.swbt || S.swbt.fee !== fee || S.swbt.n !== S.candles.length) S.swbt = Object.assign(swingBacktest(S.candles, fee), { n: S.candles.length });
  render();
  checkAlerts();
}

const setStatus = t => { $('status').textContent = t; };

// ---------- widoki ----------
function render() {
  const a = S.a;
  $('price').textContent = usd(a.price);
  const ch = a.change24;
  $('chg').textContent = ch == null ? '' : `${pct(ch, 2)} w 24 h`;
  $('chg').className = 'chg ' + (ch >= 0 ? 'up' : 'dn');
  $('pln').textContent = S.pln ? `≈ ${(a.price * S.pln).toLocaleString('pl-PL', { maximumFractionDigits: 0 })} zł` : '';
  $('label').textContent = a.label;
  $('label').className = a.tone;
  $('needle').style.left = `${(a.score + 100) / 2}%`;
  $('alloc').textContent = `Wynik ${a.score > 0 ? '+' : ''}${a.score} na 100. Docelowo ${Math.round(a.targetAlloc * 100)}% portfela w ETH.`;
  $('comps').innerHTML = a.comps.map(c => `<li><b>${esc(c.name)}: ${esc(c.value ?? '-')}</b><span class="pts ${c.pts > 0 ? 'p' : c.pts < 0 ? 'n' : ''}">${c.pts > 0 ? '+' : ''}${c.pts}</span><small>${esc(c.note)}</small></li>`).join('');
  $('figs').innerHTML = [
    [usd(a.ma200 ?? 0), 'średnia 200 dni'],
    [pct(a.dd, 0), `od szczytu ${usd(a.ath.h)}`],
    [a.rsi?.toFixed(0) ?? '-', 'RSI 14 dni'],
    [a.vol ? Math.round(a.vol * 100) + '%' : '-', 'zmienność roczna'],
  ].map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
  const warn = [];
  for (const e of a.soon) warn.push(`<div class="warn"><b>${esc(e.name)}: ${esc(plTime(e.t))}</b>${esc(e.desc)} Kurs może się mocno wahać, z transakcjami lepiej poczekać na publikację.</div>`);
  const s = a.short;
  if (s && s.strength > 0.25 && Math.min(s.toPeak, s.toTrough) <= 3) warn.push(`<div class="warn"><b>${s.toTrough <= 3 ? 'Możliwy cykliczny dołek' : 'Możliwy cykliczny szczyt'}</b>Cykl ${s.period}-dniowy: ${s.toTrough <= 3 ? `dołek za ok. ${s.toTrough} dni, potem zwykle wzrost.` : `szczyt za ok. ${s.toPeak} dni, potem zwykle spadek.`}</div>`);
  $('warn').innerHTML = warn.join('');
  renderSwing();
  renderT50();
  drawChart();
  renderCycles(); renderEvents(); renderPortfolio(); renderSwingBt(); renderLog();
}

// Krótki kierunek ruchu: 24 h, 3 dni i trend 20-dniowy, żeby było widać chwilowe spadki w trendzie.
function momentum() {
  const p = S.a.price, done = S.candles.filter(c => c.t + DAY <= Date.now());
  const ch24 = S.ticker?.change24 ?? (p / done.at(-1).c - 1);
  const ch3 = p / done.at(-3).c - 1;
  const top = Math.max(...done.slice(-7).map(c => c.c), p);
  const fromTop = p / top - 1;
  let dn = 0; for (let i = done.length - 1; i > 0 && done[i].c < done[i - 1].c; i--) dn++;
  const falling = ch24 < -0.01 || (ch3 < -0.01 && fromTop < -0.03);
  const rising = ch24 > 0.01 && ch3 > 0;
  return { ch24, ch3, top, fromTop, dn: dn + (p < done.at(-1).c ? 1 : 0), falling, rising };
}

function renderSwing() {
  const w = S.sw, a = S.a, v = venue(S.settings.venue), b = S.swbt, mine = S.settings.mine, m = momentum();
  const p = a.price, near = l => Math.abs(p / l - 1) <= 0.01;
  const since = w.since ? new Date(w.since + DAY).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) : '';
  const toSell = p / w.sellBelow - 1, toBuy = w.buyAbove / p - 1;
  const dip = `Od ${m.dn > 1 ? m.dn + ' dni' : 'wczoraj'} kurs spada: ${esc(pct(m.fromTop))} od szczytu ${esc(usd(m.top))}.`;
  let head, tone, text;
  if (w.inPos && mine !== false) {
    if (m.falling) { head = 'Trzymaj, ale uważaj'; tone = 'hold';
      text = `${dip} Trend 20-dniowy jest jednak nadal wzrostowy. Strategia celowo przeczekuje krótkie spadki. Sprzedajesz dopiero, gdy dzień zamknie się poniżej progu ochronnego ${esc(usd(w.sellBelow))}, czyli ${esc(pct(-toSell))} niżej.`; }
    else { head = 'Trzymaj ETH'; tone = 'buy';
      text = `Trend wzrostowy od ${esc(since)}. Dopóki trwa, trzymasz. Próg ochronny ${esc(usd(w.sellBelow))} (${esc(pct(-toSell))} niżej) co dzień idzie w górę za kursem.`; }
  } else if (w.inPos) {
    if (m.falling) { head = 'Nie kupuj teraz'; tone = 'sell';
      text = `${dip} Trend 20-dniowy formalnie jeszcze trwa, ale wchodzenie w trakcie spadku to ryzyko. Poczekaj, aż kurs odbije (dzień na plusie). Jeśli dzień zamknie się poniżej ${esc(usd(w.sellBelow))}, trend się odwróci, a wtedy czekamy na nowy sygnał kupna.`; }
    else { head = 'Trend trwa, możesz wrócić'; tone = 'buy';
      text = `Nie masz ETH, a trend wzrostowy trwa od ${esc(since)}. Możesz dołączyć po ok. ${esc(usd(p))}. Zabezpieczeniem będzie próg ochronny ${esc(usd(w.sellBelow))} (${esc(pct(-toSell))} niżej).`; }
  } else if (mine === true) {
    head = 'Sprzedaj ETH'; tone = 'sell';
    text = `Trend spadkowy od ${esc(since)}, a Ty nadal masz ETH. Zgodnie z zasadą sprzedaj i czekaj z gotówką na sygnał kupna.`;
  } else {
    head = 'Czekaj na sygnał kupna'; tone = 'hold';
    text = `Trend spadkowy od ${esc(since)}. Sygnał kupna przyjdzie, gdy dzień zamknie się powyżej ${esc(usd(w.buyAbove))}${toBuy > 0 ? `, czyli ${esc(pct(toBuy))} wyżej niż teraz` : ''}. Dam znać powiadomieniem.`;
  }
  const chip = (label, x, txt) => `<span class="chip ${x > 0 ? 'up' : x < 0 ? 'dn' : ''}">${label}: <b>${txt ?? esc(pct(x))} ${x > 0 ? '↑' : x < 0 ? '↓' : '→'}</b></span>`;
  const btn = (val, label) => `<button type="button" data-mine="${val}" class="${mine === val ? 'on' : ''}">${label}</button>`;
  $('swing').innerHTML = `<p class="muted">Krótki termin: kilka do kilkunastu dni</p>
    <div class="seg" role="group" aria-label="Czy masz teraz ETH">${btn(true, 'Mam ETH')}${btn(false, 'Nie mam ETH')}</div>
    <h2 class="${tone}">${head}</h2>
    <div class="chips">${chip('24 h', m.ch24)}${chip('3 dni', m.ch3)}${chip('Trend 20 dni', w.inPos ? 1 : -1, w.inPos ? 'wzrostowy' : 'spadkowy')}</div>
    <p>${text}</p>
    <svg id="swchart" class="swchart" role="img" aria-label="Kurs z ostatnich 45 dni ze średnią i progami"></svg>
    <p class="fine" style="margin:0 0 8px">Czarna linia: kurs z 45 dni. Szara: średnia z 20 dni. Zielone tło: trend wzrostowy. Przerywane: dzisiejsze progi kupna i ochronny.</p>
    <div class="lv"><div class="${!w.inPos && near(w.buyAbove) ? 'hit' : ''}"><b>${esc(usd(w.buyAbove))}</b><span>${w.inPos ? 'próg kupna (kurs jest nad nim)' : 'sygnał kupna, gdy dzień zamknie się powyżej'}</span></div>
    <div class="${w.inPos && near(w.sellBelow) ? 'hit' : ''}"><b>${esc(usd(w.sellBelow))}</b><span>${w.inPos ? `próg ochronny, ${esc(pct(-toSell))} od ceny: sprzedaj, jeśli dzień zamknie się poniżej` : 'poziom wyjścia z rynku'}</span></div></div>
    <p class="muted">Dzień na giełdzie zamyka się o 1:00 w nocy czasu polskiego. Strategia patrzy na zamknięcia dni, nie na wahania godzinowe, bo te na ETH najczęściej są szumem. Koszt: ${esc(v.name)}, ok. ${(v.fee * 100).toFixed(2).replace('.', ',')}% za transakcję.</p>
    ${b ? `<p class="alloc">Na historii od 2018: ${esc(pct(b.cagr, 0))} rocznie (kup i trzymaj: ${esc(pct(b.hodlCagr, 0))}).</p>` : ''}`;
  drawSwingChart();
}

function renderT50() {
  const t = S.t50, b = S.t50bt, p = S.a.price, mine = S.settings.mine;
  const since = new Date(t.since).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
  const now = p > t.level; // gdyby dzień zamknął się teraz
  const flip = now !== t.above;
  let todo;
  if (t.above) todo = mine === false ? 'Według tej zasady powinnaś mieć ETH.' : 'Trzymaj ETH.';
  else todo = mine === true ? 'Według tej zasady sprzedaj ETH i czekaj w gotówce.' : 'Czekaj w gotówce.';
  $('t50').innerHTML = `<p class="muted">Trend 50 dni: prostsza zasada, kilka tygodni na transakcję</p>
    <h2 class="${t.above ? 'buy' : 'sell'}">Kurs ${t.above ? 'nad' : 'pod'} średnią</h2>
    <p>Od ${esc(since)} (${t.days} ${t.days === 1 ? 'dzień' : 'dni'}) zamknięcia dni są ${t.above ? 'powyżej' : 'poniżej'} średniej z 50 dni. ${todo}</p>
    <div class="lv"><div><b>${esc(usd(t.ma))}</b><span>średnia z 50 dni (wczoraj)</span></div>
    <div class="${flip ? 'hit' : ''}"><b>${esc(usd(t.level))}</b><span>dziś granica: zamknięcie ${t.above ? 'poniżej da sygnał sprzedaży' : 'powyżej da sygnał kupna'}${flip ? `. Teraz kurs jest ${now ? 'nad' : 'pod'} nią!` : ''}</span></div></div>
    <p class="muted">Zasada: jeśli dzień zamknie się nad średnią z 50 dni, następnego dnia masz ETH. Jeśli pod, następnego dnia masz gotówkę. Na historii od ${esc(fmtD(b.from))} ze 100 zł zrobiło się ${Math.round(b.final)} zł (${esc(pct(b.cagr, 0))} rocznie, kup i trzymaj: ${Math.round(b.hodl)} zł). Najgorszy spadek po drodze ${esc(pct(b.mdd, 0))}.</p>`;
}

function drawSwingChart() {
  const svg = $('swchart'); if (!svg) return;
  const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const w = S.sw, closes = S.candles.map(c => c.c), ma = sma(closes, 20);
  const k = 45, cs = S.candles.slice(-k), ms = ma.slice(-k);
  const vals = [...cs.map(c => c.c), ...ms.filter(Boolean), w.buyAbove, w.sellBelow];
  const lo = Math.min(...vals) * 0.99, hi = Math.max(...vals) * 1.01;
  const L = 44, X = i => L + (i / (k - 1)) * (W - L - 8), Y = v => 6 + (1 - (v - lo) / (hi - lo)) * (H - 24);
  const path = arr => arr.map((v, i) => v == null ? '' : `${i && arr[i - 1] != null ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const hl = (v, col, label) => `<line x1="${L}" x2="${W - 8}" y1="${Y(v)}" y2="${Y(v)}" stroke="${col}" stroke-dasharray="4 4"/><text x="${L - 4}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="${col}">${esc(label)}</text>`;
  // tło: zielone, gdy strategia była w rynku
  let bg = '', inP = false, st = 0;
  for (let i = 20; i < S.candles.length; i++) {
    const was = inP;
    if (!inP && closes[i] > ma[i] * (1 + w.band)) inP = true; else if (inP && closes[i] < ma[i] * (1 - w.band)) inP = false;
    const j = i - (S.candles.length - k);
    if (j >= 0 && inP !== was) { if (was) bg += `<rect x="${X(Math.max(0, st))}" y="0" width="${X(j) - X(Math.max(0, st))}" height="${H - 18}" fill="var(--buy)" opacity=".1"/>`; st = j; }
    if (j < 0 && inP !== was) st = j;
  }
  if (inP) bg += `<rect x="${X(Math.max(0, st))}" y="0" width="${X(k - 1) - X(Math.max(0, st))}" height="${H - 18}" fill="var(--buy)" opacity=".1"/>`;
  const d0 = new Date(cs[0].t).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = bg + hl(w.buyAbove, 'var(--buy)', 'kup') + hl(w.sellBelow, 'var(--sell)', 'próg') +
    `<path d="${path(ms)}" fill="none" stroke="var(--mut)" stroke-width="1.5"/>` +
    `<path d="${path(cs.map(c => c.c))}" fill="none" stroke="var(--ink)" stroke-width="2.5"/>` +
    `<circle cx="${X(k - 1)}" cy="${Y(cs.at(-1).c)}" r="5" fill="var(--acc)"/>` +
    `<text x="${L}" y="${H - 4}" font-size="11" fill="var(--mut)">${esc(d0)}</text><text x="${W - 8}" y="${H - 4}" text-anchor="end" font-size="11" fill="var(--mut)">dziś</text>`;
}

function renderSwingBt() {
  const b = S.swbt, v = venue(S.settings.venue);
  $('venueNote').textContent = `${v.note}. Razem ok. ${(v.fee * 100).toFixed(2).replace('.', ',')}% za każde kupno i każdą sprzedaż.`;
  if (!b) return;
  const mx = Math.max(...b.perYear.map(y => Math.max(Math.abs(y.s), Math.abs(y.h)))) || 1;
  const bar = (x, h) => `<i class="${x < 0 ? 'n' : ''} ${h ? 'h' : ''}" style="width:${Math.max(1, (Math.abs(x) / mx) * 100)}%"></i>`;
  const rs = VENUES.map(x => [x, swingBacktest(S.candles, x.fee)]), top = Math.max(...rs.map(r => r[1].final));
  const others = rs.map(([x, r]) => `<div><b>${esc(x.name.replace('Aplikacja Revolut, ', 'Revolut '))}</b><span><i style="width:${(r.final / top) * 100}%"></i>${esc(usd(r.final))}, rocznie ${esc(pct(r.cagr, 0))}</span></div>`);
  $('swbt').innerHTML = `<p>Zasada: kupujesz, gdy dzienne zamknięcie jest ${Math.round(b.band * 100)}% nad średnią z ${S.sw.n} dni, sprzedajesz, gdy ${Math.round(b.band * 100)}% pod nią. Cały zysk wraca do gry, więc działa procent składany.</p>
    <div class="figs"><div><b>${esc(usd(b.final))}</b><span>z ${esc(usd(b.start))} od ${esc(fmtD(b.from))}</span></div>
    <div><b>${esc(pct(b.cagr, 0))}</b><span>rocznie (kup i trzymaj ${esc(pct(b.hodlCagr, 0))})</span></div>
    <div><b>${b.trades}</b><span>transakcji, średnio ${Math.round(b.avgDays)} dni każda</span></div>
    <div><b>${Math.round(b.winRate * 100)}%</b><span>zyskownych: średnio ${esc(pct(b.avgWin, 0))}, stratne ${esc(pct(b.avgLoss, 0))}</span></div></div>
    <p class="muted">Większość transakcji kończy się małą stratą, a cały wynik robi kilka dużych wzrostów. Strategia najbardziej pomaga w bessie: wychodzi z rynku, zanim spadki się pogłębią. W spokojnych latach wzrostu bywa słabsza niż trzymanie.</p>
    <div class="yr"><span class="hd">Rok</span><span class="hd">strategia</span><span class="hd">kup i trzymaj</span>${b.perYear.map(y => `<span>${y.y}</span><span>${bar(y.s)}${esc(pct(y.s, 0))}</span><span>${bar(y.h, 1)}${esc(pct(y.h, 0))}</span>`).join('')}</div>
    <h3>Ten sam test przy różnych opłatach</h3><div class="cmp">${others.join('')}</div>
    <p class="muted">Ostatnie transakcje: ${b.lastTrades.map(t => `${esc(fmtD(t.in))}, ${t.days} dni, ${esc(pct(t.ret, 1))}`).join('; ')}.</p>`;
}

function drawChart() {
  const svg = $('chart'), W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !S.candles.length) return;
  let pts = S.range === 7 ? S.hourly.map(c => [c.t, c.c]) : (S.range ? S.candles.slice(-S.range) : S.candles).map(c => [c.t, c.c]);
  if (!pts.length) pts = S.candles.slice(-7).map(c => [c.t, c.c]);
  const log = S.range === 0;
  const f = log ? Math.log : v => v;
  const closes = S.candles.map(c => c.c), ma = sma(closes, 200);
  const maPts = S.range >= 365 || S.range === 0 ? S.candles.map((c, i) => [c.t, ma[i]]).filter(p => p[1] && p[0] >= pts[0][0]) : [];
  const ys = [...pts, ...maPts].map(p => f(p[1]));
  const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const top = hi + span * 0.85; // górę zostawiamy na cenę
  const t0 = pts[0][0], t1 = pts.at(-1)[0];
  const X = t => ((t - t0) / (t1 - t0 || 1)) * W, Y = v => H - ((f(v) - lo) / (top - lo)) * (H - 4) - 2;
  const line = p => p.map((q, i) => `${i ? 'L' : 'M'}${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join('');
  let h = `<path d="${line(pts)}L${W},${H}L0,${H}Z" fill="var(--acc)"/>`;
  if (maPts.length) h += `<path d="${line(maPts)}" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${W - 8}" y="${Math.max(14, Y(maPts.at(-1)[1]) - 6)}" text-anchor="end" font-size="13" fill="var(--ink)">średnia 200 dni</text>`;
  if (log) for (const hv of HALVINGS) if (hv > t0 && hv < t1) h += `<line x1="${X(hv)}" x2="${X(hv)}" y1="${H * 0.35}" y2="${H}" stroke="var(--bg)" stroke-width="1.5"/><text x="${X(hv) + 4}" y="${H * 0.35 + 14}" font-size="13" fill="var(--ink)">halving ${new Date(hv).getUTCFullYear()}</text>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = h + `<line id="cx" y1="0" y2="${H}" stroke="var(--ink)" visibility="hidden"/>`;
  svg.onpointermove = e => {
    const r = svg.getBoundingClientRect(), x = e.clientX - r.left, t = t0 + (x / W) * (t1 - t0);
    let best = pts[0]; for (const p of pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
    const cx = $('cx'); cx.setAttribute('x1', X(best[0])); cx.setAttribute('x2', X(best[0])); cx.setAttribute('visibility', 'visible');
    $('tip').hidden = false;
    $('tip').textContent = `${new Date(best[0]).toLocaleString('pl-PL', S.range === 7 ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' })}: ${usd(best[1])}`;
  };
  svg.onpointerleave = () => { $('tip').hidden = true; $('cx')?.setAttribute('visibility', 'hidden'); };
}

const fmtD = t => new Date(t).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtM = t => new Date(t).toLocaleDateString('pl-PL', { month: 'short', year: 'numeric' });

function renderCycles() {
  const p = S.a.phase;
  $('phaseText').innerHTML = `<b>${esc(p.phase)}.</b> ${esc(p.d)}. dzień od halvingu (${esc(fmtD(p.halving))}). ${esc(p.note || '')}` +
    (p.windows ? ` Poprzednie szczyty wypadały średnio ${Math.round(p.avgPeakDays)} dni po halvingu, dna ${Math.round(p.avgTroughDays)} dni po nim, przy spadku średnio ${pct(p.avgDrop, 0)}.` : '');
  if (p.windows) {
    const t0 = p.halving, t1 = p.next, P = t => `${Math.max(0, Math.min(100, ((t - t0) / (t1 - t0)) * 100))}%`;
    const z = (w, c) => `<div class="z ${c}" style="left:${P(w[0])};width:calc(${P(w[1])} - ${P(w[0])})"></div>`;
    $('timeline').innerHTML = z(p.windows.peak, 'pk') + z(p.windows.trough, 'tr') + `<div class="now" style="left:${P(Date.now())}"></div>` +
      `<span class="lb l">halving ${new Date(t0).getUTCFullYear()}</span><span class="lb up" style="left:${P((p.windows.peak[0] + p.windows.peak[1]) / 2)}">strefa szczytu</span><span class="lb" style="left:${P((p.windows.trough[0] + p.windows.trough[1]) / 2)}">strefa dna</span><span class="lb r">${new Date(t1).getUTCFullYear()}</span>`;
  }
  $('cycTable').innerHTML = `<tr><th>Halving</th><th>Szczyt</th><th>Dni</th><th>Dno</th><th>Dni</th><th>Spadek</th></tr>` +
    p.cycles.map(c => `<tr><td>${new Date(c.halving).getUTCFullYear()}${c.dataFrom - c.halving > 30 * DAY ? '*' : ''}</td><td>${esc(usd(c.peakPrice))}<br><small>${esc(fmtM(c.peakT))}</small></td><td>${c.peakDays}${c.peakConfirmed ? '' : '?'}</td><td>${esc(usd(c.troughPrice))}<br><small>${esc(fmtM(c.troughT))}</small></td><td>${c.troughDays}${c.troughConfirmed ? '' : '?'}</td><td>${esc(pct(c.drop, 0))}</td></tr>`).join('') +
    `<tr><td colspan="6" class="muted" style="white-space:normal;font-size:13px">* notowania od sierpnia 2017. Znak zapytania: bieżący cykl, wartość jeszcze niepotwierdzona.</td></tr>`;
  const cyc = S.a.spec.cycles;
  $('short').innerHTML = cyc.map(c => {
    const W = 300, Hh = 70, n = Math.round(c.period * 1.5), ph = Math.acos(Math.max(-1, Math.min(1, c.position))) * (c.rising ? -1 : 1);
    let d = ''; for (let i = 0; i <= 60; i++) { const x = (i / 60) * W, ang = ph + ((i / 60) * n - n / 3) / c.period * 2 * Math.PI; d += `${i ? 'L' : 'M'}${x.toFixed(1)},${(Hh / 2 - Math.cos(ang) * (Hh / 2 - 6)).toFixed(1)}`; }
    const nowX = W / 3;
    const ph0 = Hh / 2 - Math.cos(ph) * (Hh / 2 - 6);
    return `<div class="cyc"><h3>Fala ${c.period}-dniowa</h3>
      <svg class="wave" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="var(--acc)" stroke-width="3" vector-effect="non-scaling-stroke"/><circle cx="${nowX}" cy="${ph0}" r="5" fill="var(--ink)"/></svg>
      <p>${c.rising ? 'Faza wzrostowa' : 'Faza spadkowa'}. Najbliższy szczyt za ok. <b>${c.toPeak} dni</b> (${esc(fmtD(Date.now() + c.toPeak * DAY))}), dołek za ok. <b>${c.toTrough} dni</b> (${esc(fmtD(Date.now() + c.toTrough * DAY))}). Typowy ruch ${Math.round(c.swing * 100)}%, siła fali ${Math.round(c.strength * 100)}% ${c.strength < 0.25 ? '(słaba, sygnał pomijany)' : ''}.</p></div>`;
  }).join('') + '<p class="fine">Kropka to dziś. Fale krótkie bywają nietrwałe: aplikacja przelicza je przy każdym odświeżeniu.</p>';
  const ms = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'], cur = new Date().getMonth();
  const mx = Math.max(...S.a.seas.months.map(m => Math.abs(m.avg))) || 1;
  $('season').innerHTML = S.a.seas.months.map((m, i) => {
    const w = (Math.abs(m.avg) / mx) * 50;
    return `<div class="bar ${i === cur ? 'cur' : ''}"><span>${ms[i]}</span><span class="tr"><i class="${m.avg < 0 ? 'n' : ''}" style="${m.avg < 0 ? `left:${50 - w}%` : 'left:50%'};width:${w}%"></i></span><span>${esc(pct(m.avg, 0))}</span></div>`;
  }).join('');
}

function renderEvents() {
  const now = Date.now();
  const ev = allEvents().filter(e => e.t > now - 3 * 3600e3).slice(0, 30);
  $('events').innerHTML = ev.map(e => {
    const d = new Date(e.t), days = Math.ceil((e.t - now) / DAY);
    return `<li class="imp${e.impact}"><span class="d">${d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', timeZone: 'Europe/Warsaw' })}<small>${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Warsaw' })}</small></span>
      <div><b>${esc(e.name)}</b><p>${esc(e.desc)} ${e.t < now ? 'Trwa lub właśnie było.' : days <= 1 ? 'Dziś lub jutro.' : `Za ${days} dni.`} Wpływ: ${e.impact >= 3 ? 'wysoki' : 'średni'}.</p>${e.own ? `<button class="x" data-del="${esc(e.id)}">Usuń</button>` : ''}</div></li>`;
  }).join('');
  $('evSources').innerHTML = 'Źródła terminów: ' + SOURCES.map(s => `<a href="${s.url}" rel="noopener">${esc(s.name)}</a>`).join(', ') + '. Terminy mogą się zmienić, sprawdzaj komunikaty.';
}

function renderPortfolio() {
  const a = S.a, eth = parseFloat(S.settings.hEth) || 0, cash = parseFloat(S.settings.hUsd) || 0;
  const val = eth * a.price + cash, cur = val ? (eth * a.price) / val : 0, delta = a.targetAlloc * val - eth * a.price;
  let h;
  if (!val) h = '<p>Wpisz, ile masz ETH i gotówki, a podpowiem, co zrobić.</p>';
  else if (Math.abs(delta) < val * 0.05) h = `<h3>Bez zmian</h3><p>Masz ${Math.round(cur * 100)}% w ETH, a cel to ${Math.round(a.targetAlloc * 100)}%. Różnica jest za mała, by opłacała się prowizja.</p>`;
  else if (delta > 0) h = `<h3 class="buy">Kup ETH za ${esc(usd(delta))}</h3><p>To ok. ${(delta / a.price).toLocaleString('pl-PL', { maximumFractionDigits: 4 })} ETH. Udział ETH wzrośnie z ${Math.round(cur * 100)}% do ${Math.round(a.targetAlloc * 100)}%. Możesz rozłożyć zakup na kilka dni.</p>`;
  else h = `<h3 class="sell">Sprzedaj ${(-delta / a.price).toLocaleString('pl-PL', { maximumFractionDigits: 4 })} ETH</h3><p>To ok. ${esc(usd(-delta))}. Udział ETH spadnie z ${Math.round(cur * 100)}% do ${Math.round(a.targetAlloc * 100)}%. Gotówkę zachowaj na odkup przy sygnale „Kupuj”: tak działa procent składany.</p>`;
  if (val && a.soon.length) h += `<p><b>Uwaga:</b> ${esc(a.soon[0].name)} ${esc(plTime(a.soon[0].t))}. Lepiej poczekać z transakcją na publikację.</p>`;
  $('advice').innerHTML = h + `<p class="muted">Wartość portfela: ${esc(usd(val))}.</p>`;
  const b = S.bt;
  if (b) {
    const rows = [['Strategia sygnału', b.strategy], ['Kup i trzymaj', b.hodl], ['Zakupy co miesiąc', b.dca]];
    const mx = Math.max(...rows.map(r => r[1].final));
    $('bt').innerHTML = `<p>Od ${esc(fmtD(b.from))} do dziś (${b.years.toFixed(1).replace('.', ',')} roku), start z ${esc(usd(b.start))}:</p><div class="cmp">` +
      rows.map(([n, r]) => `<div><b>${n}</b><span><i style="width:${(r.final / mx) * 100}%"></i>${esc(usd(r.final))}, rocznie ${esc(pct(r.cagr, 0))}${r.mdd != null ? `, największy spadek ${esc(pct(r.mdd, 0))}` : ''}</span></div>`).join('') +
      `</div><p class="muted">${b.trades} transakcji, prowizje ${esc(usd(b.feesPaid))}. „Zakupy co miesiąc” to te same $1000 wpłacane w równych ratach. Test pomija fale krótkie i nie gwarantuje przyszłych wyników.</p>`;
  }
}

function renderLog() {
  const log = store.get(K.log, []);
  $('log').innerHTML = log.length ? log.slice(0, 30).map(l => `<li><b>${esc(l.title)}</b> ${esc(l.body)}<small>${esc(new Date(l.at).toLocaleString('pl-PL'))}</small></li>`).join('') : '<li class="muted">Jeszcze nic.</li>';
}

// ---------- ostrzeżenia ----------
async function checkAlerts() {
  const a = S.a, prev = store.get(K.prev, {});
  const sent = store.get(K.sent, {});
  const st = S.settings;
  const list = [...swingAlerts(S.sw, a.price, venue(st.venue).fee, prev.swIn, st.mine), ...trend50Alerts(S.t50, prev.t50, st.mine), ...alertsFor(a, Date.now(), prev)].filter(x =>
    !sent[x.key] && (x.key.startsWith('t50') ? st.aT50 : x.key.startsWith('sw') ? st.aSwing : x.key.startsWith('sig') ? st.aSig : /^(trough|peak)/.test(x.key) ? st.aCyc : x.key.startsWith('ev') ? st.aEv : st.aMove));
  store.set(K.prev, { label: a.label, score: a.score, swIn: S.sw.inPos, t50: S.t50.above });
  if (!prev.label) return; // pierwsze uruchomienie: tylko zapamiętaj stan
  for (const x of list) {
    sent[x.key] = Date.now();
    const log = store.get(K.log, []); log.unshift({ title: x.title, body: x.body, at: Date.now() }); store.set(K.log, log.slice(0, 100));
    await notify(x.title, x.body);
  }
  for (const k in sent) if (Date.now() - sent[k] > 60 * DAY) delete sent[k];
  store.set(K.sent, sent);
  if (list.length) renderLog();
}

async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: 'icon-192.png', badge: 'icon-192.png', tag: title });
    else new Notification(title, { body, icon: 'icon-192.png' });
  } catch (e) { console.warn(e); }
}

function notifState() {
  const p = 'Notification' in window ? Notification.permission : 'brak';
  $('notifState').textContent = p === 'granted' ? 'Powiadomienia włączone.' : p === 'denied' ? 'Zablokowane w ustawieniach przeglądarki.' : p === 'brak' ? 'Ta przeglądarka nie obsługuje powiadomień. Na iPhonie dodaj aplikację do ekranu początkowego.' : 'Jeszcze nie włączone.';
}

// ---------- zdarzenia interfejsu ----------
function route() {
  const id = (location.hash || '#sygnal').slice(1);
  const v = document.getElementById(id)?.classList.contains('view') ? id : 'sygnal';
  for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== v;
  for (const a of document.querySelectorAll('.tabs a')) a.classList.toggle('on', a.getAttribute('href') === '#' + v);
  if (v === 'sygnal') drawChart();
  scrollTo(0, 0);
}
addEventListener('hashchange', route);

for (const b of document.querySelectorAll('.ranges button')) b.addEventListener('click', () => {
  S.range = +b.dataset.r;
  for (const x of document.querySelectorAll('.ranges button')) x.classList.toggle('on', x === b);
  drawChart();
});
$('refresh').addEventListener('click', () => { setStatus('Odświeżam…'); refresh(true); });

const saveSet = () => store.set(K.set, S.settings);
for (const id of ['hEth', 'hUsd', 'ntfyTopic']) {
  const key = id === 'ntfyTopic' ? 'ntfy' : id;
  $(id).value = S.settings[key];
  $(id).addEventListener('input', () => { S.settings[key] = $(id).value.trim(); saveSet(); if (S.a && id !== 'ntfyTopic') renderPortfolio(); });
}
$('swing').addEventListener('click', e => {
  const b = e.target.closest('[data-mine]');
  if (!b) return;
  S.settings.mine = b.dataset.mine === 'true'; saveSet(); renderSwing();
});
$('venue').innerHTML = VENUES.map(v => `<option value="${v.key}">${esc(v.name)}</option>`).join('');
$('venue').value = S.settings.venue;
$('venue').addEventListener('change', () => { S.settings.venue = $('venue').value; saveSet(); if (S.a) compute(); });
for (const id of ['aSwing', 'aT50', 'aSig', 'aCyc', 'aEv', 'aMove']) {
  $(id).checked = S.settings[id];
  $(id).addEventListener('change', () => { S.settings[id] = $(id).checked; saveSet(); });
}
$('notifBtn').addEventListener('click', async () => {
  if (!('Notification' in window)) return notifState();
  const p = await Notification.requestPermission();
  notifState();
  if (p === 'granted') notify('Powiadomienia ETH włączone', S.a ? `Aktualna sugestia: ${S.a.label}, cena ${usd(S.a.price)}.` : 'Dam znać o sygnałach i ważnych danych.');
});
$('ntfyTest').addEventListener('click', async () => {
  const topic = S.settings.ntfy;
  if (!/^[\w-]{6,64}$/.test(topic)) { $('ntfyState').textContent = 'Temat: 6 do 64 znaków, litery, cyfry, - lub _. Wymyśl trudny do zgadnięcia.'; return; }
  try {
    const r = await fetch('https://ntfy.sh/', { method: 'POST', body: JSON.stringify({ topic, title: 'Test powiadomień ETH', message: S.a ? `Sugestia: ${S.a.label}, cena ${usd(S.a.price)}.` : 'Działa!', tags: ['white_check_mark'] }) });
    $('ntfyState').textContent = r.ok ? 'Wysłano. Sprawdź aplikację ntfy.' : `Błąd ${r.status}.`;
  } catch { $('ntfyState').textContent = 'Nie udało się wysłać. Sprawdź internet.'; }
});
$('evForm').addEventListener('submit', e => {
  e.preventDefault();
  const t = new Date($('evWhen').value).getTime();
  if (!t) return;
  const ev = store.get(K.ev, []);
  ev.push({ id: 'own-' + t + '-' + ev.length, t, name: $('evName').value.trim() });
  store.set(K.ev, ev);
  $('evForm').reset();
  compute();
});
$('events').addEventListener('click', e => {
  const id = e.target.dataset?.del;
  if (!id) return;
  store.set(K.ev, store.get(K.ev, []).filter(x => x.id !== id));
  compute();
});
const ro = new ResizeObserver(() => { drawChart(); drawSwingChart(); });
ro.observe($('chart'));
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
notifState();
route();
if (S.candles.length) { try { compute(); } catch (e) { console.warn(e); } }
refresh(true);
setInterval(() => refresh(false), 60e3);
setInterval(() => refresh(true), 15 * 60e3);
void LABELS;
}
