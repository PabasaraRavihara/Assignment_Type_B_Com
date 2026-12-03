const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Allocation = require('../models/Allocation');
const Craftsman = require('../models/Craftsman');
const Design = require('../models/Design');
const Leave = require('../models/Leave');
const TimeLog = require('../models/TimeLog');
const { getAllocations, setAllocations, saveAllocationsToDisk } = require('../data/allocationsStore');
const { ensureDbConnected } = require('../db');
const { getUnifiedLeaves } = require('./leaves');
const { checkClearance } = require('../utils/goldLedger');
const { getGoldTx } = require('../data/goldTxStore');
const { unmarkAlloc } = require('../data/deletedTimeLogs');
let { craftsmenList, designsMaster, timeLogsList } = require('../data/initialData');

// Helper to sync from MongoDB Atlas if available
const syncFromAtlasIfConnected = async () => {
  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try {
      const dbAllocs = await Allocation.find().sort({ createdAt: -1 }).lean();
      // MongoDB is the source of truth: always replace memory, even when the DB is empty
      // (otherwise a warm serverless instance keeps serving stale orders after "Clear All")
      setAllocations(dbAllocs || []);
    } catch (err) {
      console.log('MongoDB allocations fetch notice:', err.message);
    }
  }
};


// Serialized + reserved ID generator: concurrent requests can never get the same AL- number
let allocIdQueue = Promise.resolve();
let lastIssuedNum = 0;

