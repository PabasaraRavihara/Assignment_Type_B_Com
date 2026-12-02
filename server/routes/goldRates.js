const express = require('express');
const router = express.Router();
const GoldRate = require('../models/GoldRate');
const { ensureDbConnected } = require('../db');
const { getMarketRate } = require('../utils/marketRate');

// GET /api/gold-rates/market -> today's Sea Street rate { sov24K, sov22K, asOf, fetchedAt }
router.get('/market', async (req, res) => {
  try {
    res.json(await getMarketRate());
  } catch (error) {
    res.status(502).json({ message: 'Could not read the market rate', error: error.message });
  }
});

// GET /api/gold-rates -> { data: {...rates} | null }
router.get('/', async (req, res) => {
  try {
    const ok = await ensureDbConnected();
    if (!ok) return res.status(503).json({ message: 'Database not connected', data: null });
    const doc = await GoldRate.findOne({ key: 'current' }).lean();
    res.json({ data: doc ? doc.data : null, updatedAt: doc ? doc.updatedAt : null });
  } catch (error) {
    res.status(500).json({ message: 'Error reading gold rates', error: error.message });
  }
});

// PUT /api/gold-rates  body: { data: {...rates} }
router.put('/', async (req, res) => {
  try {
    const data = req.body && req.body.data;
    const s24 = data && data.rates && data.rates['Gold 24K'] && data.rates['Gold 24K'].perSovereign;
    if (!s24 || s24 < 50000 || s24 > 2000000) {
      return res.status(400).json({ message: 'Invalid 24K sovereign rate' });
    }
    const ok = await ensureDbConnected();
    if (!ok) return res.status(503).json({ message: 'Database not connected' });
    const doc = await GoldRate.findOneAndUpdate(
      { key: 'current' },
      { key: 'current', data },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    res.json({ data: doc.data, updatedAt: doc.updatedAt });
  } catch (error) {
    res.status(500).json({ message: 'Error saving gold rates', error: error.message });
  }
});

module.exports = router;
