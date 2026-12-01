/**
 * Bench Timeline helpers (shared by BenchTimelineView + Dashboard summary cards)
 * Reuses computeCraftsmanSchedules (queue + ETA) from floorTiming.js - no new scheduling maths.
 */
import {
  computeCraftsmanSchedules,
  computeCraftsmanGoldHoldings,
  evaluateDueDateSLA,
  calculateDynamicETA,
  timeStringToMinutes
} from './floorTiming';

export const SHIFT_START_MIN = 7 * 60; // 07:00
export const SHIFT_END_MIN = 20 * 60 + 30; // 20:30

export const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const isDoneOrder = (o) =>
  o.status === 'Completed' || (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== '');

export const isPausedOrder = (o) =>
  !isDoneOrder(o) && (!!o.pausedForUrgent || String(o.status || '').includes('Paused'));

const cmp = (dA, mA, dB, mB) => (dA && dB && dA !== dB ? (dA < dB ? -1 : 1) : mA - mB);

export const shortMetal = (m = 'Gold 22K') => {
  const s = String(m);
  if (/^Gold\s+(\d+K)\s*(\w+)?/i.test(s)) {
    const [, k, tone] = s.match(/^Gold\s+(\d+K)\s*(\w+)?/i);
    return tone ? `${k} ${tone[0]}` : k;
  }
  if (/^Platinum/i.test(s)) return s.replace(/^Platinum/i, 'Pt');
  if (/^Palladium/i.test(s)) return s.replace(/^Palladium/i, 'Pd');
  if (/^Silver/i.test(s)) return s.replace(/^Silver/i, 'Ag');
  return s;
};

export const fmtMins = (mins) => {
  const m = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  return r === 0 ? `${h}h` : `${h}h ${String(r).padStart(2, '0')}m`;
};

export const fmtClock = (min) => {
  const m = Math.round(min);
  const h24 = Math.floor(m / 60) % 24;
  const mm = String(m % 60).padStart(2, '0');
  const ap = h24 >= 12 ? 'PM' : 'AM';
  const h = h24 % 12 || 12;
  return `${h}:${mm} ${ap}`;
};

/**
 * Per-order timeline info: slices per date (so past + future days both draw), status flags.
 */
export const buildOrderInfo = (order, meta, now) => {
  const done = isDoneOrder(order);
  const paused = isPausedOrder(order);
  let slices = meta?.etaData?.dailyBreakdown || [];
  let finishDate = meta?.etaData?.targetDate || meta?.benchStartDate;
  let finishMin = meta?.etaData?.targetETAMinutes ?? 0;

  if (done && order.actualHours !== null && order.actualHours !== undefined && order.actualHours !== '' && meta) {
    const actualSMT = Math.max(15, Math.round(parseFloat(order.actualHours) * 60));
    const eta = calculateDynamicETA(meta.benchStartMin, actualSMT, order.skillTier || 'Grade B', meta.benchStartDate);
    slices = eta.dailyBreakdown || slices;
    finishDate = eta.targetDate || finishDate;
    finishMin = eta.targetETAMinutes;
  }

  const started = meta ? cmp(meta.benchStartDate, meta.benchStartMin, now.dateStr, now.min) <= 0 : false;
  const finishPassed = cmp(finishDate, finishMin, now.dateStr, now.min) < 0;
  const queued = !!meta?.isQueued;
  const running = !done && !paused && !queued && started && !finishPassed;
  const overdue = !done && !paused && started && finishPassed;

  const sla = evaluateDueDateSLA(order, now.dateStr);
  // Late for client: projected finish is after the client due date (or due date already passed)
  const lateForClient = !done && !!order.dueDate && (finishDate > order.dueDate || sla.slaStatus === 'BREACHED');

  let kind = 'queued';
  if (done) kind = 'done';
  else if (paused) kind = 'paused';
  else if (order.isUrgent && (running || overdue)) kind = 'urgent';
  else if (running || overdue) kind = 'running';
  else if (order.isUrgent) kind = 'urgent-queued';

  const workedMins = Math.round(parseFloat(order.pausedWorkedMins) || 0);
  const totalMins = Math.round((order.assumedHours ? parseFloat(order.assumedHours) * 60 : order.budgetedSMT) || 0);
  const remainingMins = meta ? meta.budgetedSMT : Math.max(0, totalMins - workedMins);

  return {
    order,
    meta,
    id: order.id || order._id || order.workOrder,
    done, paused, queued, started, running, overdue, lateForClient, kind, sla,
    slices, finishDate, finishMin, workedMins, totalMins, remainingMins
  };
};

/**
 * Snapshot of every bench: orders (with timeline info), counts and gold by metal.
 */
