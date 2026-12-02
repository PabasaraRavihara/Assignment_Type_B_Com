// Reads today's Colombo gold rate (per SOVEREIGN = 8 g) from public rate pages.
// Primary: devijewellers.lk (22K + 24K). Backup: voguejewellers.com (22K only, 24K is derived).
// NOTE: although the pages say "/g", these figures are per sovereign (8 g).
// Override sources with GOLD_RATE_SOURCE_URL / GOLD_RATE_HISTORY_URL / GOLD_RATE_BACKUP_URL.
const https = require('https');

const HOME_URL = process.env.GOLD_RATE_SOURCE_URL || 'https://devijewellers.lk/';
const HISTORY_URL = process.env.GOLD_RATE_HISTORY_URL || 'https://devijewellers.lk/gold-rate/';
const BACKUP_URL = process.env.GOLD_RATE_BACKUP_URL || 'https://www.voguejewellers.com/today-gold-rate/';
const CACHE_MS = 10 * 60 * 1000;
const FAIL_BACKOFF_MS = 2 * 60 * 1000;

let cache = null;    // { at, value }  last good value
let lastFail = null; // { at, error }

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
  Connection: 'close',
};

const getText = (url, redirects = 3) =>
  new Promise((resolve, reject) => {
    const req = https.get(url, { headers: BROWSER_HEADERS, timeout: 8000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(getText(new URL(res.headers.location, url).toString(), redirects - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 3e6) req.destroy(new Error('too large')); });
      res.on('end', () => resolve(body));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });

const toText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&ndash;|&#8211;|&mdash;|&#8212;/gi, '-')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ');

const num = (s) => parseFloat(String(s).replace(/,/g, ''));

const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const toIso = (y, monIdx, d) => `${y}-${String(monIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const checkRange = (sov22K, sov24K, label) => {
  if (!(sov24K >= 100000 && sov24K <= 1500000)) throw new Error(`${label}: 24K value out of range: ${sov24K}`);
  const ratio = sov22K / sov24K;
  if (!(ratio >= 0.88 && ratio <= 0.95)) throw new Error(`${label}: 22K/24K ratio looks wrong: ${ratio.toFixed(3)}`);
};

/** Devi parser (exported for testing). Returns { sov24K, sov22K } or throws. */
const parseRates = (html) => {
  const text = toText(html);
  const m22 = text.match(/Gold\s*\(?\s*22\s*KT?\s*\)?\s*-?\s*([\d,]+(?:\.\d+)?)\s*LKR/i);
  const m24 = text.match(/Gold\s*\(?\s*24\s*KT?\s*\)?\s*-?\s*([\d,]+(?:\.\d+)?)\s*LKR/i);
  if (!m22 || !m24) throw new Error('Rate text not found on the page (layout may have changed)');
  const sov22K = num(m22[1]);
  const sov24K = num(m24[1]);
  checkRange(sov22K, sov24K, 'Devi');
  return { sov24K, sov22K };
};

/**
 * Vogue parser (backup). The page only publishes 22K, so 24K is derived (22K * 999 / 916).
 * Uses the newest row of the dated history table, e.g. "01 December 2026 Rs.318,500.00".
 * Returns { sov24K, sov22K, asOf } or throws.
 */
const parseVogue = (html) => {
  const text = toText(html);
  const row = text.match(
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\s+Rs\.?\s*([\d,]+(?:\.\d+)?)/i
  );
  let sov22K;
  let asOf = null;
  if (row) {
    sov22K = num(row[4]);
    const mi = MONTHS.indexOf(row[2].slice(0, 3).toLowerCase());
    if (mi >= 0) asOf = toIso(row[3], mi, row[1]);
  } else {
    const top = text.match(/22\s*K\s*Gold[^R]{0,60}Rs\.?\s*([\d,]+(?:\.\d+)?)/i);
    if (!top) throw new Error('Vogue: rate text not found');
    sov22K = num(top[1]);
  }
  const sov24K = Math.round((sov22K * 999) / 916);
  checkRange(sov22K, sov24K, 'Vogue');
  return { sov24K, sov22K, asOf };
};

/** Newest date in Devi's history table, e.g. "Nov 30, 2026" -> "2026-11-30" (best effort). */
const parseLatestDate = (html) => {
  const text = toText(html);
  const m = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),\s+(\d{4})\b/);
  if (!m) return null;
  const mon = MONTHS.indexOf(m[1].toLowerCase());
  return toIso(m[3], mon, m[2]);
};

const fetchFromDevi = async () => {
  const { sov24K, sov22K } = parseRates(await getText(HOME_URL));
  let asOf = null;
  try { asOf = parseLatestDate(await getText(HISTORY_URL)); } catch (e) { /* optional */ }
  return { sov24K, sov22K, asOf, source: 'devi' };
};

const fetchFromVogue = async () => {
  const { sov24K, sov22K, asOf } = parseVogue(await getText(BACKUP_URL));
  return { sov24K, sov22K, asOf, source: 'vogue', derived24K: true };
};

const getMarketRate = async () => {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;

  if (lastFail && Date.now() - lastFail.at < FAIL_BACKOFF_MS) {
    if (cache) return { ...cache.value, stale: true };
    throw new Error(lastFail.error);
  }

  try {
    let data;
    try {
      data = await fetchFromDevi();
    } catch (e1) {
      try {
        data = await fetchFromVogue();
      } catch (e2) {
        throw new Error(`Devi: ${e1.message} | Vogue: ${e2.message}`);
      }
    }
    const value = { ...data, fetchedAt: new Date().toISOString() };
    cache = { at: Date.now(), value };
    lastFail = null;
    return value;
  } catch (e) {
    lastFail = { at: Date.now(), error: e.message };
    if (cache) return { ...cache.value, stale: true };
    throw e;
  }
};

module.exports = { getMarketRate, parseRates, parseVogue, parseLatestDate };
