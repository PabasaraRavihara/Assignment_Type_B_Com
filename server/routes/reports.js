const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Allocation = require('../models/Allocation');
const { ensureDbConnected } = require('../db');
const { getAllocations, setAllocations } = require('../data/allocationsStore');
const { getUnifiedLeaves } = require('./leaves');
const { verifyToken } = require('../utils/jwt');
let { craftsmenList } = require('../data/initialData');

const r1 = n => parseFloat((Number(n) || 0).toFixed(1));
const r2 = n => parseFloat((Number(n) || 0).toFixed(2));
const isDone = a => a.status === 'Completed' || (a.actualHours !== null && a.actualHours !== undefined && a.actualHours !== '');

// Gold accounted-for on a finished order (finished piece + scrap returned, or the legacy returned figure)
const returnedOf = a => {
  const finish = parseFloat(a.finishedItemGrams) || 0;
  const scrap = parseFloat(a.scrapReturnedGrams) || 0;
  return finish > 0 ? finish + scrap : (parseFloat(a.goldReturnedGrams) || 0);
};

// GET Monthly Executive Report for the Boss (owner only)
router.get('/monthly', async (req, res) => {
  // Workshop supervisors must not see the owner's financial report
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const decoded = verifyToken(authHeader.split(' ')[1]);
    if (decoded && decoded.role === 'SUPERVISOR') {
      return res.status(403).json({ error: 'The monthly executive report is for the owner only.' });
    }
  }

  await ensureDbConnected();
  if (mongoose.connection.readyState === 1) {
    try {
      const dbAllocs = await Allocation.find().sort({ createdAt: -1 }).lean();
      if (dbAllocs && dbAllocs.length > 0) {
        setAllocations(dbAllocs);
      }
    } catch (e) {
      console.log('MongoDB reports fetch notice:', e.message);
    }
  }

  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthQuery = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : currentMonthKey;
  const [yearStr, monthNumStr] = monthQuery.split('-');
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const monthName = monthNames[parseInt(monthNumStr, 10) - 1] || 'Selected Month';
  const formattedMonth = `${monthName} ${yearStr}`;

  const totalCraftsmen = craftsmenList.length;
  const workingDaysInMonth = 26; // Standard 26-day working calendar (6 days/week)
  const shiftHoursPerDay = 13.0; // 07:00 AM - 08:00 PM standard shift

  // 1. Monthly Capacity Baseline
  const monthlyGrossCapacityHours = r1(totalCraftsmen * workingDaysInMonth * shiftHoursPerDay);

  // 2. Monthly Leaves & Absenteeism Impact
  const allLeaves = await getUnifiedLeaves();
  const monthLeaves = allLeaves.filter(l => l.date && l.date.startsWith(monthQuery));
  const monthLeaveHoursLost = monthLeaves.reduce((sum, l) => sum + (l.hoursDeducted || 13.0), 0);
  const monthlyNetAvailableHours = r1(monthlyGrossCapacityHours - monthLeaveHoursLost);

  // Months that really have data (orders or leaves) + the current month -> feeds the month dropdown
  const allAllocs = getAllocations();
  const monthSet = new Set([currentMonthKey]);
  allAllocs.forEach(a => { if (a.date && /^\d{4}-\d{2}/.test(a.date)) monthSet.add(a.date.slice(0, 7)); });
  allLeaves.forEach(l => { if (l.date && /^\d{4}-\d{2}/.test(l.date)) monthSet.add(l.date.slice(0, 7)); });
  const availableMonths = [...monthSet].sort().reverse().map(key => {
    const [y, m] = key.split('-');
    return { key, label: `${monthNames[parseInt(m, 10) - 1]} ${y}` };
  });

  // 3. Assumed Hours vs Actual Hours (Job Ticket Variance Analysis) - real orders only
  const monthAllocations = allAllocs.filter(a => a.date && a.date.startsWith(monthQuery));
  const totalOrders = monthAllocations.length;
  const hasData = totalOrders > 0;

  let totalAssumedHours = 0;
  let totalActualHours = 0;
  let totalPiecesProduced = 0;
  let monthlyGoldIssuedGrams = 0;
  let settledIssuedGrams = 0;   // gold issued on FINISHED orders only (loss can only be judged once an order is done)
  let settledReturnedGrams = 0;

  monthAllocations.forEach(a => {
    const assumed = a.assumedHours || (a.budgetedSMT / 60) || 0;
    const actual = a.actualHours !== null && a.actualHours !== undefined ? a.actualHours : assumed * 1.12;
    totalAssumedHours += assumed;
    totalActualHours += actual;
    totalPiecesProduced += a.qtyAllocated || 1;
    const issued = parseFloat(a.goldIssuedGrams) || 0;
    monthlyGoldIssuedGrams += issued;
    if (isDone(a) && issued > 0) {
      settledIssuedGrams += issued;
      settledReturnedGrams += returnedOf(a);
    }
  });
  const monthlyGoldReturnedGrams = settledReturnedGrams;

  totalAssumedHours = r1(totalAssumedHours);
  totalActualHours = r1(totalActualHours);
  const varianceHours = r1(totalActualHours - totalAssumedHours);
  const variancePct = totalAssumedHours > 0 ? r1((varianceHours / totalAssumedHours) * 100) : 0;
  const absenteeismRate = r2((monthLeaveHoursLost / (monthlyGrossCapacityHours || 1)) * 100);

  // 4. Monthly Labour Cost (bonus is added after the ranking below)
  const avgHourlyRate = 585.0; // Rs. 9.75/min * 60 = Rs. 585/hr average across tiers
  const monthlyBaseLabourCost = r2(totalAssumedHours * avgHourlyRate);

  // 5. Monthly Gold Scrap Audit (finished orders only)
  const monthlyGoldScrapGrams = Math.max(0, parseFloat((settledIssuedGrams - settledReturnedGrams).toFixed(3)));
  const avgGoldLossPct = settledIssuedGrams > 0 ? r2((monthlyGoldScrapGrams / settledIssuedGrams) * 100) : 0;

  // 5b. Multi-Metal Performance & Scrap Recovery Audit
  const preciousMetalsSummary = [
    {
      metal: "High Karat Gold (22K & 24K Pure)",
      symbol: "Au-916/999",
      color: "#facc15",
      icon: "🟡",
      allowableScrapCeiling: 3.5,
      ordersCount: 0,
      piecesCount: 0,
      issuedGrams: 0,
      returnedGrams: 0,
      scrapLossPct: 0
    },
    {
      metal: "Commercial Gold (18K, 14K & 9K - White/Rose/Yellow)",
      symbol: "Au-750/585",
      color: "#f59e0b",
      icon: "✨",
      allowableScrapCeiling: 3.0,
      ordersCount: 0,
      piecesCount: 0,
      issuedGrams: 0,
      returnedGrams: 0,
      scrapLossPct: 0
    },
    {
      metal: "Platinum & Palladium (950 & 900 High-Purity)",
      symbol: "Pt/Pd",
      color: "#38bdf8",
      icon: "💎",
      allowableScrapCeiling: 1.8,
      ordersCount: 0,
      piecesCount: 0,
      issuedGrams: 0,
      returnedGrams: 0,
      scrapLossPct: 0
    },
    {
      metal: "Sterling & Fine Silver (925 & 999)",
      symbol: "Ag-925/999",
      color: "#e2e8f0",
      icon: "⚪",
      allowableScrapCeiling: 5.5,
      ordersCount: 0,
      piecesCount: 0,
      issuedGrams: 0,
      returnedGrams: 0,
      scrapLossPct: 0
    },
    {
      metal: "Base Metals & Custom Alloys",
      symbol: "Alloy",
      color: "#c084fc",
      icon: "⚙️",
      allowableScrapCeiling: 4.5,
      ordersCount: 0,
      piecesCount: 0,
      issuedGrams: 0,
      returnedGrams: 0,
      scrapLossPct: 0
    }
  ];

  const classifyMetal = (a) => {
    const m = (a.metalType || (a.designCode && a.designCode.startsWith('PLT-') ? 'Platinum 950' : a.designCode && a.designCode.startsWith('SLV-') ? 'Silver 925' : 'Gold 22K')).toLowerCase();
    if (m.includes('18k') || m.includes('14k') || m.includes('9k') || m.includes('rose') || m.includes('white gold') || m.includes('585') || m.includes('750') || m.includes('375')) return preciousMetalsSummary[1];
    if (m.includes('platinum') || m.includes('palladium') || m.includes('plt') || m.includes('950') || m.includes('900') || m.includes('pd')) return preciousMetalsSummary[2];
    if (m.includes('silver') || m.includes('925') || m.includes('999') || m.includes('slv')) return preciousMetalsSummary[3];
    if (m.includes('brass') || m.includes('bronze') || m.includes('copper') || m.includes('custom') || m.includes('titanium')) return preciousMetalsSummary[4];
    return preciousMetalsSummary[0];
  };

  preciousMetalsSummary.forEach(m => { m.settledIssuedGrams = 0; m.settledReturnedGrams = 0; });
  monthAllocations.forEach(a => {
    const target = classifyMetal(a);
    const issued = parseFloat(a.goldIssuedGrams) || 0;
    target.ordersCount += 1;
    target.piecesCount += (a.qtyAllocated || 1);
    target.issuedGrams += issued;
    if (isDone(a) && issued > 0) {
      target.settledIssuedGrams += issued;
      target.settledReturnedGrams += returnedOf(a);
    }
  });

  preciousMetalsSummary.forEach(m => {
    const scrap = Math.max(0, parseFloat((m.settledIssuedGrams - m.settledReturnedGrams).toFixed(3)));
    m.issuedGrams = r2(m.issuedGrams);
    m.returnedGrams = r2(m.settledReturnedGrams);
    m.scrapGrams = scrap;
    m.scrapLossPct = m.settledIssuedGrams > 0 ? r2((scrap / m.settledIssuedGrams) * 100) : 0;
    m.isWithinAllowance = m.scrapLossPct <= m.allowableScrapCeiling;
    delete m.settledIssuedGrams;
    delete m.settledReturnedGrams;
  });

  // 6. Dynamic 4-Channel Monthly Performance Matrix from Actual Allocations
  const channelMeta = {
    EXTERNAL_SHOP: {
      channelCode: "EXTERNAL_SHOP",
      channelName: "External Retail Jeweller Orders (B2B)",
      description: "Subcontracted manufacturing for Pettah, Galle, and Kandy retail shops",
      billingModel: "B2B Piece-Rate + 3.5% Gold Wastage Agreement",
      profitMarginPct: 24.5
    },
    OWN_SHOWROOM: {
      channelCode: "OWN_SHOWROOM",
      channelName: "Ashadi Branch Showrooms (Internal Transfers)",
      description: "Finished inventory for Kaduwela (Main Branch), Galle, and Negombo",
      billingModel: "Factory Transfer Cost (Gold + SMT Direct Remuneration)",
      profitMarginPct: 42.0
    },
    FACTORY_STOCK: {
      channelCode: "FACTORY_STOCK",
      channelName: "Central Factory Finished Stock Buffer",
      description: "Buffer inventory of fast-moving 22K plain rings, chains, and sovereign coins",
      billingModel: "Asset Inventory Standard Costing",
      profitMarginPct: 35.0
    },
    OWNER_SPECIAL: {
      channelCode: "OWNER_SPECIAL",
      channelName: "Owner & Chairman VIP Private Commissions",
      description: "Bespoke bridal sets, high-carat gems, and VIP customer jewellery",
      billingModel: "Master Grade VIP Costing (Zero Scrap Tolerance)",
      profitMarginPct: 55.0
    }
  };

  const channelBreakdown = {};
  ['EXTERNAL_SHOP', 'OWN_SHOWROOM', 'FACTORY_STOCK', 'OWNER_SPECIAL'].forEach(code => {
    const chOrders = monthAllocations.filter(a => a.channel === code);
    let chAssumed = 0;
    let chActual = 0;
    let chPcs = 0;
    let chGoldIssued = 0;
    let chSettledIssued = 0;
    let chSettledReturned = 0;
    chOrders.forEach(a => {
      const assumed = a.assumedHours || (a.budgetedSMT / 60) || 0;
      const actual = a.actualHours !== null && a.actualHours !== undefined ? a.actualHours : assumed * 1.1;
      chAssumed += assumed;
      chActual += actual;
      chPcs += a.qtyAllocated || 1;
      const issued = parseFloat(a.goldIssuedGrams) || 0;
      chGoldIssued += issued;
      if (isDone(a) && issued > 0) {
        chSettledIssued += issued;
        chSettledReturned += returnedOf(a);
      }
    });
    const chVarianceHours = r1(chActual - chAssumed);
    const chVariancePct = chAssumed > 0 ? r1((chVarianceHours / chAssumed) * 100) : 0;
    const chGoldLoss = chSettledIssued > 0 ? r2(((chSettledIssued - chSettledReturned) / chSettledIssued) * 100) : 0;
    channelBreakdown[code] = {
      ...channelMeta[code],
      ordersCount: chOrders.length,
      piecesCount: chPcs,
      assumedHours: r1(chAssumed),
      actualHours: r1(chActual),
      varianceHours: chVarianceHours,
      variancePct: chVariancePct,
      labourCostLkr: r2(chAssumed * 60 * 10.5),
      goldIssuedGrams: r2(chGoldIssued),
      avgScrapLossPct: chGoldLoss,
    };
  });

  // 7. Monthly Capacity Leak Waterfall (the four leak lines are standing estimates, so they are zero when the month has no orders)
  const leak = (perDay) => (hasData ? r1(totalCraftsmen * workingDaysInMonth * perDay) : 0);
  const earnedStandardOutputHours = totalAssumedHours;
  const loggedBreakHoursMonthly = leak(1.5);
  const benchWaitingMeltingHours = leak(1.85);
  const paceFatigueHours = leak(1.45);
  const unloggedReworkHours = leak(0.65);
  const monthlyCapacityWaterfall = {
    grossShiftHours: monthlyGrossCapacityHours,
    approvedLeavesHours: monthLeaveHoursLost,
    netAvailableShiftHours: monthlyNetAvailableHours,
    mealAndTeaBreaks: loggedBreakHoursMonthly,
    benchWaitingDelay: benchWaitingMeltingHours,
    fatigueSpeedLoss: paceFatigueHours,
    unloggedRework: unloggedReworkHours,
    earnedStandardOutputHours,
    netPlantEfficiency: totalActualHours > 0 ? r1((totalAssumedHours / totalActualHours) * 100) : 0,
    grossUtilization: r1((earnedStandardOutputHours / (monthlyGrossCapacityHours || 1)) * 100)
  };

  // 8. Craftsmen Monthly Ranking - real orders only (no invented hours for benches without orders)
  const craftsmenRanking = craftsmenList.map((c) => {
    const leaveDays = monthLeaves.filter(l => l.craftsmanId === c.id).length;
    const presentDays = Math.max(0, workingDaysInMonth - leaveDays);
    const craftsmanOrders = monthAllocations.filter(a => a.craftsmanId === c.id);
    let assumed = 0;
    let actual = 0;
    craftsmanOrders.forEach(a => {
      const own = a.assumedHours || (a.budgetedSMT / 60) || 0;
      assumed += own;
      actual += (a.actualHours !== null && a.actualHours !== undefined) ? a.actualHours : own;
    });
    const efficiency = actual > 0 ? r1((assumed / actual) * 100) : 0;
    const bonusDays = efficiency >= 85.0 ? Math.round(presentDays * 0.8) : 0;
    const monthlyPay = r2((assumed * 60 * c.minuteRate) + (bonusDays * 450.0));
    return {
      id: c.id,
      name: c.name,
      empNo: c.empNo,
      skillTier: c.skillTier,
      minuteRate: c.minuteRate,
      specialization: c.specialization,
      presentDays,
      leaveDays,
      assumedHours: r1(assumed),
      actualHours: r1(actual),
      varianceHours: r1(actual - assumed),
      efficiency,
      bonusDays,
      monthlyPay
    };
  }).sort((a, b) => b.efficiency - a.efficiency).map((c, i) => ({ rank: i + 1, ...c }));

  // Bonus is what the ranking actually earned (not a fixed 18 days x 63 benches)
  const monthlyBonusesEarned = r2(craftsmenRanking.reduce((sum, c) => sum + c.bonusDays, 0) * 450.0);
  const totalMonthlyLabourCost = r2(monthlyBaseLabourCost + monthlyBonusesEarned);

  // 9. Key Insights & Action Plan (numbers come from this month's data)
  const ext = channelBreakdown.EXTERNAL_SHOP;
  const executiveInsights = hasData ? [
    {
      title: "Melting & Rolling Mill Queue is the #1 Bottleneck",
      impact: `${benchWaitingMeltingHours.toLocaleString()} Hours Lost / Month (est. Rs. ${Math.round(benchWaitingMeltingHours * avgHourlyRate).toLocaleString()} labour value idle)`,
      recommendation: "Introduce pre-melted gold ingots & pre-sized 18K/22K wires at 07:30 AM before craftsmen arrive at 08:00 AM. This alone recovers ~1.5 hours per bench daily."
    },
    {
      title: "13-Hour Shift Fatigue Drop (Hours 10 to 13)",
      impact: "Craftsmen speed drops by 22% after 5:30 PM",
      recommendation: "Assign high-focus filigree and micro-prong stone setting to morning hours (07:00 - 13:00), and assign polishing, tumbling, and blank forming to late afternoon."
    },
    {
      title: `Assumed vs Actual Hours Variance (${variancePct >= 0 ? '+' : ''}${variancePct}%)`,
      impact: `Work Orders taking ${varianceHours} hours ${varianceHours >= 0 ? 'longer' : 'shorter'} than budgeted SMT`,
      recommendation: ext.ordersCount > 0
        ? `External Jeweller B2B orders show ${ext.variancePct >= 0 ? '+' : ''}${ext.variancePct}% variance this month. Quote B2B customers on realistic SMT plus an allowance.`
        : "No external B2B orders this month. Keep quoting B2B customers on realistic SMT plus an allowance."
    },
    {
      title: "Leave Impact on Plant Output",
      impact: `${monthLeaves.length} Approved Leaves Deducted (${monthLeaveHoursLost} Hours)`,
      recommendation: "Stagger craftsman leaves to avoid having more than 3 benches vacant simultaneously in any single section."
    }
  ] : [
    {
      title: "No data for this month",
      impact: "No work orders have been recorded for this month yet.",
      recommendation: "Orders and leaves will appear here as soon as they are entered."
    }
  ];

  res.json({
    period: formattedMonth,
    monthKey: monthQuery,
    hasData,
    availableMonths,
    workforce: {
      totalCraftsmen,
      workingDaysInMonth,
      shiftHoursPerDay
    },
    executiveSummary: {
      monthlyGrossCapacityHours,
      monthLeaveHoursLost,
      monthlyNetAvailableHours,
      absenteeismRate,
      totalOrders,
      totalPiecesProduced,
      totalAssumedHours,
      totalActualHours,
      varianceHours,
      variancePct,
      plantEfficiencyPct: totalActualHours > 0 ? r1((totalAssumedHours / totalActualHours) * 100) : 0,
      totalMonthlyLabourCost,
      monthlyGoldIssuedGrams: r2(monthlyGoldIssuedGrams),
      monthlyGoldReturnedGrams: r2(monthlyGoldReturnedGrams),
      monthlyGoldScrapGrams,
      avgGoldLossPct
    },
    channelBreakdown,
    preciousMetalsSummary,
    monthlyCapacityWaterfall,
    executiveInsights,
    craftsmenRanking: craftsmenRanking,
    allCraftsmenRanking: craftsmenRanking
  });
});

module.exports = router;
