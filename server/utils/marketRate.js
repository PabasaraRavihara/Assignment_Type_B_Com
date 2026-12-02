const https = require('https');

const HOME_URL = process.env.GOLD_RATE_SOURCE_URL || 'https://devijewellers.lk/';
const HISTORY_URL = process.env.GOLD_RATE_HISTORY_URL || 'https://devijewellers.lk/gold-rate/';
const CACHE_MS = 10 * 60 * 1000;
const FAIL_BACKOFF_MS = 2 * 60 * 1000;

let cache = null;      // { at, value }  last good value
let lastFail = null;   // { at, error }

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
    const req = https.get(
      url,
      { headers: BROWSER_HEADERS, timeout: 8000 },
      (res) => {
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
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });

// ... toText, num, parseRates, parseLatestDate: UNCHANGED ...

const getMarketRate = async () => {
  // 1. Fresh cache
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;

  // 2. Recently failed -> don't hammer the site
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
    if (cache) return { ...cache.value, stale: true }; // serve last good rate
    throw e;
  }
};

module.exports = { getMarketRate, parseRates, parseLatestDate };
