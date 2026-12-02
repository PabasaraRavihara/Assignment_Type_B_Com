const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Design = require('../models/Design');
const { ensureDbConnected } = require('../db');
let { designsMaster } = require('../data/initialData');

// GET all designs
router.get('/', async (req, res) => {
  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try {
      const dbDesigns = await Design.find().lean();
      if (dbDesigns && dbDesigns.length > 0) {
        const map = new Map();
        designsMaster.forEach(d => {
          if (d.code) map.set(d.code.toUpperCase(), { ...d });
        });
        dbDesigns.forEach(d => {
          const code = (d.code || '').toUpperCase();
          if (!code) return;
          const existing = map.get(code);
          const hasDbImg = typeof d.imageUrl === 'string' && d.imageUrl.trim() !== '';
          const finalImg = hasDbImg ? d.imageUrl : (existing?.imageUrl || '');
          
          // Loss percentage resolution: prioritize saved database value
          const dbLoss = (d.allowableLossPct !== undefined && d.allowableLossPct !== null && d.allowableLossPct !== '')
            ? parseFloat(d.allowableLossPct)
            : ((d.allowableGoldLossPct !== undefined && d.allowableGoldLossPct !== null && d.allowableGoldLossPct !== '')
                ? parseFloat(d.allowableGoldLossPct)
                : undefined);
          
          const finalLoss = dbLoss !== undefined
            ? dbLoss
            : parseFloat(existing?.allowableLossPct ?? existing?.allowableGoldLossPct ?? 3.0);

          map.set(code, {
            ...(existing || {}),
            ...d,
            allowableLossPct: finalLoss,
            allowableGoldLossPct: finalLoss,
            imageUrl: finalImg
          });
          // Asynchronously backfill missing image in Atlas
          if (!hasDbImg && finalImg && mongoose.connection.readyState === 1) {
            Design.updateOne({ _id: d._id }, { $set: { imageUrl: finalImg } }).catch(() => {});
          }
        });
        designsMaster = Array.from(map.values());
      }
    } catch (e) {
      console.log('MongoDB designs fetch notice:', e.message);
    }
  }

  const { category } = req.query;
  let results = [...designsMaster];
  if (category && category !== 'All') {
    results = results.filter(d => d.category.toLowerCase() === category.toLowerCase());
  }
  res.json({
    total: results.length,
    designs: results
  });
});

// GET single design
router.get('/:code', (req, res) => {
  const design = designsMaster.find(d => d.code === req.params.code);
  if (!design) return res.status(404).json({ error: 'Design not found' });
  res.json(design);
});

// POST new design with operations
// Allowed wastage % by metal: Gold 22K = 3.75%, Silver = 10%, every other metal (other gold, platinum, ...) = 5%
const metalLossPct = (metal) => {
  const m = String(metal || '').toLowerCase();
  if (m.includes('silver')) return 10;
  if (m.includes('22k')) return 3.75;
  return 5;
};

// Estimated metal weight (g) to issue per piece; blank = not set
const parseEstWeight = (v) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = parseFloat(v);
  return !isNaN(n) && n > 0 ? parseFloat(n.toFixed(3)) : null;
};

