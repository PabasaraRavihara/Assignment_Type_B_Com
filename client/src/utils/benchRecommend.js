/**
 * Recommend a craftsman for a NEW order (dispatch form).
 * For every eligible craftsman it runs the Smart Insert preview (real scheduler, every queue position)
 * and ranks the best position of each bench.
 *
 * Eligible = skill tier is at least the design's tier, and not on leave on the dispatch date.
 * Rank (best first): fewest late orders -> fewest zero-buffer orders -> fewest existing orders pushed back
 *                    -> closest tier match (do not waste a Grade A on a Grade C design) -> earliest ETA.
 */
import { previewSmartInsert } from './benchSmartInsert';

const TIER = { 'Grade A': 3, 'Grade B': 2, 'Grade C': 1 };

const daysBetween = (a, b) => {
  if (!a || !b) return null;
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
};

const onLeave = (leaves, craftsmanId, date) =>
  (leaves || []).some(l =>
    (l.craftsmanId || '').toLowerCase() === (craftsmanId || '').toLowerCase() &&
    l.date === date && !l.isDeleted && !['Rejected', 'Cancelled'].includes(l.status));

/**
 * @param order { workOrder, designTier, assumedHours, dueDate, date, time }
 * @returns { results:[...top N], examined, skippedTier, skippedLeave }
 */
export const recommendCraftsmen = (allocations = [], craftsmen = [], leaves = [], order, topN = 5) => {
  const need = TIER[order.designTier] || 2;
  let skippedTier = 0, skippedLeave = 0, examined = 0;
  const all = [];

  (craftsmen || []).forEach(c => {
    if ((TIER[c.skillTier] || 2) < need) { skippedTier++; return; }
    if (onLeave(leaves, c.id, order.date)) { skippedLeave++; return; }
    examined++;

    const preview = previewSmartInsert(allocations, c.id, {
      workOrder: order.workOrder,
      skillTier: c.skillTier || 'Grade B',
      assumedHours: order.assumedHours,
      dueDate: order.dueDate || null,
      date: order.date,
      orderGivenTime: order.time,
      dispatchTime: order.time
    });
    const opt = preview.recommended;
    if (!opt) return;
    const me = opt.rows.find(r => r.isNew);
    all.push({
      craftsmanId: c.id,
      craftsmanName: c.name,
      skillTier: c.skillTier || 'Grade B',
      option: opt,
      position: opt.position,
      label: opt.label,
      eta: me?.eta || null,
      bufferDays: order.dueDate && me?.eta ? daysBetween(me.eta, order.dueDate) : null,
      lateCount: opt.lateCount,
      tightCount: opt.tightCount,
      shiftedCount: opt.shiftedCount,
      openOrders: Math.max(0, opt.rows.length - 1),
      tierGap: (TIER[c.skillTier] || 2) - need
    });
  });

  all.sort((a, b) =>
    a.lateCount - b.lateCount ||
    a.tightCount - b.tightCount ||
    a.shiftedCount - b.shiftedCount ||
    a.tierGap - b.tierGap ||
    String(a.eta).localeCompare(String(b.eta)));

  return { results: all.slice(0, topN), examined, skippedTier, skippedLeave, totalOk: all.filter(r => r.lateCount === 0).length };
};
