// Ashadi Jewellers — Daily Bullion & Metal Pricing Engine
//
// HOW THE RATE WORKS (v6)
//  * The rate is read automatically from a public Sea Street rate page by the
//    server and saved on the SERVER, so every device / browser shows the same number.
//  * A rate typed by hand TODAY (Gold Rate modal) wins over the automatic rate for that day.
//    From the next day the automatic market rate takes over again.
//  * If the rate page cannot be read, the last saved rate is kept (nothing is guessed), and an
//    "old rate" warning shows if it was set on an earlier day.
//  * The live XAU/USD feed is only an ESTIMATE; it is no longer used automatically.
import { useEffect, useState } from 'react';
import api from '../api';

export const DEFAULT_24K_SOVEREIGN = 345000;

const STORAGE_KEY = 'ashadi_daily_gold_rates_v6';
const CHANGE_EVENT = 'ashadi:gold-rates-changed';
const TROY_OZ_TO_GRAMS = 31.1034768;
// Colombo Sea Street spread over live XAU/USD x USD/LKR (estimate only)
const COLOMBO_BULLION_MULTIPLIER = 1.108;

const todayStrNow = () => new Date().toLocaleDateString('en-CA');
const timeNow = () => new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

/** Build the full rate table from a 24K per-sovereign (8g) price. */
export function buildRatesData(sov24K, opts = {}) {
  const s24 = Math.round(parseFloat(sov24K) || DEFAULT_24K_SOVEREIGN);
  const sov22K = Math.round(parseFloat(opts.sov22K) || s24 * (22 / 24));
  const gram18K = parseFloat(opts.gram18K) || parseFloat(((s24 * (18 / 24)) / 8).toFixed(2));
  const gram14K = parseFloat(((s24 * (14 / 24)) / 8).toFixed(2));
  return {
    currency: 'LKR',
    date: opts.date || todayStrNow(),
    updatedAt: opts.updatedAt || timeNow(),
    isAutoMarketFeed: !!opts.isDefault,
    manualOverrideDate: opts.isDefault || opts.source === 'market' ? null : (opts.date || todayStrNow()),
    source: opts.source || (opts.isDefault ? 'default' : 'manual'), // 'market' | 'manual' | 'default'
    sourceAsOf: opts.sourceAsOf || null,
    spotUsd: opts.spotUsd || 4050,
    usdToLkr: opts.usdToLkr || 300,
    rates: {
      'Gold 24K': { purity: '99.9% (Pure Bullion Benchmark)', perSovereign: s24, perGram: parseFloat((s24 / 8).toFixed(2)), hallmark: '999', color: '#fef08a' },
      'Gold 22K': { purity: '91.6% (Standard Sovereign)', perSovereign: sov22K, perGram: parseFloat((sov22K / 8).toFixed(2)), hallmark: '916', color: '#fbbf24', isFactoryStandard: true },
      'Gold 18K': { purity: '75.0% (Diamond & Gemstone Setting)', perSovereign: Math.round(gram18K * 8), perGram: gram18K, hallmark: '750', color: '#f59e0b' },
      'Gold 14K': { purity: '58.5% (Lightweight Export)', perSovereign: Math.round(gram14K * 8), perGram: gram14K, hallmark: '585', color: '#d97706' },
      'Platinum 950': { purity: '95.0% Pure Platinum', perSovereign: null, perGram: opts.platinumPerGram || 18500, hallmark: 'Pt950', color: '#e2e8f0' },
      'Silver 925': { purity: '92.5% Sterling Silver', perSovereign: null, perGram: opts.silverPerGram || 520, hallmark: '925', color: '#94a3b8' }
    }
  };
}

// Used only when nobody has ever saved a rate (24K = 345,000)
export const DEFAULT_GOLD_RATES = buildRatesData(DEFAULT_24K_SOVEREIGN, { isDefault: true });

const isValid = (d) => {
  const s = d?.rates?.['Gold 24K']?.perSovereign;
  return typeof s === 'number' && s >= 50000 && s <= 2000000;
};

const clone = (o) => JSON.parse(JSON.stringify(o));
let cache = null;

const readLocal = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isValid(parsed)) return parsed;
    }
  } catch (e) { /* ignore */ }
  return null;
};

const announce = () => {
  try { window.dispatchEvent(new Event(CHANGE_EVENT)); } catch (e) { /* ignore */ }
};

/** Current rate (synchronous). Never changes by itself. */
export function getDailyGoldRates() {
  if (!cache) cache = readLocal() || clone(DEFAULT_GOLD_RATES);
  return cache;
}

/** 'auto' | 'manual-today' | 'manual-old' | 'default' */
export function getRateStatus(data = getDailyGoldRates()) {
  if (data.source === 'market') return data.date === todayStrNow() ? 'auto' : 'auto-old';
  if (data.isAutoMarketFeed) return 'default';
  return data.date === todayStrNow() ? 'manual-today' : 'manual-old';
}

/**
 * Save a rate: updates this device immediately and pushes it to the server so all devices get it.
 * Returns true if the server accepted it.
 */
export async function saveDailyGoldRates(ratesData, { skipRemote = false } = {}) {
  cache = ratesData;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ratesData)); } catch (e) { /* ignore */ }
  announce();
  if (skipRemote || ratesData.isAutoMarketFeed) return true;
  try {
    await api.put('/gold-rates', { data: ratesData });
    return true;
  } catch (e) {
    console.warn('Could not save gold rate to server (kept on this device only):', e?.message);
    return false;
  }
}

