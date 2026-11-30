const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Allocation = require('../models/Allocation');
const { getAllocations, setAllocations, saveAllocationsToDisk } = require('../data/allocationsStore');
const { ensureDbConnected } = require('../db');
const { computeHoldings, checkClearance } = require('../utils/goldLedger');

const load = async () => {
  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try { setAllocations(await Allocation.find().sort({ createdAt: -1 }).lean()); } catch (e) {}
  }
  return getAllocations();
};

// GET /api/gold/holdings
router.get('/holdings', async (req, res) => {
  const list = computeHoldings(await load());
  res.json({
    total: list.length,
    holdings: req.query.onlyUnsettled === '1'
      ? list.filter(h => h.unsettledPastGrams > 0)
      : list
  });
});

// GET /api/gold/clearance/:craftsmanId?metal=Gold 22K&issue=30&offset=18
router.get('/clearance/:craftsmanId', async (req, res) => {
  res.json(checkClearance(await load(), {
    craftsmanId: req.params.craftsmanId,
    metalType: req.query.metal || 'Gold 22K',
    goldIssuedGrams: req.query.issue,
    goldOffsetGrams: req.query.offset
  }));
});

// POST /api/gold/settle { orderId, grams }
router.post('/settle', async (req, res) => {
  const grams = parseFloat(req.body.grams);
  if (!req.body.orderId || !(grams > 0)) {
    return res.status(400).json({ error: 'orderId and grams > 0 are required.' });
  }
  const list = await load();
  const o = list.find(a => a.id === req.body.orderId || a.workOrder === req.body.orderId);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  o.scrapReturnedGrams = Math.round(((parseFloat(o.scrapReturnedGrams) || 0) + grams) * 1000) / 1000;
  saveAllocationsToDisk();
  if (mongoose.connection.readyState === 1) {
    try {
      await Allocation.updateOne({ id: o.id }, { $set: { scrapReturnedGrams: o.scrapReturnedGrams } });
    } catch (e) {}
  }
  res.json({ ok: true, orderId: o.id, scrapReturnedGrams: o.scrapReturnedGrams });
});

module.exports = router;
