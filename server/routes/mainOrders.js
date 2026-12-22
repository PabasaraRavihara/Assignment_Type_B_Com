const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const MainOrder = require('../models/MainOrder');
const MainDeptItem = require('../models/MainDeptItem');
const { ensureDbConnected } = require('../db');

const ACTIVE = new Set(['pending', 'in_progress']);

// Only the sync worker may write. Set MAIN_SYNC_KEY in server/.env (and the same value as PUSH_KEY for the worker).
const requireSyncKey = (req, res, next) => {
  const key = process.env.MAIN_SYNC_KEY;
  if (!key) return res.status(500).json({ error: 'MAIN_SYNC_KEY is not configured on the server.' });
  if (req.headers['x-api-key'] !== key) return res.status(401).json({ error: 'Invalid API key.' });
  next();
};

// POST /api/main-orders/bulk  { orders: [...] }  -> upsert by main-system id
router.post('/bulk', requireSyncKey, async (req, res) => {
  const ok = await ensureDbConnected();
  if (!ok || mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'Database not connected.' });
  const orders = Array.isArray(req.body.orders) ? req.body.orders : [];
  if (!orders.length) return res.json({ upserted: 0 });
  const ops = orders.filter(o => o && o.id).map(o => ({
    updateOne: { filter: { id: String(o.id) }, update: { $set: { ...o, id: String(o.id) } }, upsert: true }
  }));
  const r = await MainOrder.bulkWrite(ops);
  res.json({ received: orders.length, upserted: r.upsertedCount, modified: r.modifiedCount });
});


// POST /api/main-orders/dept-items/bulk  { items: [...] }  -> upsert by key
router.post('/dept-items/bulk', requireSyncKey, async (req, res) => {
  const ok = await ensureDbConnected();
  if (!ok || mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'Database not connected.' });
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length) return res.json({ upserted: 0 });
  const ops = items.filter(i => i && i.key).map(i => ({
    updateOne: { filter: { key: String(i.key) }, update: { $set: { ...i, key: String(i.key) } }, upsert: true }
  }));
  const r = await MainDeptItem.bulkWrite(ops);
  res.json({ received: items.length, upserted: r.upsertedCount, modified: r.modifiedCount });
});

// GET /api/main-orders/dept-items?days=30&dept=2
router.get('/dept-items', async (req, res) => {
  await ensureDbConnected();
  if (mongoose.connection.readyState !== 1) return res.json([]);
  const days = Math.min(parseInt(req.query.days, 10) || 30, 120);
  const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const q = { orderDate: { $gte: cutoff } };
  if (req.query.dept) q.deptId = String(req.query.dept);
  const list = await MainDeptItem.find(q).sort({ orderDate: -1 }).limit(5000).lean();
  res.json(list);
});

// GET /api/main-orders?status=active&dept=Casting
router.get('/', async (req, res) => {
  await ensureDbConnected();
  if (mongoose.connection.readyState !== 1) return res.json([]);
  const q = {};
  if (req.query.status === 'active') q.status = { $in: [...ACTIVE] };
  else if (req.query.status) q.status = req.query.status;
  let list = await MainOrder.find(q).sort({ dueDate: 1 }).lean();
  if (req.query.dept) {
    const d = String(req.query.dept).trim().toLowerCase();
    list = list.filter(o => (o.items || []).some(i => String(i.currentDept || '').trim().toLowerCase() === d));
  }
  res.json(list);
});

// GET /api/main-orders/summary  -> pieces / grams per department + overdue count (for the dashboard cards)
router.get('/summary', async (req, res) => {
  await ensureDbConnected();
  if (mongoose.connection.readyState !== 1) return res.json({ departments: [], totalOrders: 0 });
  const list = await MainOrder.find({ status: { $in: [...ACTIVE] } }).lean();
  const today = new Date().toISOString().slice(0, 10);
  const depts = {};
  let overdue = 0;
  list.forEach(o => {
    if (o.dueDate && o.dueDate < today) overdue++;
    (o.items || []).forEach(i => {
      const d = (i.currentDept || '(unassigned)').trim();
      depts[d] = depts[d] || { department: d, items: 0, pieces: 0, grams: 0, orders: new Set() };
      depts[d].items += 1;
      depts[d].pieces += i.qty || 0;
      depts[d].grams += (i.weightG || 0) * (i.qty || 1);
      depts[d].orders.add(o.id);
    });
  });
  const departments = Object.values(depts).map(d => ({
    department: d.department, items: d.items, pieces: d.pieces,
    grams: +d.grams.toFixed(3), orders: d.orders.size
  })).sort((a, b) => b.pieces - a.pieces);
  const last = list.reduce((m, o) => (o.syncedAt && o.syncedAt > m ? o.syncedAt : m), '');
  res.json({ totalOrders: list.length, overdueOrders: overdue, departments, lastSyncedAt: last || null });
});

module.exports = router;