router.post('/', async (req, res) => {
  const { code, name, category, goldKarat, metalType, operations, skillTier, allowableGoldLossPct, allowableLossPct, description, totalSMT: rawSMT, craftingMethod, imageUrl, image, estimatedWeightGrams } = req.body;
  if (!code || !name) return res.status(400).json({ error: 'Design code and name required' });

  const existingIdx = designsMaster.findIndex(d => d.code.toUpperCase() === code.toUpperCase());

  // Calculate total SMT from operations, or use directly provided totalSMT
  let calcSMT = 0;
  let processedOps = [];

  if (Array.isArray(operations) && operations.length > 0) {
    processedOps = operations.map((op, idx) => {
      const st = parseFloat(((op.ot || 10) * ((op.rating || 100) / 100) * (1 + (op.allowance || 0.18))).toFixed(2));
      calcSMT += st;
      return {
        seq: (idx + 1) * 10,
        opId: op.opId || `OP-0${idx + 1}`,
        opName: op.opName || 'Crafting Operation',
        ot: parseFloat(op.ot || 10),
        rating: parseInt(op.rating || 100, 10),
        allowance: parseFloat(op.allowance || 0.18),
        st
      };
    });
    calcSMT = parseFloat(calcSMT.toFixed(1));
  } else {
    // Generate standard 5-step master goldsmith routing
    calcSMT = parseFloat(parseFloat(rawSMT || 60.0).toFixed(1));
    const step1 = parseFloat((calcSMT * 0.15).toFixed(1));
    const step2 = parseFloat((calcSMT * 0.25).toFixed(1));
    const step3 = parseFloat((calcSMT * 0.20).toFixed(1));
    const step4 = parseFloat((calcSMT * 0.25).toFixed(1));
    const step5 = parseFloat(Math.max(1, calcSMT - step1 - step2 - step3 - step4).toFixed(1));

    processedOps = [
      { seq: 10, opId: "OP-01", opName: "Melting & Ingot/Wire Rolling", ot: parseFloat((step1 / 1.18).toFixed(1)), rating: 100, allowance: 0.18, st: step1 },
      { seq: 20, opId: "OP-04", opName: "Mandrel Shaping & Blank Piercing", ot: parseFloat((step2 / 1.19).toFixed(1)), rating: 100, allowance: 0.19, st: step2 },
      { seq: 30, opId: "OP-05", opName: "Micro-Torch Precision Soldering", ot: parseFloat((step3 / 1.19).toFixed(1)), rating: 100, allowance: 0.19, st: step3 },
      { seq: 40, opId: "OP-07", opName: "Bench Filing & Emery Finishing", ot: parseFloat((step4 / 1.19).toFixed(1)), rating: 100, allowance: 0.19, st: step4 },
      { seq: 50, opId: "OP-11", opName: "High-Lustre Rouge Mop Polishing & QA", ot: parseFloat((step5 / 1.19).toFixed(1)), rating: 100, allowance: 0.19, st: step5 }
    ];
  }

  const selectedTier = skillTier || "Grade B";
  const rate = selectedTier === 'Grade A' ? 11.50 : selectedTier === 'Grade B' ? 9.50 : 7.50;
  const labourCost = parseFloat((calcSMT * rate).toFixed(2));
  const selectedMetal = metalType || goldKarat || "Gold 22K";
  const defaultLoss = metalLossPct(selectedMetal);
  const rawLoss = allowableLossPct !== undefined ? allowableLossPct : allowableGoldLossPct;
  const lossPct = (rawLoss !== undefined && rawLoss !== null && rawLoss !== '') ? parseFloat(rawLoss) : defaultLoss;

  const newDesign = {
    code: code.trim().toUpperCase(),
    name: name.trim(),
    category: category || "Ring",
    metalType: selectedMetal,
    goldKarat: selectedMetal,
    craftingMethod: craftingMethod || "HANDMADE",
    totalSMT: calcSMT,
    skillTier: selectedTier,
    minuteRate: rate,
    labourCost,
    allowableGoldLossPct: lossPct,
    allowableLossPct: lossPct,
    estimatedWeightGrams: parseEstWeight(estimatedWeightGrams) ?? null,
    imageUrl: imageUrl || image || '',
    description: description || `Master workshop design for ${name.trim()}`,
    operations: processedOps
  };

  if (existingIdx >= 0) {
    designsMaster[existingIdx] = newDesign;
  } else {
    designsMaster.push(newDesign);
  }

  // Persist to MongoDB if connected
  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try {
      await Design.findOneAndUpdate(
        { code: new RegExp('^' + newDesign.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') },
        { $set: newDesign },
        { upsert: true, new: true }
      );
    } catch (e) {
      console.log('MongoDB design create notice:', e.message);
    }
  }

  res.status(201).json(newDesign);
});

// PUT update existing design
router.put('/:code', async (req, res) => {
  const targetCode = req.params.code.trim().toUpperCase();
  const existingIdx = designsMaster.findIndex(d => d.code.toUpperCase() === targetCode);
  if (existingIdx === -1) {
    return res.status(404).json({ error: 'Design not found' });
  }

  const existing = designsMaster[existingIdx];
  const { name, category, goldKarat, metalType, operations, skillTier, allowableGoldLossPct, allowableLossPct, description, totalSMT: rawSMT, craftingMethod, imageUrl, image, resetToDefault, removeImage, estimatedWeightGrams } = req.body;

  let calcSMT = rawSMT !== undefined ? parseFloat(parseFloat(rawSMT).toFixed(1)) : existing.totalSMT;
  let processedOps = existing.operations || [];

  if (Array.isArray(operations) && operations.length > 0) {
    calcSMT = 0;
    processedOps = operations.map((op, idx) => {
      const st = parseFloat(((op.ot || 10) * ((op.rating || 100) / 100) * (1 + (op.allowance || 0.18))).toFixed(2));
      calcSMT += st;
      return {
        seq: (idx + 1) * 10,
        opId: op.opId || `OP-0${idx + 1}`,
        opName: op.opName || 'Crafting Operation',
        ot: parseFloat(op.ot || 10),
        rating: parseInt(op.rating || 100, 10),
        allowance: parseFloat(op.allowance || 0.18),
        st
      };
    });
    calcSMT = parseFloat(calcSMT.toFixed(1));
  } else if (rawSMT !== undefined && parseFloat(rawSMT) !== parseFloat(existing.totalSMT)) {
    // SMT changed directly: generate proportional steps
    calcSMT = parseFloat(parseFloat(rawSMT).toFixed(1));
    const step1 = parseFloat((calcSMT * 0.15).toFixed(1));
    const step2 = parseFloat((calcSMT * 0.25).toFixed(1));
    const step3 = parseFloat((calcSMT * 0.20).toFixed(1));
    const step4 = parseFloat((calcSMT * 0.25).toFixed(1));
    const step5 = parseFloat(Math.max(1, calcSMT - step1 - step2 - step3 - step4).toFixed(1));

    processedOps = [
      { seq: 10, opId: "OP-01", opName: "Melting & Ingot/Wire Rolling", ot: parseFloat((step1 / 1.18).toFixed(1)), rating: 100, allowance: 0.18, st: step1 },
      { seq: 20, opId: "OP-04", opName: "Mandrel Shaping & Blank Piercing", ot: parseFloat((step2 / 1.19).toFixed(1)), rating: 100, allowance: 0.19, st: step2 },
      { seq: 30, opId: "OP-05", opName: "Micro-Torch Precision Soldering", ot: parseFloat((step3 / 1.19).toFixed(1)), rating: 100, allowance: 0.19, st: step3 },
      { seq: 40, opId: "OP-07", opName: "Bench Filing & Emery Finishing", ot: parseFloat((step4 / 1.19).toFixed(1)), rating: 100, allowance: 0.19, st: step4 },
      { seq: 50, opId: "OP-11", opName: "High-Lustre Rouge Mop Polishing & QA", ot: parseFloat((step5 / 1.19).toFixed(1)), rating: 100, allowance: 0.19, st: step5 }
    ];
  }

  const selectedTier = skillTier || existing.skillTier || "Grade B";
  const rate = selectedTier === 'Grade A' ? 11.50 : selectedTier === 'Grade B' ? 9.50 : 7.50;
  const labourCost = parseFloat((calcSMT * rate).toFixed(2));
  const selectedMetal = metalType || goldKarat || existing.metalType || "Gold 22K";
  const defaultLoss = metalLossPct(selectedMetal);
  const rawLoss = allowableLossPct !== undefined ? allowableLossPct : allowableGoldLossPct;
  const lossPct = (rawLoss !== undefined && rawLoss !== null && rawLoss !== '') ? parseFloat(rawLoss) : parseFloat(existing.allowableLossPct ?? existing.allowableGoldLossPct ?? defaultLoss);

  let effectiveImageUrl = existing.imageUrl || '';
  const incomingImg = imageUrl !== undefined ? imageUrl : image;
  if (incomingImg !== undefined && typeof incomingImg === 'string') {
    if (incomingImg.trim() !== '') {
      effectiveImageUrl = incomingImg.trim();
    } else if (resetToDefault || removeImage) {
      effectiveImageUrl = '';
    }
  }

  const updatedDesign = {
    ...existing,
    code: targetCode,
    name: name !== undefined ? name.trim() : existing.name,
    category: category || existing.category || "Ring",
    metalType: selectedMetal,
    goldKarat: selectedMetal,
    craftingMethod: craftingMethod || existing.craftingMethod || "HANDMADE",
    totalSMT: calcSMT,
    skillTier: selectedTier,
    minuteRate: rate,
    labourCost,
    allowableGoldLossPct: lossPct,
    allowableLossPct: lossPct,
    estimatedWeightGrams: estimatedWeightGrams !== undefined ? parseEstWeight(estimatedWeightGrams) : (existing.estimatedWeightGrams ?? null),
    imageUrl: effectiveImageUrl,
    description: description !== undefined ? description : existing.description,
    operations: processedOps
  };

  designsMaster[existingIdx] = updatedDesign;

  // Persist to MongoDB if connected
  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try {
      await Design.findOneAndUpdate(
        { code: new RegExp('^' + targetCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') },
        { $set: updatedDesign },
        { upsert: true, new: true }
      );
    } catch (e) {
      console.log('MongoDB design update notice:', e.message);
    }
  }

  res.json(updatedDesign);
});

module.exports = router;
