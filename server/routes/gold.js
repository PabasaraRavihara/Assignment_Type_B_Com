const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Allocation = require('../models/Allocation');
const { getAllocations, setAllocations, saveAllocationsToDisk } = require('../data/allocationsStore');
const { ensureDbConnected } = require('../db');
const { computeHoldings, checkClearance } = require('../utils/goldLedger');
const GoldTransaction = require('../models/GoldTransaction');
const { getGoldTx, setGoldTx } = require('../data/goldTxStore');

const r3 = n => Math.round(n * 1000) / 1000;

const loadTx = async () => {
  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try {
      const docs = await GoldTransaction.find().sort({ createdAt: 1 }).lean();
      if (docs.length > 0) setGoldTx(docs.map(({ _id, __v, ...rest }) => rest));
    } catch (e) {}
  }
  return getGoldTx();
};

const load = async () => {
  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try { setAllocations(await Allocation.find().sort({ createdAt: -1 }).lean()); } catch (e) {}
  }
  return getAllocations();
};

// GET /api/gold/holdings
router.get('/holdings', async (req, res) => {
  const list = computeHoldings(await load(), await loadTx());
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
  }, await loadTx()));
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

// ---------- Gold transactions: return to workshop / transfer between craftsmen ----------

// GET /api/gold/transactions?craftsmanId=C001
router.get('/transactions', async (req, res) => {
  let list = await loadTx();
  if (req.query.craftsmanId) {
    const c = String(req.query.craftsmanId).toUpperCase();
    list = list.filter(t => String(t.fromCraftsmanId).toUpperCase() === c || String(t.toCraftsmanId || '').toUpperCase() === c);
  }
  res.json({ total: list.length, transactions: list });
});

// POST /api/gold/transactions
// { type: 'RETURN'|'TRANSFER', fromCraftsmanId, toCraftsmanId?, metalType, grams, note?, date?, time? }
router.post('/transactions', async (req, res) => {
  const b = req.body || {};
  const type = String(b.type || '').toUpperCase();
  const grams = r3(parseFloat(b.grams));
  const metal = b.metalType || 'Gold 22K';
  if (!['RETURN', 'TRANSFER'].includes(type)) return res.status(400).json({ error: "type must be 'RETURN' or 'TRANSFER'." });
  if (!b.fromCraftsmanId) return res.status(400).json({ error: 'fromCraftsmanId is required.' });
  if (!(grams > 0)) return res.status(400).json({ error: 'grams must be more than 0.' });
  if (type === 'TRANSFER') {
    if (!b.toCraftsmanId) return res.status(400).json({ error: 'toCraftsmanId is required for a transfer.' });
    if (String(b.toCraftsmanId).toUpperCase() === String(b.fromCraftsmanId).toUpperCase()) {
      return res.status(400).json({ error: 'Cannot transfer gold to the same craftsman.' });
    }
  }

  const allocations = await load();
  const txs = await loadTx();
  const holding = computeHoldings(allocations, txs)
    .find(h => String(h.craftsmanId).toUpperCase() === String(b.fromCraftsmanId).toUpperCase());
  const held = r3((holding?.unsettledOrders || []).filter(u => u.metalType === metal).reduce((s, u) => s + u.unsettledGrams, 0));
  if (grams > held + 0.0005) {
    return res.status(400).json({ error: `Only ${held}g of ${metal} is held by this craftsman (not on a running order). Cannot move ${grams}g.`, heldGrams: held });
  }

  const nameOf = (id) => {
    const a = allocations.find(x => String(x.craftsmanId).toUpperCase() === String(id).toUpperCase());
    return a?.craftsmanName || '';
  };
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const tx = {
    id: `GT-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 46656).toString(36).toUpperCase()}`,
    type,
    date: b.date || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: b.time || `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    fromCraftsmanId: b.fromCraftsmanId,
    fromCraftsmanName: b.fromCraftsmanName || nameOf(b.fromCraftsmanId),
    toCraftsmanId: type === 'TRANSFER' ? b.toCraftsmanId : null,
    toCraftsmanName: type === 'TRANSFER' ? (b.toCraftsmanName || nameOf(b.toCraftsmanId)) : null,
    metalType: metal,
    grams,
    note: String(b.note || '').slice(0, 300),
    createdAt: now.toISOString()
  };
  setGoldTx([...txs, tx]);
  if (mongoose.connection.readyState === 1) {
    try { await GoldTransaction.create(tx); } catch (e) {}
  }
  res.status(201).json(tx);
});

// DELETE /api/gold/transactions/:id  (undo a wrong entry)
router.delete('/transactions/:id', async (req, res) => {
  const txs = await loadTx();
  const found = txs.find(t => t.id === req.params.id);
  if (!found) return res.status(404).json({ error: 'Transaction not found.' });
  setGoldTx(txs.filter(t => t.id !== req.params.id));
  if (mongoose.connection.readyState === 1) {
    try { await GoldTransaction.deleteOne({ id: req.params.id }); } catch (e) {}
  }
  res.json({ ok: true, deleted: req.params.id });
});

module.exports = router;