const generateAllocationId = () => {
  const run = async () => {
    await ensureDbConnected();
    let maxNum = Math.max(1000, lastIssuedNum);

    if (mongoose.connection.readyState === 1) {
      try {
        const dbDocs = await Allocation.find({}, { id: 1 }).lean();
        dbDocs.forEach(d => {
          const match = d.id && String(d.id).match(/^AL-(\d+)$/i);
          if (match) {
            const n = parseInt(match[1], 10);
            if (n > maxNum) maxNum = n;
          }
        });
      } catch (e) {}
    }

    getAllocations().forEach(d => {
      const match = d.id && String(d.id).match(/^AL-(\d+)$/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });

    lastIssuedNum = maxNum + 1;
    return `AL-${lastIssuedNum}`;
  };

  const p = allocIdQueue.then(run, run);
  allocIdQueue = p.catch(() => {});
  return p;
};


// Auto-Bridge: Automatically record Piecework TimeLog upon order completion
const syncAllocationToTimeLog = async (alloc) => {
  if (!alloc || alloc.status !== 'Completed') return null;

  const targetAllocId = alloc.id || alloc.workOrder;
  const craftsman = craftsmenList.find(c => c.id === alloc.craftsmanId) || {
    id: alloc.craftsmanId,
    name: alloc.craftsmanName || alloc.craftsmanId,
    skillTier: alloc.skillTier || 'Grade B',
    minuteRate: 9.50
  };

  const minuteRate = craftsman.minuteRate || (craftsman.skillTier === 'Grade A' ? 11.50 : craftsman.skillTier === 'Grade B' ? 9.50 : 7.50);

  // Normalize Clock In
  let clockIn = "08:00";
  if (alloc.dispatchTime) {
    const raw = alloc.dispatchTime.trim();
    const match = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (match) {
      let h = parseInt(match[1], 10);
      const m = match[2];
      const ampm = match[3] ? match[3].toUpperCase() : null;
      if (ampm === 'PM' && h < 12) h += 12;
      if (ampm === 'AM' && h === 12) h = 0;
      clockIn = `${String(h).padStart(2, '0')}:${m}`;
    }
  }

  // Break minutes
  const breakMinutes = parseInt(alloc.breakMinutes || (alloc.breakHours ? Math.round(alloc.breakHours * 60) : 60), 10);

  // Calculate Clock Out & AWM
  const [inH, inM] = clockIn.split(':').map(Number);
  const startMins = inH * 60 + inM;
  let awm = 480;
  let clockOut = "17:00";

  if (alloc.actualHours !== null && alloc.actualHours !== undefined && alloc.actualHours > 0) {
    awm = Math.max(1, Math.round(alloc.actualHours * 60));
    const totalMinutes = startMins + awm + breakMinutes;
    const outH = Math.floor(totalMinutes / 60) % 24;
    const outM = totalMinutes % 60;
    clockOut = `${String(outH).padStart(2, '0')}:${String(outM).padStart(2, '0')}`;
  } else {
    const now = new Date();
    clockOut = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const [outH, outM] = clockOut.split(':').map(Number);
    const grossMinutes = (outH * 60 + outM) - startMins;
    awm = Math.max(1, grossMinutes - breakMinutes);
  }

  // ESM & Efficiency
  const completedQty = parseInt(alloc.qtyAllocated || 1, 10);
  const passedQA = completedQty;
  const reworkQty = 0;
  const design = designsMaster.find(d => d.code === alloc.designCode);
  const unitSMT = alloc.unitSMT || (design ? design.totalSMT : 60);
  const esm = parseFloat((alloc.budgetedSMT || (passedQA * unitSMT)).toFixed(1));
  const efficiency = awm > 0 ? parseFloat(((esm / awm) * 100).toFixed(1)) : 0;

  // Base Piece-Rate Pay & Bonus
  const basePay = parseFloat((esm * minuteRate).toFixed(2));
  const autoBonus = (efficiency >= 85.0 && reworkQty === 0) ? 450.0 : 0.0;

  // Sync DB logs to ensure memory list is complete before calculating max ID and checking existence
  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try {
      const dbLogs = await TimeLog.find().sort({ date: -1, createdAt: -1 }).lean();
      if (dbLogs && dbLogs.length > 0) {
        const logMap = new Map();
        dbLogs.forEach(t => logMap.set(t.id, t));
        timeLogsList.forEach(t => {
          if (!logMap.has(t.id)) logMap.set(t.id, t);
        });
        timeLogsList = Array.from(logMap.values());
      }
    } catch (e) {}
  }

  // Check if timelog already exists for this exact allocation ID
  const existingIdx = timeLogsList.findIndex(t => {
    if (targetAllocId && t.allocId) {
      return t.allocId === targetAllocId;
    }
    return t.craftsmanId === alloc.craftsmanId && t.date === alloc.date && t.designCode === alloc.designCode;
  });

  const finalBonus = existingIdx !== -1 && timeLogsList[existingIdx].bonus !== undefined
    ? timeLogsList[existingIdx].bonus
    : autoBonus;
  const totalPay = parseFloat((basePay + finalBonus).toFixed(2));

  // Gold scrap loss %
  let goldLossPct = alloc.goldLossPct;
  if (goldLossPct === null || goldLossPct === undefined) {
    if (alloc.goldIssuedGrams && alloc.goldReturnedGrams && alloc.goldIssuedGrams > 0) {
      goldLossPct = parseFloat((((alloc.goldIssuedGrams - alloc.goldReturnedGrams) / alloc.goldIssuedGrams) * 100).toFixed(2));
    } else {
      goldLossPct = 3.0;
    }
  }

  // Hours metrics
  const assumedHours = alloc.assumedHours || (alloc.budgetedSMT ? parseFloat((alloc.budgetedSMT / 60).toFixed(2)) : 8.0);
  const actualHours = alloc.actualHours !== null && alloc.actualHours !== undefined ? parseFloat(Number(alloc.actualHours).toFixed(2)) : parseFloat((awm / 60).toFixed(2));
  const varianceHours = parseFloat((actualHours - assumedHours).toFixed(2));

  // Generate unique TL- id (ensuring true maximum ID across both memory & Atlas DB)
  let logId = existingIdx !== -1 ? timeLogsList[existingIdx].id : null;
  if (!logId) {
    let maxNum = 15;
    timeLogsList.forEach(t => {
      const m = t.id && String(t.id).match(/^TL-(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    logId = `TL-${String(maxNum + 1).padStart(3, '0')}`;
  }

  const syncedLog = {
    id: logId,
    date: alloc.date || new Date().toISOString().split('T')[0],
    channel: alloc.channel || "OWN_SHOWROOM",
    channelName: alloc.channelName || "Ashadi Showroom",
    allocId: targetAllocId,
    craftsmanId: craftsman.id,
    craftsmanName: alloc.craftsmanName || craftsman.name,
    clockIn,
    clockOut,
    breakMin: breakMinutes,
    awm,
    assumedHours,
    actualHours,
    varianceHours,
    designCode: alloc.designCode,
    completedQty,
    passedQA,
    reworkQty,
    esm,
    efficiency,
    minuteRate,
    basePay,
    bonus: finalBonus,
    totalPay,
    goldLossPct: parseFloat(Number(goldLossPct || 3.0).toFixed(2))
  };

  // order completed again -> its piecework log must be visible again even if it was deleted before
  await unmarkAlloc(targetAllocId);

  if (existingIdx !== -1) {
    timeLogsList[existingIdx] = { ...timeLogsList[existingIdx], ...syncedLog };
  } else {
    timeLogsList.unshift(syncedLog);
  }

  // Sync to MongoDB strictly matched by allocId (NEVER match by logId to avoid overwriting another allocation!)
  if (mongoose.connection.readyState === 1) {
    try {
      await TimeLog.findOneAndUpdate(
        { allocId: targetAllocId },
        { $set: syncedLog },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    } catch (e) {
      console.log('MongoDB auto TimeLog sync notice:', e.message);
    }
  }

  return syncedLog;
};

// GET all allocations with optional channel filtering
router.get('/', async (req, res) => {
  await syncFromAtlasIfConnected();

  const { date, status, craftsmanId, channel, month } = req.query;
  let results = [...getAllocations()];

  // Dynamically enrich allocations with latest craftsman master names
  const craftMap = new Map();
  craftsmenList.forEach(c => craftMap.set(c.id, c));
  results = results.map(a => {
    const c = craftMap.get(a.craftsmanId);
    if (c && c.name) {
      return { ...a, craftsmanName: c.name, skillTier: c.skillTier || a.skillTier };
    }
    return a;
  });

  if (date) results = results.filter(a => a.date === date);
  if (month) results = results.filter(a => a.date && a.date.startsWith(month));
  if (status) results = results.filter(a => a.status === status);
  if (craftsmanId) results = results.filter(a => a.craftsmanId === craftsmanId);
  if (channel && channel !== 'ALL') results = results.filter(a => a.channel === channel);

  res.json({
    total: results.length,
    allocations: results
  });
});

// POST new allocation
router.post('/', async (req, res) => {
  try {
    await ensureDbConnected();
    let { 
      craftsmanId, 
      designCode, 
      qtyAllocated, 
      channel, 
      channelName, 
      workOrder, 
      date,
      metalType,
      assumedHours,
      actualHours,
      goldIssuedGrams,
      goldReturnedGrams 
    } = req.body;

    // Intelligent fallback so dispatch never hard-fails
    if (!craftsmanId && craftsmenList.length > 0) {
      craftsmanId = craftsmenList[0].id;
    }
    if (!designCode && designsMaster.length > 0) {
      designCode = designsMaster[0].code;
    }
    const qty = parseInt(qtyAllocated, 10) || 1;

    if (!craftsmanId || !designCode) {
      return res.status(400).json({ error: 'Valid Craftsman and Design Code are required to dispatch order.' });
    }

    // Resolve craftsman
    let craftsman = craftsmenList.find(c => c.id === craftsmanId);
    if (!craftsman && mongoose.connection.readyState === 1) {
      try {
        const dbCraft = await Craftsman.findOne({ id: craftsmanId }).lean();
        if (dbCraft) craftsman = dbCraft;
      } catch (e) {}
    }
    if (!craftsman) {
      craftsman = { id: craftsmanId, name: req.body.craftsmanName || craftsmanId, skillTier: 'Grade B' };
    }

    // Resolve design
    let design = designsMaster.find(d => d.code === designCode);
    if (!design && mongoose.connection.readyState === 1) {
      try {
        const dbDes = await Design.findOne({ code: designCode }).lean();
        if (dbDes) design = dbDes;
      } catch (e) {}
    }
    if (!design) {
      design = designsMaster[0] || { code: designCode, name: designCode, totalSMT: 60, metalType: 'Gold 22K' };
    }
        // Pre-dispatch gold clearance lock
    if (parseFloat(goldIssuedGrams) > 0) {
      await syncFromAtlasIfConnected();
      const clr = checkClearance(getAllocations(), {
        craftsmanId: craftsman.id,
        metalType: metalType || design.metalType || 'Gold 22K',
        goldIssuedGrams,
        goldOffsetGrams: req.body.goldOffsetGrams
      }, getGoldTx());
      if (!clr.ok && (process.env.GOLD_LOCK_MODE || 'warn') === 'block') {
        return res.status(409).json({ error: clr.message, clearance: clr });
      }
    }

    let budgetedSMT = parseFloat(((design.totalSMT || 60) * qty).toFixed(1));
    let totalQty = qty;
    if (req.body.isSuite && Array.isArray(req.body.items) && req.body.items.length > 0) {
      budgetedSMT = parseFloat(req.body.items.reduce((sum, it) => sum + (parseFloat(it.totalSMT) || ((parseFloat(it.unitSMT) || 0) * (parseInt(it.qty, 10) || 1))), 0).toFixed(1));
      totalQty = req.body.items.reduce((sum, it) => sum + (parseInt(it.qty, 10) || 1), 0);
    }

    const calcAssumedHours = assumedHours ? parseFloat(parseFloat(assumedHours).toFixed(2)) : parseFloat((budgetedSMT / 60).toFixed(2));

    let budgetWarning = null;
    if (budgetedSMT > 520) {
      budgetWarning = `Allocation (${budgetedSMT} min / ${calcAssumedHours} hrs) exceeds recommended daily ceiling of 520 min.`;
    } else if (budgetedSMT < 400) {
      budgetWarning = `Allocation (${budgetedSMT} min / ${calcAssumedHours} hrs) is below standard daily capacity (450 min).`;
    }

    const selectedChannel = channel || "OWN_SHOWROOM";
    const defaultNames = {
      EXTERNAL_SHOP: "External Retail Jeweller Order",
      OWN_SHOWROOM: "Ashadi Branch Showroom",
      FACTORY_STOCK: "Central Factory Buffer Stock",
      OWNER_SPECIAL: "Owner / VIP Custom Order"
    };

    const selectedMetal = metalType || design.metalType || "Gold 22K";

    const calcActualHours = actualHours !== undefined && actualHours !== null && actualHours !== '' 
      ? parseFloat(parseFloat(actualHours).toFixed(2)) 
      : null;

    const varianceHours = calcActualHours !== null 
      ? parseFloat((calcActualHours - calcAssumedHours).toFixed(2)) 
      : null;

    const variancePct = calcActualHours !== null && calcAssumedHours > 0 
      ? parseFloat(((varianceHours / calcAssumedHours) * 100).toFixed(1)) 
      : null;

    let goldLossPct = null;
    if (goldIssuedGrams && goldReturnedGrams) {
      const issued = parseFloat(goldIssuedGrams);
      const ret = parseFloat(goldReturnedGrams);
      if (issued > 0) {
        goldLossPct = parseFloat((((issued - ret) / issued) * 100).toFixed(2));
      }
    }

    const uniqueId = await generateAllocationId();
    const allocationsList = getAllocations();

    const newAllocation = {
      id: uniqueId,
      date: date || new Date().toISOString().split('T')[0],
      channel: selectedChannel,
      channelName: channelName || defaultNames[selectedChannel],
      craftsmanId: craftsman.id,
      craftsmanName: craftsman.name,
      skillTier: craftsman.skillTier || 'Grade B',
      workOrder: workOrder || `WO-${selectedChannel.slice(0, 3)}-${Date.now().toString().slice(-6)}`,
      craftingMethod: req.body.craftingMethod || design.craftingMethod || 'HANDMADE',
      metalType: selectedMetal,
      designCode: req.body.isSuite ? (req.body.designCode || (req.body.items?.[0]?.designCode) || 'SUITE-SET') : design.code,
      designName: req.body.isSuite ? (req.body.suiteName || 'Jewellery Suite / Set') : design.name,
      unitSMT: req.body.isSuite ? (totalQty > 0 ? parseFloat((budgetedSMT / totalQty).toFixed(1)) : budgetedSMT) : (design.totalSMT || 60),
      qtyAllocated: totalQty,
      budgetedSMT,
      assumedHours: calcAssumedHours,
      actualHours: calcActualHours,
      varianceHours,
      variancePct,
      status: req.body.status || (calcActualHours !== null ? "Completed" : "In Progress"),
      budgetWarning,
      goldIssuedGrams: goldIssuedGrams ? parseFloat(goldIssuedGrams) : null,
      goldReturnedGrams: goldReturnedGrams ? parseFloat(goldReturnedGrams) : null,
      goldLossPct,
      dispatchTime: req.body.dispatchTime || "08:00 AM",
      dueDate: req.body.dueDate || null,
      goldOffsetGrams: req.body.goldOffsetGrams ? parseFloat(req.body.goldOffsetGrams) : 0,
      netGoldIssuedGrams: req.body.netGoldIssuedGrams !== undefined && req.body.netGoldIssuedGrams !== null
        ? parseFloat(req.body.netGoldIssuedGrams)
        : (goldIssuedGrams ? parseFloat(goldIssuedGrams) : null),
      isUrgent: !!req.body.isUrgent,
      isSuite: !!req.body.isSuite,
      suiteName: req.body.suiteName || null,
      items: Array.isArray(req.body.items) ? req.body.items : []
    };

    allocationsList.unshift(newAllocation);
    saveAllocationsToDisk();

    let finalAllocation = newAllocation;
    if (mongoose.connection.readyState === 1) {
      try {
        const { _id, createdAt, updatedAt, __v, ...cleanNew } = newAllocation;
        const createdDoc = await Allocation.findOneAndUpdate({ id: newAllocation.id }, cleanNew, { upsert: true, new: true }).lean();
        if (createdDoc) {
          allocationsList[0] = createdDoc;
          finalAllocation = createdDoc;
        }
      } catch (err) {
        console.log('MongoDB allocation create notice:', err.message);
      }
    }

    if (finalAllocation.status === 'Completed') {
      await syncAllocationToTimeLog(finalAllocation);
    }

    res.status(201).json(finalAllocation);
  } catch (err) {
    console.error('Error in POST /allocations:', err);
    res.status(500).json({ error: 'Failed to create allocation: ' + err.message });
  }
});

// POST Bulk Dispatch (60+ Benches at once from Fast Entry Worksheet)
router.post('/bulk', async (req, res) => {
  try {
    await syncFromAtlasIfConnected();

    const { allocations, date } = req.body;
    if (!Array.isArray(allocations) || allocations.length === 0) {
      return res.status(400).json({ error: 'Array of allocations is required' });
    }

    const targetDate = date || new Date().toISOString().split('T')[0];
    const allocationsList = getAllocations();
    const createdList = [];
    const dispatchedCraftsmanIds = new Set();
        // Pre-dispatch gold clearance lock for bulk rows
    if ((process.env.GOLD_LOCK_MODE || 'warn') === 'block') {
      const blocked = [];
      for (const it of allocations) {
        if (!(parseFloat(it.goldIssuedGrams) > 0)) continue;
        const clr = checkClearance(allocationsList, {
          craftsmanId: it.craftsmanId,
          metalType: it.metalType || 'Gold 22K',
          goldIssuedGrams: it.goldIssuedGrams,
          goldOffsetGrams: it.goldOffsetGrams
        }, getGoldTx());
        if (!clr.ok) blocked.push({ craftsmanId: it.craftsmanId, ...clr });
      }
      if (blocked.length) {
        return res.status(409).json({
          error: `Gold clearance required for ${blocked.length} bench(es): ` +
            blocked.map(b => `${b.craftsmanId} (${b.remainingGrams ?? b.unsettledGrams}g)`).join(', '),
          blocked
        });
      }
    }

    const defaultNames = {
      EXTERNAL_SHOP: "External Retail Jeweller Order",
      OWN_SHOWROOM: "Ashadi Branch Showroom",
      FACTORY_STOCK: "Central Factory Buffer Stock",
      OWNER_SPECIAL: "Owner / VIP Custom Order"
    };

    let startNum = 1000;
    allocationsList.forEach(d => {
      const m = d.id && String(d.id).match(/^AL-(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > startNum) startNum = n;
      }
    });

    allocations.forEach((item, index) => {
      const craftsman = craftsmenList.find(c => c.id === item.craftsmanId) || { id: item.craftsmanId, name: item.craftsmanName || item.craftsmanId, skillTier: 'Grade B' };
      const design = designsMaster.find(d => d.code === item.designCode) || designsMaster[0];

      dispatchedCraftsmanIds.add(craftsman.id);

      const isSuite = !!item.isSuite;
      let qty = parseInt(item.qtyAllocated || 1, 10);
      let budgetedSMT = parseFloat(((design.totalSMT || 60) * qty).toFixed(1));
      let suiteItems = [];

      if (isSuite && Array.isArray(item.items) && item.items.length > 0) {
        suiteItems = item.items.map(it => {
          const d = designsMaster.find(des => des.code === it.designCode) || { totalSMT: 60, name: it.designCode };
          const iQty = parseInt(it.qty, 10) || 1;
          const uSMT = d.totalSMT || 60;
          return {
            designCode: it.designCode,
            designName: d.name || it.designCode,
            qty: iQty,
            unitSMT: uSMT,
            totalSMT: parseFloat((uSMT * iQty).toFixed(1)),
            metalType: it.metalType || item.metalType || "Gold 22K"
          };
        });
        budgetedSMT = parseFloat(suiteItems.reduce((sum, it) => sum + it.totalSMT, 0).toFixed(1));
        qty = suiteItems.reduce((sum, it) => sum + it.qty, 0);
      }

      const assumed = item.assumedHours ? parseFloat(parseFloat(item.assumedHours).toFixed(2)) : parseFloat((budgetedSMT / 60).toFixed(2));

      const actual = item.actualHours !== undefined && item.actualHours !== null && item.actualHours !== ''
        ? parseFloat(parseFloat(item.actualHours).toFixed(2))
        : null;

      const varianceHours = actual !== null ? parseFloat((actual - assumed).toFixed(2)) : null;
      const variancePct = actual !== null && assumed > 0 ? parseFloat(((varianceHours / assumed) * 100).toFixed(1)) : null;

      let goldLossPct = null;
      if (item.goldIssuedGrams && item.goldReturnedGrams) {
        const issued = parseFloat(item.goldIssuedGrams);
        const ret = parseFloat(item.goldReturnedGrams);
        if (issued > 0) {
          goldLossPct = parseFloat((((issued - ret) / issued) * 100).toFixed(2));
        }
      }

      startNum += 1;
      const newAlloc = {
        id: `AL-${startNum}`,
        date: targetDate,
        channel: item.channel || "OWN_SHOWROOM",
        channelName: item.channelName || defaultNames[item.channel || "OWN_SHOWROOM"],
        craftsmanId: craftsman.id,
        craftsmanName: craftsman.name,
        skillTier: craftsman.skillTier || 'Grade B',
        workOrder: item.workOrder || `WO-${targetDate.replace(/-/g, '').slice(2)}-${craftsman.id}`,
        craftingMethod: item.craftingMethod || design.craftingMethod || 'HANDMADE',
        metalType: item.metalType || design.metalType || "Gold 22K",
        designCode: isSuite ? (suiteItems[0]?.designCode || 'SUITE-SET') : design.code,
        designName: isSuite ? (item.suiteName || "Jewellery Suite / Set") : design.name,
        unitSMT: isSuite ? (qty > 0 ? parseFloat((budgetedSMT / qty).toFixed(1)) : budgetedSMT) : (design.totalSMT || 60),
        qtyAllocated: qty,
        budgetedSMT,
        assumedHours: assumed,
        actualHours: actual,
        varianceHours,
        variancePct,
        status: item.status || (actual !== null ? "Completed" : "In Progress"),
        goldIssuedGrams: item.goldIssuedGrams ? parseFloat(item.goldIssuedGrams) : null,
        goldReturnedGrams: item.goldReturnedGrams ? parseFloat(item.goldReturnedGrams) : null,
        goldLossPct,
        dispatchTime: item.dispatchTime || "07:15 AM",
        isSuite,
        suiteName: isSuite ? (item.suiteName || "Jewellery Suite / Set") : null,
        items: isSuite ? suiteItems : []
      };

      createdList.push(newAlloc);
    });

    const incomingWOs = new Set(createdList.map(c => c.workOrder));
    // Protect completed allocations from being accidentally deleted or overwritten during bulk shift dispatch:
    const existingCleanList = allocationsList.filter(a => {
      if (a.date !== targetDate) return true;
      if (!dispatchedCraftsmanIds.has(a.craftsmanId)) return true;
      // ALWAYS preserve completed orders intact
      if (a.status === 'Completed') return true;
      // If work order is different (e.g. 2nd extra job for the same craftsman), keep it
      if (!incomingWOs.has(a.workOrder)) return true;
      return false;
    });
    setAllocations([...createdList, ...existingCleanList]);

    if (mongoose.connection.readyState === 1 && createdList.length > 0) {
      try {
        await Allocation.deleteMany({ 
          date: targetDate, 
          craftsmanId: { $in: Array.from(dispatchedCraftsmanIds) },
          status: { $ne: 'Completed' },
          workOrder: { $in: Array.from(incomingWOs) }
        });
        await Allocation.insertMany(createdList);
      } catch (err) {
        console.log('MongoDB bulk insert notice:', err.message);
      }
    }

    for (const item of createdList) {
      if (item.status === 'Completed') {
        await syncAllocationToTimeLog(item);
      }
    }

    res.status(201).json({
      message: `Batch dispatched ${createdList.length} benches for ${targetDate}`,
      count: createdList.length,
      allocations: createdList
    });
  } catch (err) {
    console.error('Error in POST /allocations/bulk:', err);
    res.status(500).json({ error: 'Server error saving batch allocations: ' + err.message });
  }
});

// POST Auto-Populate Entire Shift (Supports both route aliases)
router.post(['/auto-populate-shift', '/auto-shift-populate'], async (req, res) => {
  try {
    await syncFromAtlasIfConnected();
    const { date, channel, markCompleted = false } = req.body;
    const targetDate = date || new Date().toISOString().split('T')[0];

    const allLeaves = await getUnifiedLeaves();
    const todayLeaves = allLeaves.filter(l => l.date === targetDate);
    const absentCraftsmanIds = new Set(todayLeaves.map(l => (l.craftsmanId || '').toLowerCase()));
    const activeCraftsmen = craftsmenList.filter(c => !absentCraftsmanIds.has(c.id.toLowerCase()));

    const defaultNames = {
      EXTERNAL_SHOP: "Swarna Jewellers (Pettah Contract)",
      OWN_SHOWROOM: "Ashadi Main Branch (Kaduwela)",
      FACTORY_STOCK: "Central Factory Stock Order",
      OWNER_SPECIAL: "Private VIP Commission"
    };

    const clientNames = {
      EXTERNAL_SHOP: ["Swarna Jewellers (Pettah)", "Raja Jewellers (Sea St)", "Vogue Jewellers (Galle Rd)", "Devi Jewellers", "Lalitha Jewellers"],
      OWN_SHOWROOM: [
        "Ashadi Main Branch (Kaduwela)",
        "Ashadi Branch (Galle)",
        "Ashadi Branch (Negombo)"
      ],
      FACTORY_STOCK: ["Central Factory Stock Order", "Buffer Inventory Ring Tray #4", "Bridal Display Showcase Set", "Bangle Standard Lot A"],
      OWNER_SPECIAL: ["Chairman Private Commission", "VIP Royal Sapphire Pendant", "Executive Heritage Brooch", "Master Crafted Solitaire"]
    };

    const allocationsList = getAllocations();
    const createdList = [];

    // Safeguard completed allocations: do not re-dispatch benches that already finished a job today
    const completedCraftsmanIds = new Set(
      allocationsList
        .filter(a => a.date === targetDate && a.status === 'Completed')
        .map(a => (a.craftsmanId || '').toLowerCase())
    );
    const craftsmenToDispatch = activeCraftsmen.filter(c => !completedCraftsmanIds.has(c.id.toLowerCase()));
    
    let startNum = 1000;
    allocationsList.forEach(d => {
      const m = d.id && String(d.id).match(/^AL-(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > startNum) startNum = n;
      }
    });

    craftsmenToDispatch.forEach((craftsman, idx) => {
      const design = designsMaster[idx % designsMaster.length];
      const channels = ["EXTERNAL_SHOP", "OWN_SHOWROOM", "FACTORY_STOCK", "OWNER_SPECIAL"];
      const selectedChannel = channel || channels[idx % channels.length];

      let qty = 1;
      if (design.totalSMT < 60) qty = 4;
      else if (design.totalSMT < 120) qty = 2;
      else if (design.totalSMT < 200) qty = 2;
      else qty = 1;

      const budgetedSMT = parseFloat((design.totalSMT * qty).toFixed(1));
      const assumedHours = parseFloat((budgetedSMT / 60).toFixed(2));

      let actualHours = null;
      let varianceHours = null;
      let variancePct = null;
      let goldLossPct = null;
      let goldIssuedGrams = null;
      let goldReturnedGrams = null;

      if (markCompleted) {
        const varianceFactor = 1.0 + ((idx % 7) * 0.035);
        actualHours = parseFloat((assumedHours * varianceFactor).toFixed(2));
        varianceHours = parseFloat((actualHours - assumedHours).toFixed(2));
        variancePct = parseFloat(((varianceHours / assumedHours) * 100).toFixed(1));
        goldIssuedGrams = parseFloat((qty * 8.5).toFixed(2));
        goldLossPct = parseFloat((3.0 + (idx % 5) * 0.15).toFixed(2));
        goldReturnedGrams = parseFloat((goldIssuedGrams * (1 - goldLossPct / 100)).toFixed(2));
      }

      const clientList = clientNames[selectedChannel];
      const clientName = clientList[idx % clientList.length];

      startNum += 1;
      const newAlloc = {
        id: `AL-${startNum}`,
        date: targetDate,
        channel: selectedChannel,
        channelName: clientName,
        craftsmanId: craftsman.id,
        craftsmanName: craftsman.name,
        skillTier: craftsman.skillTier,
        workOrder: `WO-${selectedChannel.slice(0, 3)}-${targetDate.replace(/-/g, '').slice(2)}-${String(idx + 1).padStart(2, '0')}`,
        craftingMethod: design.craftingMethod || 'HANDMADE',
        metalType: design.metalType || "Gold 22K",
        designCode: design.code,
        designName: design.name,
        unitSMT: design.totalSMT,
        qtyAllocated: qty,
        budgetedSMT,
        assumedHours,
        actualHours,
        breakHours: parseFloat((parseFloat((108 + ((idx * 17) % 25)) / 60)).toFixed(2)),
        breakMinutes: 108 + ((idx * 17) % 25),
        varianceHours,
        variancePct,
        status: actualHours !== null ? "Completed" : "In Progress",
        goldIssuedGrams,
        goldReturnedGrams,
        goldLossPct
      };

      createdList.push(newAlloc);
    });

    const currentList = getAllocations();
    setAllocations([...createdList, ...currentList]);

    if (mongoose.connection.readyState === 1 && createdList.length > 0) {
      try {
        await Allocation.insertMany(createdList);
      } catch (err) {
        console.log('MongoDB auto-shift insert notice:', err.message);
      }
    }

    for (const item of createdList) {
      if (item.status === 'Completed') {
        await syncAllocationToTimeLog(item);
      }
    }

    res.status(201).json({
      message: `Auto-dispatched ${createdList.length} active benches for ${targetDate}`,
      count: createdList.length,
      allocations: createdList
    });
  } catch (err) {
    console.error('Error in auto-populate-shift:', err);
    res.status(500).json({ error: 'Failed auto populating shift: ' + err.message });
  }
});

// PUT bulk queue order (Smart Insert). Sets queueRank only - no time-log sync / other side effects.
// Must stay ABOVE router.put('/:id') so "queue-order" is not treated as an id.
router.put('/queue-order', async (req, res) => {
  try {
    await ensureDbConnected();
    const ranks = (Array.isArray(req.body.ranks) ? req.body.ranks : [])
      .map(r => ({ id: String(r.id), queueRank: Number(r.queueRank) }))
      .filter(r => r.id && Number.isFinite(r.queueRank));
    if (ranks.length === 0) return res.status(400).json({ error: 'ranks[] with {id, queueRank} is required.' });

    const rankById = new Map(ranks.map(r => [r.id, r.queueRank]));
    const list = getAllocations();
    let updatedCount = 0;
    list.forEach(a => {
      if (rankById.has(String(a.id))) { a.queueRank = rankById.get(String(a.id)); updatedCount++; }
    });
    saveAllocationsToDisk();

    if (mongoose.connection.readyState === 1) {
      try {
        await Allocation.bulkWrite(ranks.map(r => ({
          updateOne: { filter: { id: r.id }, update: { $set: { queueRank: r.queueRank } } }
        })));
      } catch (err) {
        console.log('MongoDB queue-order notice:', err.message);
      }
    }
    res.json({ ok: true, updated: updatedCount, requested: ranks.length });
  } catch (err) {
    console.error('Error in PUT /allocations/queue-order:', err);
    res.status(500).json({ error: 'Failed to save queue order: ' + err.message });
  }
});

// PUT update any field of an allocation (Full edit capability with Guaranteed Upsert Fallback)
router.put('/:id', async (req, res) => {
  try {
    await ensureDbConnected();
    const allocationsList = getAllocations();
    const searchId = req.params.id;

    // Search in memory first by id, _id, or workOrder
    let index = allocationsList.findIndex(a => 
      a.id === searchId || 
      String(a._id) === searchId ||
      a.workOrder === searchId ||
      (req.body.workOrder && a.workOrder === req.body.workOrder)
    );

    let existing = index !== -1 ? allocationsList[index] : null;

    // If not found in memory, query directly from MongoDB Atlas!
    if (mongoose.connection.readyState === 1) {
      try {
        const query = {
          $or: [
            { id: searchId },
            { workOrder: searchId }
          ]
        };
        if (req.body.workOrder) {
          query.$or.push({ workOrder: req.body.workOrder });
        }
        if (mongoose.isValidObjectId(searchId)) {
          query.$or.push({ _id: searchId });
        }
        const dbDoc = await Allocation.findOne(query).lean();
        if (dbDoc) {
          existing = dbDoc;
          if (index !== -1) {
            allocationsList[index] = dbDoc;
          } else {
            allocationsList.unshift(dbDoc);
            index = 0;
          }
        }
      } catch (e) {
        console.log('Direct MongoDB search notice:', e.message);
      }
    }

    // GRACEFUL UPSERT FALLBACK: If not found in DB or memory, do NOT 404!
    // Initialize record so edits always succeed and persist!
    if (!existing) {
      console.log(`Order ${searchId} not found in DB/memory; auto-initializing for graceful upsert.`);
      existing = {
        id: searchId,
        date: req.body.date || new Date().toISOString().split('T')[0],
        craftsmanId: req.body.craftsmanId || 'C001',
        craftsmanName: req.body.craftsmanName || 'Craftsman',
        skillTier: req.body.skillTier || 'Grade B',
        channel: req.body.channel || 'OWN_SHOWROOM',
        channelName: req.body.channelName || 'Ashadi Showroom',
        workOrder: req.body.workOrder || `WO-${searchId}`,
        metalType: req.body.metalType || 'Gold 22K',
        designCode: req.body.designCode || 'RNG-SMP-01',
        designName: req.body.designName || 'Gold Ring',
        qtyAllocated: parseInt(req.body.qtyAllocated, 10) || 1,
        assumedHours: parseFloat(req.body.assumedHours) || 4.0,
        actualHours: req.body.actualHours !== undefined && req.body.actualHours !== '' ? parseFloat(req.body.actualHours) : null,
        status: req.body.status || 'Completed'
      };
      allocationsList.unshift(existing);
      index = 0;
    }

    const updated = { ...existing, ...req.body };

    if (req.body.queueRank !== undefined) {
      const qr = parseFloat(req.body.queueRank);
      updated.queueRank = Number.isFinite(qr) ? qr : null;
    }

    // Recalculate craftsman details if craftsmanId changed
    if (req.body.craftsmanId && req.body.craftsmanId !== existing.craftsmanId) {
      const c = craftsmenList.find(craft => craft.id === req.body.craftsmanId);
      if (c) {
        updated.craftsmanName = c.name;
        updated.skillTier = c.skillTier;
      }
    }

    // Recalculate design if designCode changed
    if (req.body.designCode && req.body.designCode !== existing.designCode) {
      const d = designsMaster.find(des => des.code === req.body.designCode);
      if (d) {
        updated.designName = d.name;
        updated.unitSMT = d.totalSMT;
        if (!req.body.metalType) updated.metalType = d.metalType || "Gold 22K";
        if (!req.body.craftingMethod) updated.craftingMethod = d.craftingMethod || "HANDMADE";
        const q = updated.qtyAllocated || 1;
        updated.budgetedSMT = parseFloat((d.totalSMT * q).toFixed(1));
      }
    }

    // Recalculate Assumed Hours if qty changed
    if (req.body.qtyAllocated !== undefined && req.body.assumedHours === undefined) {
      const unit = updated.unitSMT || 45.2;
      const q = parseInt(req.body.qtyAllocated, 10) || 1;
      updated.budgetedSMT = parseFloat((unit * q).toFixed(1));
      updated.assumedHours = parseFloat((updated.budgetedSMT / 60).toFixed(2));
    } else if (req.body.assumedHours !== undefined && req.body.assumedHours !== null && req.body.assumedHours !== '') {
      updated.assumedHours = parseFloat(parseFloat(req.body.assumedHours).toFixed(2));
    }

    // Recalculate Actual Hours and Variances
    if (req.body.actualHours !== undefined && req.body.actualHours !== null && req.body.actualHours !== '') {
      const act = parseFloat(req.body.actualHours);
      updated.actualHours = act;
      const assumed = updated.assumedHours || (updated.budgetedSMT / 60) || 8.0;
      updated.varianceHours = parseFloat((act - assumed).toFixed(2));
      updated.variancePct = assumed > 0 ? parseFloat(((updated.varianceHours / assumed) * 100).toFixed(1)) : 0;
    } else if (req.body.actualHours === null || req.body.actualHours === '') {
      updated.actualHours = null;
      updated.varianceHours = null;
      updated.variancePct = null;
    }

    // Explicit Status setting from user request (Completed, In Progress, Paused, etc.)
    if (req.body.status) {
      updated.status = req.body.status;
    } else if (updated.actualHours !== null && updated.actualHours !== undefined) {
      updated.status = 'Completed';
    }

    // Recalculate Gold Loss % with 3.75% Metallurgical Support
    const issued = updated.goldIssuedGrams ? parseFloat(updated.goldIssuedGrams) : null;
    const returned = updated.goldReturnedGrams ? parseFloat(updated.goldReturnedGrams) : null;
    const finish = updated.finishedItemGrams ? parseFloat(updated.finishedItemGrams) : null;
    const scrap = updated.scrapReturnedGrams ? parseFloat(updated.scrapReturnedGrams) : 0;

    if (req.body.goldLossPct !== undefined && req.body.goldLossPct !== null) {
      updated.goldLossPct = parseFloat(Number(req.body.goldLossPct).toFixed(2));
    } else if (finish && issued && issued > 0) {
      const totalAccounted = finish + scrap;
      const lossGrams = Math.max(0, issued - totalAccounted);
      updated.goldLossPct = parseFloat(((lossGrams / issued) * 100).toFixed(2));
    } else if (issued && returned && issued > 0 && updated.status === 'Completed') {
      updated.goldLossPct = parseFloat((((issued - returned) / issued) * 100).toFixed(2));
    } else if (updated.status !== 'Completed') {
      updated.goldLossPct = null;
    }

    // Suite / Set multi-item updates
    if (req.body.isSuite !== undefined) {
      updated.isSuite = !!req.body.isSuite;
      if (req.body.suiteName !== undefined) updated.suiteName = req.body.suiteName;
      if (Array.isArray(req.body.items)) {
        updated.items = req.body.items;
        if (updated.isSuite && updated.items.length > 0) {
          updated.budgetedSMT = parseFloat(updated.items.reduce((sum, it) => sum + (parseFloat(it.totalSMT) || ((parseFloat(it.unitSMT) || 0) * (parseInt(it.qty, 10) || 1))), 0).toFixed(1));
          updated.qtyAllocated = updated.items.reduce((sum, it) => sum + (parseInt(it.qty, 10) || 1), 0);
          if (!req.body.assumedHours) {
            updated.assumedHours = parseFloat((updated.budgetedSMT / 60).toFixed(2));
          }
        }
      }
    }

    if (index !== -1) {
      allocationsList[index] = updated;
    } else {
      allocationsList.unshift(updated);
    }
    saveAllocationsToDisk();

    // Persist to MongoDB Atlas (Strip immutable fields to prevent MongoServerError)
    const { _id, createdAt, updatedAt, __v, ...cleanUpdated } = updated;
    cleanUpdated.id = updated.id || searchId;

    let savedDoc = null;
    await ensureDbConnected();
    if (mongoose.connection.readyState === 1) {
      try {
        // 1. If existing has a valid MongoDB _id, update by _id first
        if (existing && existing._id && mongoose.isValidObjectId(existing._id)) {
          savedDoc = await Allocation.findByIdAndUpdate(
            existing._id,
            { $set: cleanUpdated },
            { new: true }
          ).lean();
        }

        // 2. If not found by _id, match by unique allocation ID (e.g. AL-1141)
        if (!savedDoc && cleanUpdated.id) {
          savedDoc = await Allocation.findOneAndUpdate(
            { id: cleanUpdated.id },
            { $set: cleanUpdated },
            { new: true }
          ).lean();
        }

        // 3. If not found by ID, match by Work Order (e.g. WO-261109-C060)
        if (!savedDoc && cleanUpdated.workOrder) {
          savedDoc = await Allocation.findOneAndUpdate(
            { workOrder: cleanUpdated.workOrder },
            { $set: cleanUpdated },
            { new: true }
          ).lean();
        }

        // 4. If still not found, upsert strictly by unique allocation ID
        if (!savedDoc && cleanUpdated.id) {
          savedDoc = await Allocation.findOneAndUpdate(
            { id: cleanUpdated.id },
            { $set: cleanUpdated },
            { upsert: true, new: true, setDefaultsOnInsert: true }
          ).lean();
        }

        if (savedDoc) {
          updated._id = savedDoc._id;
          if (index !== -1) {
            allocationsList[index] = { ...updated, _id: savedDoc._id };
          }
        }
      } catch (err) {
        console.log('MongoDB allocation update notice:', err.message);
      }
    }

    let syncedTimeLog = null;
    if (updated.status === 'Completed') {
      syncedTimeLog = await syncAllocationToTimeLog(updated);
    }

    res.json({ ...(savedDoc || updated), syncedTimeLog });
  } catch (err) {
    console.error('Error in PUT /allocations/:id:', err);
    res.status(500).json({ error: 'Failed to update allocation: ' + err.message });
  }
});

// DELETE single allocation
router.delete('/:id', async (req, res) => {
  try {
    await ensureDbConnected();
    const allocationsList = getAllocations();
    const searchId = req.params.id;

    const index = allocationsList.findIndex(a => 
      a.id === searchId || 
      String(a._id) === searchId ||
      a.workOrder === searchId
    );

    let removed = null;
    if (index !== -1) {
      removed = allocationsList.splice(index, 1)[0];
      saveAllocationsToDisk();
    }

    if (mongoose.connection.readyState === 1) {
      try {
        const query = {
          $or: [
            { id: searchId },
            { workOrder: searchId }
          ]
        };
        if (mongoose.isValidObjectId(searchId)) {
          query.$or.push({ _id: searchId });
        }
        await Allocation.deleteOne(query);
      } catch (err) {
        console.log('MongoDB allocation delete notice:', err.message);
      }
    }

    res.json({ success: true, message: 'Order allocation removed successfully', removed });
  } catch (err) {
    console.error('Error in DELETE /allocations/:id:', err);
    res.status(500).json({ error: 'Failed to delete allocation: ' + err.message });
  }
});

// POST Clear All Sample / Past Orders (Allows starting completely fresh with real factory orders)
router.post('/clear-all', async (req, res) => {
  try {
    await ensureDbConnected();
    const count = getAllocations().length;
    let dbDeleted = 0;

    // 1. Delete from MongoDB FIRST. If this fails, tell the user (don't fake success)
    if (mongoose.connection.readyState !== 1) {
      await ensureDbConnected(); // one more attempt (cold start / still connecting)
    }

    if (mongoose.connection.readyState === 1) {
      try {
        const result = await Allocation.deleteMany({});
        dbDeleted = result.deletedCount || 0;

        // Verify the DB is really empty before reporting success
        const remaining = await Allocation.countDocuments({});
        if (remaining > 0) {
          return res.status(500).json({ error: `Database clear incomplete: ${remaining} orders still remain in MongoDB.` });
        }
      } catch (err) {
        console.error('MongoDB clear all allocations error:', err.message);
        return res.status(500).json({ error: 'Database clear failed: ' + err.message });
      }
    } else if (Object.keys(process.env).some(k => /mongo/i.test(k))) {
      return res.status(503).json({ error: 'Database is not connected. Nothing was cleared. Please try again.' });
    }

    // 2. Clear memory AND disk
    setAllocations([]);
    try {
      saveAllocationsToDisk();
    } catch (diskErr) {
      console.log('Disk save notice (ignored on read-only filesystems):', diskErr.message);
    }

    res.json({
      success: true,
      message: `Cleared all ${Math.max(count, dbDeleted)} orders. You can now enter only your real factory production records.`,
      deletedCount: Math.max(count, dbDeleted)
    });
  } catch (err) {
    console.error('Error in POST /clear-all:', err);
    res.status(500).json({ error: 'Failed to clear allocations: ' + err.message });
  }
});

module.exports = router;
