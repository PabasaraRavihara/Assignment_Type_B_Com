/**
 * Phase 2: Smart Insert + what-if preview.
 * For one craftsman, try the new order at every allowed queue position, run the REAL scheduler
 * (computeCraftsmanSchedules) on each simulated queue and compare ETA vs due date.
 * Nothing is saved here - callers get a preview + the exact PUT payloads (queueRank) to apply.
 */
import { computeCraftsmanSchedules, timeStringToMinutes } from './floorTiming';

const keyOf = (o) => o.id || o._id || o.workOrder;
const isDone = (o) =>
  o.status === 'Completed' ||
  (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== '');

const nowInfo = () => {
  const d = new Date();
  return {
    dateStr: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    min: d.getHours() * 60 + d.getMinutes()
  };
};

const lateByDays = (eta, due) => {
  if (!due || !eta || eta <= due) return 0;
  return Math.round((Date.UTC(...eta.split('-').map((v, i) => (i === 1 ? v - 1 : +v))) -
    Date.UTC(...due.split('-').map((v, i) => (i === 1 ? v - 1 : +v)))) / 86400000);
};

/** Current queue of one craftsman exactly as the scheduler sees it today */
export const getCraftsmanQueue = (allocations, craftsmanId) => {
  const mine = allocations.filter(a => (a.craftsmanId || '').toLowerCase() === (craftsmanId || '').toLowerCase());
  const sched = computeCraftsmanSchedules(mine);
  return mine
    .map(o => ({ order: o, meta: sched.get(keyOf(o)) }))
    .filter(x => x.meta)
    .sort((a, b) => a.meta.queueIndex - b.meta.queueIndex);
};

/**
 * @param newOrder  { id, workOrder, craftsmanId, skillTier, assumedHours, dueDate }
 * @returns { options:[{position, label, rows, lateCount, shiftedCount, ok}], recommended, locked }
 */
export const previewSmartInsert = (allocations, craftsmanId, newOrder) => {
  const now = nowInfo();
  const queue = getCraftsmanQueue(allocations, craftsmanId);
  const done = queue.filter(q => q.meta.isCompleted || isDone(q.order));
  const open = queue.filter(q => !(q.meta.isCompleted || isDone(q.order)));

  // Orders already on the bench (started, not finished) are never interrupted.
  const started = (q) =>
    q.meta.benchStartDate < now.dateStr ||
    (q.meta.benchStartDate === now.dateStr && q.meta.benchStartMin <= now.min);
  let locked = 0;
  while (locked < open.length && started(open[locked]) && !open[locked].meta.isQueued) locked++;
  // if an urgent/paused order sits at the head, the scheduler logic already pins it; keep it simple
  const options = [];

  for (let pos = locked; pos <= open.length; pos++) {
    const seq = [...done.map(d => d.order), ...open.slice(0, pos).map(o => o.order), null, ...open.slice(pos).map(o => o.order)];
    const candidate = {
      ...newOrder,
      id: newOrder.id || '__NEW__',
      craftsmanId,
      status: 'Pending',
      actualHours: null,
      date: newOrder.date || now.dateStr,
      // 07:00 given time => it simply follows the previous order's finish (cursor)
      orderGivenTime: newOrder.orderGivenTime || '07:00 AM',
      queueRank: undefined
    };
    const sim = seq.map((o, i) => ({ ...(o || candidate), queueRank: i + 1 }));
    const sched = computeCraftsmanSchedules(sim);

    const rows = sim
      .filter(o => !(o.status === 'Completed' || isDone(o)))
      .map(o => {
        const m = sched.get(keyOf(o));
        const eta = m?.etaData?.targetDate || m?.benchStartDate;
        const isNew = keyOf(o) === candidate.id;
        const before = isNew ? null : open.find(x => keyOf(x.order) === keyOf(o))?.meta?.etaData?.targetDate;
        return {
          id: keyOf(o),
          workOrder: o.workOrder || o.id,
          isNew,
          dueDate: o.dueDate || null,
          eta,
          etaBefore: before,
          lateDays: lateByDays(eta, o.dueDate),
          moved: !isNew && before && eta !== before
        };
      });

    options.push({
      position: pos,
      label: pos === open.length ? 'At the end of the queue' : `Before ${open[pos].order.workOrder || open[pos].order.id}`,
      rows,
      lateCount: rows.filter(r => r.lateDays > 0).length,
      shiftedCount: rows.filter(r => r.moved).length,
      tightCount: rows.filter(r => r.dueDate && r.lateDays === 0 && r.eta === r.dueDate).length, // zero buffer
      sequenceIds: sim.map(keyOf),
      ok: rows.every(r => r.lateDays === 0)
    });
  }

  // Best = fewest late orders, then fewest zero-buffer orders; among equals, least disturbance (fewest shifted, i.e. latest position).
  const recommended = [...options].sort((a, b) =>
    a.lateCount - b.lateCount || a.tightCount - b.tightCount || a.shiftedCount - b.shiftedCount || b.position - a.position)[0] || null;

  return { options, recommended, locked, anyFeasible: options.some(o => o.ok) };
};

/**
 * After an order is MOVED to another bench (Radar "Assign here"): if that bench already uses manual ranks,
 * re-number its whole queue in the natural (date/time) order so the moved order lands inside its gap.
 * Returns [{id, queueRank}] for PUT /allocations/queue-order, or null when the bench has no manual ranks.
 */
export const buildRanksAfterMove = (allocations, destCraftsmanId, moved, patch = {}) => {
  const same = (a) => (a.craftsmanId || '').toLowerCase() === (destCraftsmanId || '').toLowerCase();
  const movedKey = keyOf(moved);
  if (!allocations.some(a => same(a) && a.queueRank !== null && a.queueRank !== undefined)) return null;

  // Existing manual order stays exactly as it is...
  const queue = getCraftsmanQueue(allocations.filter(a => keyOf(a) !== movedKey), destCraftsmanId);
  // ...and the moved order is slotted in by its start moment (before the first order that starts later).
  const mDate = patch.date || moved.date;
  const mMin = timeStringToMinutes(patch.orderGivenTime || patch.dispatchTime || moved.orderGivenTime || moved.dispatchTime, 420);
  let at = queue.findIndex(q =>
    !(q.meta.isCompleted || isDone(q.order)) &&
    (q.meta.benchStartDate > mDate || (q.meta.benchStartDate === mDate && q.meta.benchStartMin > mMin)));
  if (at === -1) at = queue.length;
  const ids = queue.map(q => keyOf(q.order));
  ids.splice(at, 0, movedKey);
  return ids.map((id, i) => ({ id, queueRank: i + 1 }));
};

/**
 * PUT payloads that make the chosen option real. Every order of the craftsman gets a queueRank
 * (1..n) so the scheduler comparator stays a total order; the new order also gets the craftsman.
 */
export const buildInsertUpdates = (option, craftsmanId, newOrderId) =>
  option.sequenceIds.map((id, i) => ({
    id,
    body: id === newOrderId || id === '__NEW__'
      ? { craftsmanId, queueRank: i + 1 }
      : { queueRank: i + 1 }
  }));
