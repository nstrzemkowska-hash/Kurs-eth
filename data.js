// Pobieranie kursów ETH/USD. Najpierw publiczne API Binance (ETHUSDT), zapasowo Coinbase (ETH-USD).
// Oba źródła zwracają dane bez klucza API i pozwalają na zapytania z przeglądarki.

const BINANCE = ['https://data-api.binance.vision', 'https://api.binance.com'];
const COINBASE = 'https://api.exchange.coinbase.com';
const START = Date.UTC(2017, 7, 17);
const DAY = 864e5;

async function getJson(url, ms = 12000) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return await r.json();
  } finally { clearTimeout(tm); }
}

async function binance(path) {
  let err;
  for (const h of BINANCE) {
    try { return await getJson(h + path); } catch (e) { err = e; }
  }
  throw err;
}

const fromBinance = k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });

// Świece dzienne od `since` (domyślnie od początku notowań). Ostatnia świeca to bieżący dzień.
export async function fetchDaily(since = START, onProgress) {
  try {
    const out = [];
    let s = since;
    for (;;) {
      const ks = await binance(`/api/v3/klines?symbol=ETHUSDT&interval=1d&startTime=${s}&limit=1000`);
      out.push(...ks.map(fromBinance));
      onProgress?.(out.length);
      if (ks.length < 1000) break;
      s = ks.at(-1)[0] + DAY;
    }
    return { candles: out, source: 'Binance ETH/USDT' };
  } catch (e) {
    const out = [];
    for (let s = since; s < Date.now(); s += 300 * DAY) {
      const e2 = Math.min(s + 299 * DAY, Date.now());
      const ks = await getJson(`${COINBASE}/products/ETH-USD/candles?granularity=86400&start=${new Date(s).toISOString()}&end=${new Date(e2).toISOString()}`);
      out.push(...ks.map(k => ({ t: k[0] * 1000, l: k[1], h: k[2], o: k[3], c: k[4], v: k[5] })));
      onProgress?.(out.length);
    }
    const seen = new Set();
    return { candles: out.filter(c => !seen.has(c.t) && seen.add(c.t)).sort((a, b) => a.t - b.t), source: 'Coinbase ETH/USD' };
  }
}

// Świece godzinowe z ostatnich `hours` godzin (wykres 7 dni).
export async function fetchHourly(hours = 168) {
  try {
    const ks = await binance(`/api/v3/klines?symbol=ETHUSDT&interval=1h&limit=${hours}`);
    return ks.map(fromBinance);
  } catch {
    const ks = await getJson(`${COINBASE}/products/ETH-USD/candles?granularity=3600&start=${new Date(Date.now() - hours * 3600e3).toISOString()}&end=${new Date().toISOString()}`);
    return ks.map(k => ({ t: k[0] * 1000, l: k[1], h: k[2], o: k[3], c: k[4], v: k[5] })).sort((a, b) => a.t - b.t);
  }
}

export async function fetchTicker() {
  try {
    const t = await binance('/api/v3/ticker/24hr?symbol=ETHUSDT');
    return { price: +t.lastPrice, change24: +t.priceChangePercent / 100, high: +t.highPrice, low: +t.lowPrice, source: 'Binance' };
  } catch {
    const s = await getJson(`${COINBASE}/products/ETH-USD/stats`);
    return { price: +s.last, change24: s.last / s.open - 1, high: +s.high, low: +s.low, source: 'Coinbase' };
  }
}

// Kurs USD/PLN do pokazania ceny w złotówkach: Binance (USDT/PLN), zapasowo tabela A NBP.
export async function fetchUsdPln() {
  try {
    return +(await binance('/api/v3/ticker/price?symbol=USDTPLN')).price;
  } catch {
    try { return (await getJson('https://api.nbp.pl/api/exchangerates/rates/a/usd/?format=json')).rates[0].mid; }
    catch { return null; }
  }
}
