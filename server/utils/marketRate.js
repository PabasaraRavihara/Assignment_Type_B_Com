// Reads today's Colombo Sea Street gold rate (per SOVEREIGN = 8 g) from a public rate page.
// NOTE: although the page says "/g", these figures are per sovereign (8 g).
// Change the source with GOLD_RATE_SOURCE_URL / GOLD_RATE_HISTORY_URL environment variables.
const https = require('https');

const HOME_URL = process.env.GOLD_RATE_SOURCE_URL || 'https://devijewellers.lk/';
const HISTORY_URL = process.env.GOLD_RATE_HISTORY_URL || 'https://devijewellers.lk/gold-rate/';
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

/** Pure parser (exported for testing). Returns { sov24K, sov22K } or throws. */
const parseRates = (html) => {
  const text = toText(html);
  const m22 = text.match(/Gold\s*\(?\s*22\s*KT?\s*\)?\s*-?\s*([\d,]+(?:\.\d+)?)\s*LKR/i);
  const m24 = text.match(/Gold\s*\(?\s*24\s*KT?\s*\)?\s*-?\s*([\d,]+(?:\.\d+)?)\s*LKR/i);
  if (!m22 || !m24) throw new Error('Rate text not found on the page (layout may have changed)');
  const sov22K = num(m22[1]);
  const sov24K = num(m24[1]);
  if (!(sov24K >= 100000 && sov24K <= 1500000)) throw new Error(`24K value out of range: ${sov24K}`);
  const ratio = sov22K / sov24K;
  if (!(ratio >= 0.88 && ratio <= 0.95)) throw new Error(`22K/24K ratio looks wrong: ${ratio.toFixed(3)}`);
  return { sov24K, sov22K };
};

/** Newest date in the page's history table, e.g. "Nov 30, 2026" -> "2026-11-30" (best effort). */
const parseLatestDate = (html) => {
  const text = toText(html);
  const m = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),\s+(\d{4})\b/);
  if (!m) return null;
  const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(m[1]) + 1;
  return `${m[3]}-${String(mon).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
};

const getMarketRate = async () => {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;

  if (lastFail && Date.now() - lastFail.at < FAIL_BACKOFF_MS) {
    if (cache) return { ...cache.value, stale: true };
    throw new Error(lastFail.error);
  }

  try {
    const home = await getText(HOME_URL);
    const { sov24K, sov22K } = parseRates(home);
    let asOf = null;
    try { asOf = parseLatestDate(await getText(HISTORY_URL)); } catch (e) { /* optional */ }
    const value = { sov24K, sov22K, asOf, fetchedAt: new Date().toISOString() };
    cache = { at: Date.now(), value };
    lastFail = null;
    return value;
  } catch (e) {
    lastFail = { at: Date.now(), error: e.message };
    if (cache) return { ...cache.value, stale: true };
    throw e;
  }
};

module.exports = { getMarketRate, parseRates, parseLatestDate };
