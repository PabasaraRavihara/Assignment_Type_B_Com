import { computeCraftsmanSchedules, computeCraftsmanIdleGaps, evaluateDueDateSLA } from './floorTiming';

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
    .filter(b => b.hours <= gap.availableWorkHours)
    .filter(b => b.meta.isQueued || b.meta.benchStartDate > gap.gapStartDate)
    .sort((a, b) => (a.order.dueDate || '9999').localeCompare(b.order.dueDate || '9999') || b.hours - a.hours);

export const buildReassignPayload = (gap) => ({
  craftsmanId: gap.craftsmanId,
  date: gap.gapStartDate
});

export const buildRadar = (allocations, craftsmen, todayStr = today0()) => {
  const backlog = getBacklogOrders(allocations, todayStr);
  const gaps = computeCraftsmanIdleGaps(allocations, craftsmen, todayStr)
    .filter(g => g.freeDays >= 2);
  return {
    backlog,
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
