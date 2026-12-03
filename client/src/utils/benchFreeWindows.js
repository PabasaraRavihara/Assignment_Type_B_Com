/**
 * Phase 1: hours-based idle windows + "Free Soon" list.
 * Pure helpers on top of computeCraftsmanSchedules (no new scheduling maths).
 * Free time = real working minutes (breaks + off-shift removed) via countWorkingMinutesBetween.
 */
import {
  computeCraftsmanSchedules,
  countWorkingMinutesBetween,
  addDaysToDateStr
} from './floorTiming';

export const MIN_FREE_OPTIONS = [
  { label: '2h', minutes: 120 },
  { label: '4h', minutes: 240 },
  { label: '8h', minutes: 480 },
  { label: '1 day', minutes: 660 },
  { label: '2 days', minutes: 1320 }
];
export const DEFAULT_MIN_FREE_MINUTES = 240; // 4h

const localNow = () => {
  const d = new Date();
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { dateStr, min: d.getHours() * 60 + d.getMinutes() };
};

const orderKey = (o) => o.id || o._id || o.workOrder;
const isDone = (o) =>
  o.status === 'Completed' ||
  (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== '');

const after = (a, b) => (a.date !== b.date ? a.date > b.date : a.min > b.min);

/** All open orders of one craftsman as {start, end} moments, in queue order */
const timelineFor = (allocations, scheduleMap, craftsmanId) =>
  allocations
    .filter(a => (a.craftsmanId || '').toLowerCase() === (craftsmanId || '').toLowerCase() && !isDone(a))
    .map(a => ({ order: a, meta: scheduleMap.get(orderKey(a)) }))
    .filter(x => x.meta)
    .sort((x, y) => x.meta.queueIndex - y.meta.queueIndex)
    .map(({ order, meta }) => ({
      order,
      meta,
      start: { date: meta.benchStartDate, min: meta.benchStartMin },
      end: { date: meta.etaData?.targetDate || meta.benchStartDate, min: meta.etaData?.targetETAMinutes ?? meta.benchStartMin }
    }));

const mkWindow = (c, from, to, nextOrder, type) => {
  const freeMins = to
    ? countWorkingMinutesBetween(from.date, from.min, to.date, to.min)
    : Infinity;
  return {
    gapId: `fw-${c.id}-${from.date}-${from.min}`,
    craftsmanId: c.id,
    craftsmanName: c.name,
    skillTier: c.skillTier || 'Grade B',
    from,
    to,
    freeMinutes: freeMins,
    availableWorkHours: freeMins === Infinity ? Infinity : +(freeMins / 60).toFixed(1),
    gapStartDate: from.date,
    gapStartMin: from.min,
    gapEndDate: to ? to.date : null,
    nextOrderWO: nextOrder ? (nextOrder.workOrder || nextOrder.id) : null,
    nextOrderDate: nextOrder ? nextOrder.date : null,
    gapType: type
  };
};

/**
 * Free windows (>= minFreeMinutes of working time) per craftsman.
 * Window types:
 *  - NOW_UNTIL_NEXT : from now to the first open order's start
 *  - BETWEEN_ORDERS : from one order's ETA to the next order's start
 *  - AFTER_LAST     : from last order's ETA onward (open-ended, nothing queued)
 */
export const computeFreeWindows = (allocations = [], craftsmen = [], minFreeMinutes = DEFAULT_MIN_FREE_MINUTES) => {
  const scheduleMap = computeCraftsmanSchedules(allocations);
  const now = localNow();
  const out = [];

  (craftsmen || []).forEach(c => {
    const tl = timelineFor(allocations, scheduleMap, c.id);
    const push = (w) => { if (w.freeMinutes >= minFreeMinutes) out.push(w); };

    if (tl.length === 0) {
      push(mkWindow(c, { date: now.dateStr, min: now.min }, null, null, 'AFTER_LAST'));
      return;
    }
    if (after(tl[0].start, { date: now.dateStr, min: now.min })) {
      push(mkWindow(c, { date: now.dateStr, min: now.min }, tl[0].start, tl[0].order, 'NOW_UNTIL_NEXT'));
    }
    for (let i = 0; i < tl.length - 1; i++) {
      if (after(tl[i + 1].start, tl[i].end)) {
        push(mkWindow(c, tl[i].end, tl[i + 1].start, tl[i + 1].order, 'BETWEEN_ORDERS'));
      }
    }
    const last = tl[tl.length - 1];
    push(mkWindow(c, last.end, null, null, 'AFTER_LAST'));
  });

  // Finite windows first (largest first), open-ended ones last
  return out.sort((a, b) => {
    if (a.freeMinutes === Infinity && b.freeMinutes !== Infinity) return 1;
    if (b.freeMinutes === Infinity && a.freeMinutes !== Infinity) return -1;
    return b.freeMinutes - a.freeMinutes;
  });
};

/**
 * "Free Soon": benches whose CURRENT order finishes within `withinMinutes` of working time.
 * Suggestions made from these must be labelled "starts after current order finishes".
 */
export const computeFreeSoon = (allocations = [], craftsmen = [], withinMinutes = 240) => {
  const scheduleMap = computeCraftsmanSchedules(allocations);
  const now = localNow();
  const out = [];

  (craftsmen || []).forEach(c => {
    const tl = timelineFor(allocations, scheduleMap, c.id);
    const current = tl.find(t => !after(t.start, { date: now.dateStr, min: now.min }) && after(t.end, { date: now.dateStr, min: now.min }));
    if (!current) return;
    const minsLeft = countWorkingMinutesBetween(now.dateStr, now.min, current.end.date, current.end.min);
    if (minsLeft > withinMinutes) return;
    const idx = tl.indexOf(current);
    const next = tl[idx + 1] || null;
    out.push({
      craftsmanId: c.id,
      craftsmanName: c.name,
      skillTier: c.skillTier || 'Grade B',
      currentWO: current.order.workOrder || current.order.id,
      freeAt: current.end,
      minutesLeft: minsLeft,
      nextWO: next ? (next.order.workOrder || next.order.id) : null,
      nextStart: next ? next.start : null,
      // working minutes available between this order finishing and the next one starting
      windowMinutes: next
        ? countWorkingMinutesBetween(current.end.date, current.end.min, next.start.date, next.start.min)
        : Infinity
    });
  });
  return out.sort((a, b) => a.minutesLeft - b.minutesLeft);
};

export { addDaysToDateStr };
