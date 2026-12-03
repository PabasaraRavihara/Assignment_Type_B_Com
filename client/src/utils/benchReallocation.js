import { computeCraftsmanSchedules, evaluateDueDateSLA, formatMinutesToTime, addDaysToDateStr } from './floorTiming';
import { computeFreeWindows, computeFreeSoon, DEFAULT_MIN_FREE_MINUTES } from './benchFreeWindows';

const TIER = { 'Grade A': 3, 'Grade B': 2, 'Grade C': 1 };
const today0 = () => new Date().toISOString().split('T')[0];

export const getBacklogOrders = (allocations = [], todayStr = today0()) => {
  const sched = computeCraftsmanSchedules(allocations);
  const out = [];
  allocations.forEach(order => {
    const meta = sched.get(order.id || order._id || order.workOrder);
    if (!meta || meta.isCompleted) return;
    const notStarted = meta.isQueued || meta.benchStartDate > todayStr;
    if (!notStarted) return;
    const etaDate = meta.etaData?.targetDate || meta.benchStartDate;
    const lateVsDue = !!order.dueDate && etaDate > order.dueDate;
    const sla = evaluateDueDateSLA(order, todayStr).slaStatus;
    const atRisk = meta.isQueued || lateVsDue || sla === 'BREACHED' || sla === 'DUE_TODAY' || sla === 'CRITICAL_SOON';
    if (atRisk) out.push({ order, meta, hours: meta.budgetedHours, etaDate, lateVsDue, sla });
  });
  return out;
};

export const suggestForGap = (gap, backlog = []) =>
  backlog
    .filter(b => (b.order.craftsmanId || '').toLowerCase() !== (gap.craftsmanId || '').toLowerCase())
    .filter(b => (TIER[gap.skillTier] || 2) >= (TIER[b.order.skillTier] || 2))
    .filter(b => b.hours * 60 <= (gap.freeMinutes ?? gap.availableWorkHours * 60))
    .filter(b => b.meta.isQueued || b.meta.benchStartDate > gap.gapStartDate ||
      (b.meta.benchStartDate === gap.gapStartDate && b.meta.benchStartMin > (gap.gapStartMin ?? 0)))
    .sort((a, b) => (a.order.dueDate || '9999').localeCompare(b.order.dueDate || '9999') || b.hours - a.hours);

// Same-day gaps (e.g. free from 2:00 PM) need a start time too, otherwise the scheduler
// would put the order at the front of the queue instead of inside the gap.
export const buildReassignPayload = (gap) => {
  let date = gap.gapStartDate;
  let min = Math.max(gap.gapStartMin ?? 420, 420);
  if (min >= 20 * 60 + 30) { date = addDaysToDateStr(date, 1); min = 420; }
  return {
    craftsmanId: gap.craftsmanId,
    date,
    orderGivenTime: formatMinutesToTime(min)
  };
};

export const buildRadar = (allocations, craftsmen, todayStr = today0(), minFreeMinutes = DEFAULT_MIN_FREE_MINUTES) => {
  const backlog = getBacklogOrders(allocations, todayStr);
  const gaps = computeFreeWindows(allocations, craftsmen, minFreeMinutes);
  const freeSoon = computeFreeSoon(allocations, craftsmen, 240).map(f => ({
    ...f,
    // window opens only after the current order finishes, so label it that way in the UI
    suggestions: suggestForGap({
      craftsmanId: f.craftsmanId, skillTier: f.skillTier,
      gapStartDate: f.freeAt.date, gapStartMin: f.freeAt.min,
      freeMinutes: f.windowMinutes
    }, backlog)
  }));
  return {
    backlog,
    freeSoon,
    gaps: gaps.map(g => ({ ...g, suggestions: suggestForGap(g, backlog) })),
    alerts: allocations
      .map(o => ({ o, sla: evaluateDueDateSLA(o, todayStr) }))
      .filter(x =>
        x.o.channel === 'EXTERNAL_SHOP' &&
        ['BREACHED', 'DUE_TODAY', 'CRITICAL_SOON'].includes(x.sla.slaStatus)
      )
      .sort((a, b) => a.sla.daysRemaining - b.sla.daysRemaining)
  };
};
