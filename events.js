// Kalendarz danych makro z USA, które najmocniej ruszają kursem ETH.
// Źródła: federalreserve.gov (FOMC), bls.gov (CPI, Employment Situation), stan na 20.12.2026.
// Godziny podane czasem nowojorskim; przeliczane na UTC z uwzględnieniem zmiany czasu.

const FOMC = ['2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-10-27', '2027-11-17'];
const FOMC_SEP = new Set(['2027-03-17', '2027-06-09', '2027-09-15', '2027-11-17']);
const CPI = [
  ['2027-01-13', 'grudzień 2026'], ['2027-02-11', 'styczeń'], ['2027-03-10', 'luty'], ['2027-04-13', 'marzec'],
  ['2027-05-12', 'kwiecień'], ['2027-06-10', 'maj'], ['2027-07-14', 'czerwiec'], ['2027-08-11', 'lipiec'],
  ['2027-09-14', 'sierpień'], ['2027-10-14', 'wrzesień'], ['2027-11-10', 'październik'], ['2027-12-10', 'listopad'],
];
const NFP = [
  ['2027-01-08', 'grudzień 2026'], ['2027-02-05', 'styczeń'], ['2027-03-05', 'luty'], ['2027-04-02', 'marzec'],
  ['2027-05-07', 'kwiecień'], ['2027-06-04', 'maj'], ['2027-07-02', 'czerwiec'], ['2027-08-06', 'lipiec'],
  ['2027-09-03', 'sierpień'], ['2027-10-08', 'wrzesień'], ['2027-11-05', 'październik'], ['2027-12-03', 'listopad'],
];

function nyOffsetMin(t) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return (asUtc - t) / 60000;
}

export function nyTime(date, hh, mm) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  return guess - nyOffsetMin(guess) * 60000;
}

export const SOURCES = [
  { name: 'Kalendarz FOMC (Fed)', url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' },
  { name: 'Harmonogram CPI (BLS)', url: 'https://www.bls.gov/schedule/news_release/cpi.htm' },
  { name: 'Harmonogram raportu o zatrudnieniu (BLS)', url: 'https://www.bls.gov/schedule/news_release/empSit.htm' },
];

export function macroEvents() {
  const ev = [];
  for (const d of FOMC) ev.push({
    id: 'fomc-' + d, t: nyTime(d, 14, 0), impact: 3, kind: 'FOMC',
    name: FOMC_SEP.has(d) ? 'Decyzja Fed o stopach + prognozy' : 'Decyzja Fed o stopach procentowych',
    desc: 'Decyzja FOMC i konferencja prezesa Fed (30 min później).',
  });
  for (const [d, m] of CPI) ev.push({
    id: 'cpi-' + d, t: nyTime(d, 8, 30), impact: 3, kind: 'CPI',
    name: `Inflacja CPI w USA (${m})`, desc: 'Odczyt inflacji konsumenckiej; wyższa od oczekiwań zwykle szkodzi kryptowalutom.',
  });
  for (const [d, m] of NFP) ev.push({
    id: 'nfp-' + d, t: nyTime(d, 8, 30), impact: 2, kind: 'NFP',
    name: `Raport z rynku pracy USA (${m})`, desc: 'Zatrudnienie poza rolnictwem (NFP) i stopa bezrobocia.',
  });
  return ev.sort((a, b) => a.t - b.t);
}