/** Pull the shared rate from the server (call on app start + every few minutes). */
export async function loadSharedGoldRates() {
  try {
    const res = await api.get('/gold-rates');
    const remote = res?.data?.data;
    if (isValid(remote)) {
      const current = getDailyGoldRates();
      if (JSON.stringify(current) !== JSON.stringify(remote)) {
        await saveDailyGoldRates(remote, { skipRemote: true });
      }
      return remote;
    }
    // Server has nothing yet: upload a rate that was typed on this device earlier
    const local = readLocal();
    if (local && !local.isAutoMarketFeed) await saveDailyGoldRates(local);
  } catch (e) {
    console.warn('Shared gold rate unavailable, using this device\'s copy:', e?.message);
  }
  return getDailyGoldRates();
}

/** React hook: re-renders whenever the rate changes (this tab, other tab, or server sync). */
export function useGoldRates() {
  const [rates, setRates] = useState(() => getDailyGoldRates());
  useEffect(() => {
    const onChange = () => setRates(getDailyGoldRates());
    const onStorage = (e) => {
      if (e.key && e.key !== STORAGE_KEY) return;
      cache = readLocal() || cache;
      onChange();
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return rates;
}

// ---------- Automatic Sea Street market rate (via our server) ----------
const isManualRate = (d) => !d.isAutoMarketFeed && d.source !== 'market';

/**
 * Reads today's Sea Street market rate (through the server) and saves it for all devices.
 * - Skips if a rate was typed by hand today (unless force = true).
 * - Never throws; if the site can't be read the current rate stays as it is.
 * Returns { ok, rates, message }.
 */
export async function syncMarketRate({ force = false } = {}) {
  const current = getDailyGoldRates();
  const today = todayStrNow();
  if (!force && isManualRate(current) && current.date === today) {
    return { ok: true, rates: current, message: 'Manual rate for today is active.' };
  }
  try {
    const res = await api.get('/gold-rates/market');
    const m = res?.data;
    if (!m || !(m.sov24K >= 100000)) throw new Error('bad response');
    const unchanged =
      current.source === 'market' &&
      current.date === today &&
      current.rates['Gold 24K'].perSovereign === m.sov24K &&
      current.rates['Gold 22K'].perSovereign === m.sov22K;
    if (unchanged) return { ok: true, rates: current, message: 'Already up to date.' };
    const updated = buildRatesData(m.sov24K, {
      sov22K: m.sov22K,
      source: 'market',
      sourceAsOf: m.asOf || null,
      spotUsd: current.spotUsd,
      usdToLkr: current.usdToLkr,
      platinumPerGram: current.rates['Platinum 950']?.perGram,
      silverPerGram: current.rates['Silver 925']?.perGram
    });
    await saveDailyGoldRates(updated);
    return { ok: true, rates: updated, message: 'Updated from the Sea Street market rate.' };
  } catch (e) {
    console.warn('Market rate not available, keeping the current rate:', e?.message);
    return { ok: false, rates: current, message: 'Could not read the market rate right now. The current rate is kept.' };
  }
}

// ---------- Live market ESTIMATE (never saved automatically) ----------
async function fetchLiveSpotXauUsd() {
  try {
    const res = await fetch('https://data-asg.goldprice.org/dbXRates/USD', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const p = data?.items?.[0]?.xauPrice;
      if (p && !isNaN(p)) return parseFloat(p);
    }
  } catch (e) { /* ignore */ }
  try {
    const res = await fetch('https://api.gold-api.com/price/XAU', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.price && !isNaN(data.price)) return parseFloat(data.price);
    }
  } catch (e) { /* ignore */ }
  return null;
}

async function fetchLiveUsdToLkr() {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.rates?.LKR && !isNaN(data.rates.LKR)) return parseFloat(data.rates.LKR);
    }
  } catch (e) { /* ignore */ }
  return null;
}

/**
 * Returns an ESTIMATED rate table from live XAU/USD x USD/LKR. It does NOT save anything.
 * Returns null if the feeds are unreachable.
 */
export async function fetchLiveGoldRates() {
  const [spot, lkr] = await Promise.all([fetchLiveSpotXauUsd(), fetchLiveUsdToLkr()]);
  if (!spot || !lkr) return null;
  const raw = (spot / TROY_OZ_TO_GRAMS) * 8 * lkr * COLOMBO_BULLION_MULTIPLIER;
  const sov24K = Math.round(raw / 500) * 500;
  return buildRatesData(sov24K, { spotUsd: Math.round(spot), usdToLkr: parseFloat(lkr.toFixed(2)) });
}

export function calculateGoldValue(grams, metalPurity = 'Gold 22K', currentRates = null) {
  const data = currentRates || getDailyGoldRates();
  const metalKey = Object.keys(data.rates).find(k => k.toLowerCase() === metalPurity.toLowerCase()) || 'Gold 22K';
  const rateInfo = data.rates[metalKey] || data.rates['Gold 22K'];
  const totalValue = (parseFloat(grams) || 0) * (rateInfo.perGram || 0);
  return {
    grams: parseFloat(grams) || 0,
    metal: metalKey,
    perGramRate: rateInfo.perGram,
    perSovereignRate: rateInfo.perSovereign,
    totalValueRs: Math.round(totalValue)
  };
}

export function formatLKR(amount) {
  if (amount === null || amount === undefined || isNaN(amount)) return 'Rs. 0';
  return `Rs. ${Number(amount).toLocaleString('en-LK', { maximumFractionDigits: 0 })}`;
}
