// Automat ostrzeżeń w tle: liczy tę samą analizę co aplikacja i wysyła nowe ostrzeżenia do ntfy.
// Uruchamiany co 30 minut przez GitHub Actions (.github/workflows/alerts.yml).
// Wymaga zmiennej NTFY_TOPIC (sekret repozytorium). Stan (wysłane klucze) w alerts/state.json.
import { readFile, writeFile } from 'node:fs/promises';
import { analyze, alertsFor, usd, swingState, swingAlerts, venue, trend50State, trend50Alerts } from '../analysis.js';
import { fetchDaily, fetchTicker } from '../data.js';
import { macroEvents } from '../events.js';

const topic = process.env.NTFY_TOPIC;
const dry = process.argv.includes('--dry');
const test = process.argv.includes('--test') || process.env.ALERT_TEST === 'true';
const statePath = new URL('./state.json', import.meta.url);
const state = JSON.parse(await readFile(statePath, 'utf8').catch(() => '{}'));
state.sent ??= {};

const { candles, source } = await fetchDaily();
const tk = await fetchTicker().catch(() => null);
if (tk) { const l = candles.at(-1); l.c = tk.price; }
const a = analyze(candles, macroEvents(), Date.now());
a.change24 = tk?.change24 ?? null;
const fee = venue(process.env.VENUE || 'revx').fee;
const sw = swingState(candles, fee);
// Czy użytkowniczka ma teraz ETH (alerts/position.json: {"mam_eth": true|false}); brak pliku = komunikaty dla obu przypadków.
const pos = JSON.parse(await readFile(new URL('./position.json', import.meta.url), 'utf8').catch(() => '{}'));
const mine = typeof pos.mam_eth === 'boolean' ? pos.mam_eth : null;
const t50 = trend50State(candles);
const list = [...swingAlerts(sw, a.price, fee, state.prev?.swIn, mine), ...trend50Alerts(t50, state.prev?.t50, mine), ...alertsFor(a, Date.now(), state.prev || {})].filter(x => !state.sent[x.key]);
console.log(`${source}: ${usd(a.price)}, sygnał ${a.label} (${a.score}), krótki termin: ${sw.inPos ? 'w ETH' : 'poza rynkiem'} (kup > ${usd(sw.buyAbove)}, sprzedaj < ${usd(sw.sellBelow)}), trend 50: ${t50.above ? 'nad' : 'pod'} średnią ${usd(t50.ma)}, alertów: ${list.length}`);

// Raz w tygodniu (poniedziałek rano) krótkie podsumowanie.
const now = new Date();
const weekKey = `weekly-${now.toISOString().slice(0, 10)}`;
if (now.getUTCDay() === 1 && now.getUTCHours() === 7 && !state.sent[weekKey]) {
  const ev = a.upcoming.filter(e => e.t - Date.now() < 7 * 864e5).map(e => e.name).join(', ') || 'brak';
  list.push({ key: weekKey, prio: 2, tags: 'calendar', title: `Tydzień ETH: ${a.label}`,
    body: `Krótki termin: ${sw.inPos ? 'trzymaj ETH' : 'poza rynkiem'}. Długi: cena ${usd(a.price)}, wynik ${a.score}, cel ${Math.round(a.targetAlloc * 100)}% w ETH. Faza: ${a.phase.phase}. W tym tygodniu: ${ev}.` });
}

if (test) list.push({ key: 'test-' + Date.now(), prio: 3, tags: 'white_check_mark', title: 'Test powiadomień ETH',
  body: `Działa! Cena ${usd(a.price)}, sugestia: ${a.label}. Tu będą przychodzić ostrzeżenia.` });

for (const x of list) {
  console.log('→', x.title, '|', x.body);
  if (!dry && topic) {
    const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title: x.title, message: x.body, priority: x.prio, tags: [x.tags] }) });
    if (!r.ok) { console.error('ntfy', r.status, await r.text()); process.exitCode = 1; continue; }
  }
  state.sent[x.key] = Date.now();
}
for (const k in state.sent) if (Date.now() - state.sent[k] > 60 * 864e5) delete state.sent[k];
state.prev = { label: a.label, swIn: sw.inPos, t50: t50.above }; // tylko etykieta, by nie zapisywać stanu co 30 min
if (!dry) await writeFile(statePath, JSON.stringify(state, null, 1) + '\n');