export const buildBenchSnapshot = (allocations = [], craftsmen = []) => {
  const d = new Date();
  const now = { dateStr: localDateStr(d), min: d.getHours() * 60 + d.getMinutes() };
  const scheduleMap = computeCraftsmanSchedules(allocations);
  const holdings = computeCraftsmanGoldHoldings(allocations, craftsmen);
  const holdMap = new Map(holdings.map(h => [String(h.craftsmanId || '').toUpperCase(), h]));

  const benches = new Map();
  const ensure = (id, name, tier) => {
    const key = String(id || name || 'UNASSIGNED').toUpperCase();
    if (!benches.has(key)) {
      benches.set(key, { id: id || key, key, name: name || id || 'Craftsman', tier: tier || 'Grade B', orders: [] });
    }
    return benches.get(key);
  };
  (craftsmen || []).forEach(c => ensure(c.id, c.name, c.skillTier));

  (allocations || []).forEach(o => {
    const b = ensure(o.craftsmanId, o.craftsmanName, o.skillTier);
    const meta = scheduleMap.get(o.id || o._id || o.workOrder);
    b.orders.push(buildOrderInfo(o, meta, now));
  });

  const list = [];
  benches.forEach(b => {
    b.orders.sort((x, y) => (x.meta?.queueIndex ?? 0) - (y.meta?.queueIndex ?? 0));
    const open = b.orders.filter(i => !i.done);
    b.pausedCount = open.filter(i => i.paused).length;
    b.overdueCount = open.filter(i => i.overdue).length;
    b.lateClientCount = open.filter(i => i.lateForClient).length;
    b.lateCount = open.filter(i => i.overdue || i.lateForClient).length;
    b.urgentRunning = open.filter(i => i.order.isUrgent && (i.running || i.overdue)).length;
    b.current = open.find(i => i.kind === 'urgent' || i.kind === 'running') || null;
    b.busy = !!b.current;
    b.openCount = open.length;
    const h = holdMap.get(b.key);
    b.byMetal = h ? h.byMetal : {};
    b.goldInHand = h ? h.totalGoldInHandGrams : 0;
    list.push(b);
  });

  const allOpen = list.flatMap(b => b.orders.filter(i => !i.done));
  const metalTotals = {};
  list.forEach(b => Object.entries(b.byMetal || {}).forEach(([m, g]) => {
    if (g > 0.0005) metalTotals[m] = (metalTotals[m] || 0) + g;
  }));

  return {
    now,
    benches: list,
    totals: {
      benches: list.length,
      busy: list.filter(b => b.busy).length,
      idle: list.filter(b => !b.busy).length,
      pausedOrders: allOpen.filter(i => i.paused).length,
      lateOrders: allOpen.filter(i => i.overdue || i.lateForClient).length,
      overdueOrders: allOpen.filter(i => i.overdue).length,
      urgentRunning: allOpen.filter(i => i.order.isUrgent && (i.running || i.overdue) ).length
    },
    metalTotals
  };
};

/** Matching rule shared by dashboard cards and timeline filters */
export const benchMatchesFilter = (b, filter) => {
  switch (filter) {
    case 'paused': return b.pausedCount > 0;
    case 'late': return b.lateCount > 0;
    case 'overdue': return b.overdueCount > 0;
    case 'client': return b.lateClientCount > 0;
    case 'urgent': return b.urgentRunning > 0;
    case 'busy': return b.busy;
    case 'idle': return !b.busy;
    case 'metal': return Object.values(b.byMetal || {}).some(g => g > 0.0005);
    default: return true;
  }
};

/** Next order (same craftsman + metal, still open, has gold to issue) that can receive leftover gold */
export const getNextGoldOrder = (order, allocations = []) => {
  const same = (o) => String(o.craftsmanId || '').toUpperCase() === String(order.craftsmanId || '').toUpperCase()
    && (o.metalType || 'Gold 22K') === (order.metalType || 'Gold 22K');
  const qKey = (o) => [
    o.date || '9999-12-31',
    String(timeStringToMinutes(o.orderGivenTime || o.dispatchTime || o.orderStartTime, 435)).padStart(5, '0'),
    o.createdAt || ''
  ].join('|');
  const myId = order.id || order._id;
  const myKey = qKey(order);
  const cands = allocations
    .filter(o => (o.id || o._id) !== myId && same(o) && !isDoneOrder(o) && (parseFloat(o.goldIssuedGrams) || 0) > 0)
    .filter(o => qKey(o) >= myKey)
    .sort((a, b) => qKey(a).localeCompare(qKey(b)));
  for (const o of cands) {
    const need = (parseFloat(o.goldIssuedGrams) || 0) - (parseFloat(o.goldOffsetGrams) || 0);
    if (need > 0.005) return { order: o, needGrams: parseFloat(need.toFixed(3)) };
  }
  return null;
};
