/**
- Ashadi Jewellers - Metallurgical Floor Timing & Calculation Utilities
- Shared helper module to eliminate circular dependencies across React components.
 */

// Comprehensive precious metals and alloy master catalogue
export const STANDARD_METALS = [
  { id: 'Gold 24K', label: '🟡 Gold 24K (Pure 999.9 Bullion • Ceiling 5.0%)', family: 'HighGold', ceiling: 5.0 },
  { id: 'Gold 22K', label: '🟡 Gold 22K (Standard 916 Sovereign • Ceiling 3.75%)', family: 'HighGold', ceiling: 3.75 },
  { id: 'Gold 18K Yellow', label: '🟡 Gold 18K Yellow (750 Standard • Ceiling 5.0%)', family: 'CommercialGold', ceiling: 5.0 },
  { id: 'Gold 18K White', label: '❄️ Gold 18K White (750 Nickel/Palladium • Ceiling 5.0%)', family: 'CommercialGold', ceiling: 5.0 },
  { id: 'Gold 18K Rose', label: '🌸 Gold 18K Rose (750 Pink Copper • Ceiling 5.0%)', family: 'CommercialGold', ceiling: 5.0 },
  { id: 'Gold 14K Yellow', label: '🟡 Gold 14K Yellow (585 Export Grade • Ceiling 5.0%)', family: 'ModernGold', ceiling: 5.0 },
  { id: 'Gold 14K White', label: '❄️ Gold 14K White (585 Rhodium Finish • Ceiling 5.0%)', family: 'ModernGold', ceiling: 5.0 },
  { id: 'Gold 14K Rose', label: '🌸 Gold 14K Rose (585 Modern Pink • Ceiling 5.0%)', family: 'ModernGold', ceiling: 5.0 },
  { id: 'Gold 9K', label: '🟡 Gold 9K (375 British Standard • Ceiling 5.0%)', family: 'ModernGold', ceiling: 5.0 },
  { id: 'Platinum 950', label: '💎 Platinum 950 (High-Purity 1768°C • Ceiling 5.0% • Grade A)', family: 'Platinum', ceiling: 5.0 },
  { id: 'Platinum 900', label: '💎 Platinum 900 (10% Iridium Master • Ceiling 5.0% • Grade A)', family: 'Platinum', ceiling: 5.0 },
  { id: 'Palladium 950', label: '💍 Palladium 950 (Hypoallergenic Luxury • Ceiling 5.0%)', family: 'Platinum', ceiling: 5.0 },
  { id: 'Silver 925', label: '⚪ Silver 925 (Sterling Silver • Ceiling 10.0%)', family: 'Silver', ceiling: 10.0 },
  { id: 'Silver 999', label: '⚪ Silver 999 (Fine Pure Silver • Ceiling 10.0%)', family: 'Silver', ceiling: 10.0 },
];

export const getMetalScrapCeiling = (metal) => {
  // Allowed wastage %: Gold 22K = 3.75%, other Gold = 5%, Silver = 10%, all other metals = 5%
  if (!metal) return 3.75; // default metal is Gold 22K
  const found = STANDARD_METALS.find(m => m.id === metal || m.id.toLowerCase() === metal.toLowerCase());
  if (found) return found.ceiling;
  const lower = String(metal).toLowerCase();
  if (lower.includes('silver')) return 10;
  if (lower.includes('22k')) return 3.75;
  return 5; // other gold (24K/18K/14K/9K), platinum, palladium and every other metal
};

// Scheduled factory breaks in 12-hour shift (minutes from midnight)
export const FACTORY_BREAKS = [
  { name: 'Plant Breakfast Interval', start: 8 * 60 + 30, end: 9 * 60, duration: 30 },
  { name: 'Morning Tea', start: 10 * 60 + 30, end: 10 * 60 + 45, duration: 15 },
  { name: 'Plant Lunch & Interval', start: 13 * 60, end: 13 * 60 + 45, duration: 45 },
  { name: 'Evening Tea', start: 16 * 60, end: 16 * 60 + 30, duration: 30 },
  { name: 'Night Dinner & OT Interval', start: 19 * 60 + 15, end: 19 * 60 + 45, duration: 30 }
];

export const formatMinutesToTime = (totalMinutes) => {
  if (isNaN(totalMinutes) || totalMinutes === null || totalMinutes === undefined) return '05:00 PM';
  const m = Math.round(totalMinutes);
  let hours = Math.floor(m / 60) % 24;
  const mins = m % 60;
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const minsStr = mins < 10 ? `0${mins}` : mins;
  const hoursStr = hours < 10 ? `0${hours}` : hours;
  return `${hoursStr}:${minsStr} ${ampm}`;
};

export const timeStringToMinutes = (timeStr, defaultMinutes = 510) => {
  if (!timeStr) return defaultMinutes;
  const str = String(timeStr).trim();
  const match = str.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i);
  if (!match) return defaultMinutes;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const ampm = match[3] ? match[3].toLowerCase() : null;
  if (isNaN(h) || isNaN(m)) return defaultMinutes;
  if (ampm === 'pm' && h < 12) h += 12;
  if (ampm === 'am' && h === 12) h = 0;
  return h * 60 + m;
};

export const getActiveBreak = (minuteOfDay) => {
  if (isNaN(minuteOfDay)) return null;
  return FACTORY_BREAKS.find(b => minuteOfDay >= b.start && minuteOfDay < b.end);
};

export const formatDurationMinutes = (totalMinutes) => {
  if (isNaN(totalMinutes) || totalMinutes === null || totalMinutes === undefined || totalMinutes <= 0) {
    return '0m';
  }
  const mins = Math.round(totalMinutes);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) {
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${m}m`;
};

export const addDaysToDateStr = (baseDateStr, offsetDays) => {
  if (!baseDateStr) return null;
  try {
    const parts = String(baseDateStr).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offsetDays));
    return utc.toISOString().split('T')[0];
  } catch (e) {
    return null;
  }
};

export const calculateDynamicETA = (startMinutes, budgetedSMT, skillTier, startDate = null) => {
  let speedMultiplier = 1.0;
  if (skillTier === 'Grade A') speedMultiplier = 1.10;
  else if (skillTier === 'Grade C') speedMultiplier = 0.85;

  const numSMT = parseFloat(budgetedSMT);
  const validSMT = isNaN(numSMT) || numSMT <= 0 ? 60 : numSMT;
  const requiredWorkMinutes = Math.max(15, Math.round(validSMT / speedMultiplier));

  const SHIFT_START = 7 * 60; // 07:00 AM
  const SHIFT_END = 20 * 60 + 30; // 08:30 PM

  let currentMin = isNaN(startMinutes) ? 510 : startMinutes;
  if (currentMin < SHIFT_START) currentMin = SHIFT_START;
  
  let dayOffset = 0;
  if (currentMin >= SHIFT_END) {
    dayOffset += 1;
    currentMin = SHIFT_START;
  }

  let workDone = 0;
  let totalBreakMinutesEncountered = 0;
  const encounteredBreakNames = new Set();
  const daysMap = {};

  while (workDone < requiredWorkMinutes && dayOffset < 14) {
    if (!daysMap[dayOffset]) {
      daysMap[dayOffset] = {
        dayOffset,
        dateStr: addDaysToDateStr(startDate, dayOffset),
        workMinutes: 0,
        breakMinutes: 0,
        startMin: currentMin,
        endMin: currentMin
      };
    }

    if (currentMin >= SHIFT_END) {
      dayOffset += 1;
      currentMin = SHIFT_START;
      continue;
    }

    const activeB = FACTORY_BREAKS.find(b => currentMin >= b.start && currentMin < b.end);
    if (activeB) {
      totalBreakMinutesEncountered += 1;
      encounteredBreakNames.add(activeB.name);
      daysMap[dayOffset].breakMinutes += 1;
    } else {
      workDone += 1;
      daysMap[dayOffset].workMinutes += 1;
    }
    daysMap[dayOffset].endMin = currentMin + 1;
    currentMin += 1;
  }

  const dailyBreakdown = Object.values(daysMap).map(d => ({
    ...d,
    workHours: parseFloat((d.workMinutes / 60).toFixed(2)),
    breakHours: parseFloat((d.breakMinutes / 60).toFixed(2)),
    startTimeStr: formatMinutesToTime(d.startMin),
    endTimeStr: formatMinutesToTime(d.endMin)
  }));

  const timeOnly = formatMinutesToTime(currentMin);
  let targetETATime;
  if (dayOffset === 0) {
    targetETATime = timeOnly;
  } else if (dayOffset === 1) {
    targetETATime = `Tomorrow ${timeOnly}`;
  } else {
    targetETATime = `+${dayOffset}d ${timeOnly}`;
  }

  const targetDate = startDate ? addDaysToDateStr(startDate, dayOffset) : null;
  const todayWorkHours = dailyBreakdown[0]?.workHours || parseFloat((requiredWorkMinutes / 60).toFixed(2));
  const rolloverWorkHours = dailyBreakdown.slice(1).reduce((sum, d) => sum + d.workHours, 0);

  return {
    targetETAMinutes: currentMin,
    targetETATime,
    timeOnly,
    dayOffset,
    targetDate,
    requiredWorkMinutes,
    totalBreakMinutesEncountered,
    breakSummary: Array.from(encounteredBreakNames).join(' + '),
    speedMultiplier,
    isMultiDay: dayOffset > 0,
    dailyBreakdown,
    todayWorkHours,
    rolloverWorkHours: parseFloat(rolloverWorkHours.toFixed(2))
  };
};

export const getDaySliceForOrder = (order, targetDateStr) => {
  if (!order || !targetDateStr) return null;
  const smtMins = order.budgetedSMT || (order.assumedHours ? order.assumedHours * 60 : 240);
  const startMin = timeStringToMinutes(order.dispatchTime || order.orderStartTime, 435);
  const eta = calculateDynamicETA(startMin, smtMins, order.skillTier || 'Grade B', order.date || targetDateStr);
  
  const foundSlice = eta.dailyBreakdown.find(d => d.dateStr === targetDateStr);
  if (!foundSlice) {
    if (order.date === targetDateStr) {
      return {
        workHours: eta.todayWorkHours,
        totalOrderHours: order.assumedHours || parseFloat((smtMins / 60).toFixed(2)),
        isFirstDay: true,
        isRollover: false,
        dayOffset: 0,
        startTimeStr: order.dispatchTime || '07:15 AM',
        endTimeStr: eta.targetETATime,
        eta
      };
    }
    return null;
  }

  return {
    workHours: foundSlice.workHours,
    totalOrderHours: order.assumedHours || parseFloat((smtMins / 60).toFixed(2)),
    isFirstDay: foundSlice.dayOffset === 0,
    isRollover: foundSlice.dayOffset > 0,
    dayOffset: foundSlice.dayOffset,
    rolloverFromDate: foundSlice.dayOffset > 0 ? order.date : null,
    startTimeStr: foundSlice.startTimeStr,
    endTimeStr: foundSlice.endTimeStr,
    eta
  };
};

const compareDateAndMinute = (dateA, minA, dateB, minB) => {
  if (dateA && dateB && dateA !== dateB) {
    return dateA < dateB ? -1 : 1;
  }
  return minA - minB;
};

export const diffDaysBetween = (dateStart, dateEnd) => {
  if (!dateStart || !dateEnd) return 0;
  const pA = String(dateStart).split('-').map(Number);
  const pB = String(dateEnd).split('-').map(Number);
  if (pA.length !== 3 || pB.length !== 3 || pA.some(isNaN) || pB.some(isNaN)) return 0;
  const msA = Date.UTC(pA[0], pA[1] - 1, pA[2]);
  const msB = Date.UTC(pB[0], pB[1] - 1, pB[2]);
  return Math.round((msB - msA) / 86400000);
};

const getLocalNow = () => {
  const d = new Date();
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { dateStr, min: d.getHours() * 60 + d.getMinutes() };
};

export const computeCraftsmanSchedules = (allocations = []) => {
  const scheduleMap = new Map();
  if (!allocations || allocations.length === 0) return scheduleMap;
  const nowInfo = getLocalNow();

  const byCraftsman = new Map();
  allocations.forEach(a => {
    const key = (a.craftsmanId || a.craftsmanName || 'UNASSIGNED').toLowerCase();
    if (!byCraftsman.has(key)) byCraftsman.set(key, []);
    byCraftsman.get(key).push(a);
  });

  byCraftsman.forEach((orders) => {
    const sorted = [...orders].sort((x, y) => {
      // Manual position (Smart Insert): ranked orders first (by rank), unranked after them in natural order.
      const rX = x.queueRank, rY = y.queueRank;
      const hasX = rX !== null && rX !== undefined, hasY = rY !== null && rY !== undefined;
      if (hasX && hasY) { if (rX !== rY) return rX - rY; }
      else if (hasX !== hasY) return hasX ? -1 : 1;
      const dX = x.date || '9999-12-31';
      const dY = y.date || '9999-12-31';
      if (dX !== dY) return dX.localeCompare(dY);
      const tX = timeStringToMinutes(x.orderGivenTime || x.dispatchTime || x.orderStartTime, 435);
      const tY = timeStringToMinutes(y.orderGivenTime || y.dispatchTime || y.orderStartTime, 435);
      if (tX !== tY) return tX - tY;
      return (x.createdAt || '').localeCompare(y.createdAt || '');
    });

    // URGENT orders (open or already finished) sit in front of the craftsman's unfinished normal orders,
    // so an interrupted order stays behind the urgent job that interrupted it.
    const isDoneOrder = (o) => o.status === 'Completed' || (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== '');
    const firstOpenNormal = sorted.find(o => !o.isUrgent && !isDoneOrder(o));
    if (firstOpenNormal && sorted.some(o => o.isUrgent)) {
      const pulled = sorted.filter(o => o.isUrgent && (o.date || '9999-12-31') >= (firstOpenNormal.date || '9999-12-31'));
      if (pulled.length > 0) {
        const rest = sorted.filter(o => !pulled.includes(o));
        const at = rest.indexOf(firstOpenNormal);
        sorted.splice(0, sorted.length, ...rest.slice(0, at), ...pulled, ...rest.slice(at));
      }
    }

    let cursorDate = null;
    let cursorMin = 420;
    let prevOrderUncompleted = false;
    let prevOrderOverdue = false;

    sorted.forEach((order, queueIdx) => {
      const givenDate = order.date || new Date().toISOString().split('T')[0];
      const defaultStartMin = 7 * 60 + Math.min(30, (queueIdx % 10) * 3);
      const givenMin = timeStringToMinutes(order.orderGivenTime || order.dispatchTime || order.orderStartTime, defaultStartMin);
      const orderGivenTimeStr = formatMinutesToTime(givenMin);

      const explicitAssumed = parseFloat(order.assumedHours);
      let budgetedHours = (!isNaN(explicitAssumed) && explicitAssumed > 0)
        ? explicitAssumed
        : (order.budgetedSMT ? order.budgetedSMT / 60 : 4.0);
      let budgetedSMT = Math.round(budgetedHours * 60);
      // Work already done before an urgent order interrupted this one: only the remaining time is scheduled
      const workedBefore = !isDoneOrder(order) ? Math.max(0, parseFloat(order.pausedWorkedMins) || 0) : 0;
      if (workedBefore > 0) {
        budgetedSMT = Math.max(15, budgetedSMT - Math.round(workedBefore));
        budgetedHours = budgetedSMT / 60;
      }

      let benchStartDate = givenDate;
      let benchStartMin = givenMin;
      if (queueIdx > 0 && cursorDate) {
        if (compareDateAndMinute(givenDate, givenMin, cursorDate, cursorMin) < 0) {
          benchStartDate = cursorDate;
          benchStartMin = cursorMin;
        }
      }
      // Resumed after an urgent interruption: the remaining work starts from the resume moment
      if (order.resumeAtDate && order.resumeAtMin !== undefined && order.resumeAtMin !== null
          && !isDoneOrder(order) && !String(order.status || '').includes('Paused')) {
        if (compareDateAndMinute(benchStartDate, benchStartMin, order.resumeAtDate, order.resumeAtMin) < 0) {
          benchStartDate = order.resumeAtDate;
          benchStartMin = order.resumeAtMin;
        }
      }
      const benchStartTimeStr = formatMinutesToTime(benchStartMin);

      const etaData = calculateDynamicETA(benchStartMin, budgetedSMT, order.skillTier || 'Grade B', benchStartDate);
      const isCompleted = order.status === 'Completed' || (order.actualHours !== null && order.actualHours !== undefined && order.actualHours !== '');

      if (isCompleted && order.actualHours !== null && order.actualHours !== undefined && order.actualHours !== '') {
        const actualSMT = Math.max(15, Math.round(parseFloat(order.actualHours) * 60));
        const actualEta = calculateDynamicETA(benchStartMin, actualSMT, order.skillTier || 'Grade B', benchStartDate);
        cursorDate = actualEta.targetDate || benchStartDate;
        cursorMin = actualEta.targetETAMinutes;
            } else {
        cursorDate = etaData.targetDate || benchStartDate;
        cursorMin = etaData.targetETAMinutes;
        // Overdue: planned finish time already passed, so the next order cannot start before NOW
        if (compareDateAndMinute(cursorDate, cursorMin, nowInfo.dateStr, nowInfo.min) < 0) {
          cursorDate = nowInfo.dateStr;
          cursorMin = nowInfo.min;
          if (cursorMin >= 20 * 60 + 30) {
            cursorDate = addDaysToDateStr(cursorDate, 1);
            cursorMin = 7 * 60;
          }
        }
      }

      let punctuality = 'ON_TRACK';
      let punctualityLabel = 'On Track';
      let punctualityColor = '#10b981';

      if (isCompleted) {
        const actualH = parseFloat(order.actualHours) || budgetedHours;
        const diffH = parseFloat((actualH - budgetedHours).toFixed(2));
        if (diffH < -0.1) {
          punctuality = 'EARLY';
          punctualityLabel = `Early by ${formatDurationMinutes(Math.abs(Math.round(diffH * 60)))}`;
          punctualityColor = '#38bdf8';
        } else if (diffH > 0.1) {
          punctuality = 'LATE';
          punctualityLabel = `Late by ${formatDurationMinutes(Math.round(diffH * 60))}`;
          punctualityColor = '#f59e0b';
        } else {
          punctuality = 'ON_TIME';
          punctualityLabel = 'Delivered On Time';
          punctualityColor = '#10b981';
        }
      } else if (queueIdx > 0 && prevOrderUncompleted) {
        punctuality = 'QUEUED';
        punctualityLabel = prevOrderOverdue
          ? `In Queue (#${queueIdx + 1} • Delayed by Prev)`
          : `In Queue (#${queueIdx + 1} at Bench)`;
        punctualityColor = '#c084fc';
      }

      const isQueued = !isCompleted && queueIdx > 0 && prevOrderUncompleted;
      const totalSpanDays = Math.max(1, (etaData.dailyBreakdown || []).length);

      const meta = {
        orderIdKey: order.id || order._id || order.workOrder,
        orderGivenDate: givenDate,
        orderGivenMin: givenMin,
        orderGivenTimeStr,
        benchStartDate,
        benchStartMin,
        benchStartTimeStr,
        budgetedHours,
        budgetedSMT,
        etaData,
        totalSpanDays,
        queueIndex: queueIdx,
        queueTotal: sorted.length,
        isCompleted,
        isQueued,
        punctuality,
        punctualityLabel,
        punctualityColor
      };

      scheduleMap.set(order.id || order._id || order.workOrder, meta);
      prevOrderUncompleted = !isCompleted;
    });
  });

  return scheduleMap;
};

/**
 * Working minutes (breaks excluded) a scheduled order has been worked so far in its current session.
 */

/**
 * Real working minutes between two moments.
 * Skips: plant breaks (tea/lunch/...), off-shift time (before 07:00 and after 20:00 unless night OT worked)
 * and optionally minutes the bench was manually paused.
 */
export const countWorkingMinutesBetween = (startDate, startMin, endDate, endMin, includeNight = false) => {
  if (!startDate || !endDate) return 0;
  const SHIFT_START = 7 * 60;
  const SHIFT_END = includeNight ? 24 * 60 : 20 * 60;
  let date = startDate;
  let m = Math.max(0, startMin || 0);
  let total = 0;
  let guard = 0;
  while ((date < endDate || (date === endDate && m < endMin)) && guard < 20 * 1440) {
    const dayLimit = date === endDate ? endMin : 24 * 60;
    for (; m < dayLimit; m++) {
      if (m >= SHIFT_START && m < SHIFT_END && !FACTORY_BREAKS.some(b => m >= b.start && m < b.end)) total += 1;
      guard += 1;
    }
    if (date === endDate) break;
    date = addDaysToDateStr(date, 1);
    m = 0;
  }
  return total;
};

/**
 * Auto "Actual Hours Taken" for an order being completed right now.
 * = working minutes from when the bench really started (given/resume time) until now
 *   - minutes manually paused + minutes worked before an urgent-pause.
 */
export const computeActualWorkedMinutes = (order, nowDate = new Date(), includeNight = false) => {
  if (!order) return { workedMins: 0, breakMins: 0, offMins: 0, wallMins: 0 };
  const pad = (n) => String(n).padStart(2, '0');
  const endDate = `${nowDate.getFullYear()}-${pad(nowDate.getMonth() + 1)}-${pad(nowDate.getDate())}`;
  const endMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const startDate = order.benchStartDate || order.date || endDate;
  const startMin = order.benchStartMin !== undefined ? order.benchStartMin : (order.startMinutes ?? 435);
  const raw = countWorkingMinutesBetween(startDate, startMin, endDate, endMin, includeNight);
  const manualPaused = parseFloat(order.manualPausedWorkMins) || 0;
  const priorWorked = order.pausedWorkedMins && order.resumeAtDate ? (parseFloat(order.pausedWorkedMins) || 0) : 0;
  const workedMins = Math.max(0, raw - manualPaused + priorWorked);

  // For the info line: wall clock vs. what was removed
  let wallMins = 0;
  if (startDate === endDate) wallMins = Math.max(0, endMin - startMin);
  else wallMins = Math.max(0, (24 * 60 - startMin) + endMin + Math.max(0, diffDaysBetween(startDate, endDate) - 1) * 1440);
  let breakMins = 0;
  {
    let d = startDate, m = startMin, g = 0;
    while ((d < endDate || (d === endDate && m < endMin)) && g < 20 * 1440) {
      const lim = d === endDate ? endMin : 1440;
      for (; m < lim; m++) {
        if (m >= 7 * 60 && m < (includeNight ? 1440 : 20 * 60) && FACTORY_BREAKS.some(b => m >= b.start && m < b.end)) breakMins += 1;
        g += 1;
      }
      if (d === endDate) break;
      d = addDaysToDateStr(d, 1); m = 0;
    }
  }
  const offMins = Math.max(0, wallMins - raw - breakMins);
  return { workedMins, breakMins, offMins, wallMins, manualPaused, startDate, startMin };
};

export const getElapsedWorkMinutesNow = (meta) => {
  if (!meta) return 0;
  const nowInfo = getLocalNow();
  let mins = 0;
  const slices = meta.etaData?.dailyBreakdown;
  if (slices && slices.length > 0) {
    for (const sl of slices) {
      if (!sl.dateStr) continue;
      if (sl.dateStr < nowInfo.dateStr) {
        mins += sl.workMinutes || 0;
      } else if (sl.dateStr === nowInfo.dateStr) {
        const limit = Math.min(sl.endMin, nowInfo.min);
        for (let m = sl.startMin; m < limit; m++) {
          if (!FACTORY_BREAKS.some(b => m >= b.start && m < b.end)) mins += 1;
        }
      }
    }
  } else if (meta.benchStartDate <= nowInfo.dateStr) {
    for (let m = meta.benchStartMin; m < nowInfo.min; m++) {
      if (!FACTORY_BREAKS.some(b => m >= b.start && m < b.end)) mins += 1;
    }
  }
  const cap = meta.etaData?.requiredWorkMinutes;
  return cap ? Math.min(mins, cap) : mins;
};

/**
 * The order a craftsman is working on right now (first unfinished order that has already started).
 * Returns { order, meta, sessionMins, totalWorkedMins } or null.
 */
export const getInProgressOrderForCraftsman = (allocations = [], craftsmanId) => {
  if (!craftsmanId) return null;
  const scheduleMap = computeCraftsmanSchedules(allocations);
  const nowInfo = getLocalNow();
  const cid = String(craftsmanId).toUpperCase();
  const candidates = (allocations || [])
    .filter(a => String(a.craftsmanId || '').toUpperCase() === cid)
    .map(a => ({ order: a, meta: scheduleMap.get(a.id || a._id || a.workOrder) }))
    .filter(x => x.meta && !x.meta.isCompleted && !x.meta.isQueued && !x.order.pausedForUrgent
      && compareDateAndMinute(x.meta.benchStartDate, x.meta.benchStartMin, nowInfo.dateStr, nowInfo.min) <= 0)
    .sort((a, b) => a.meta.queueIndex - b.meta.queueIndex);
  if (candidates.length === 0) return null;
  const { order, meta } = candidates[0];
  const sessionMins = getElapsedWorkMinutesNow(meta);
  const totalWorkedMins = Math.round((parseFloat(order.pausedWorkedMins) || 0) + sessionMins);
  return { order, meta, sessionMins, totalWorkedMins };
};

/**
 * NEW FEATURE 01: Evaluates Client Delivery Due Date SLA Status
 */
export const evaluateDueDateSLA = (order, todayStr) => {
  if (!order || !order.dueDate) {
    return { hasDueDate: false, slaStatus: 'NONE', daysRemaining: null, label: null };
  }
  const isCompleted = order.status === 'Completed' || (order.actualHours !== null && order.actualHours !== undefined && order.actualHours !== '');
  if (isCompleted) {
    return { hasDueDate: true, slaStatus: 'DELIVERED', daysRemaining: 0, label: `Due ${order.dueDate} • Done` };
  }
  const refToday = todayStr || new Date().toISOString().split('T')[0];
  const daysRemaining = diffDaysBetween(refToday, order.dueDate);

  if (daysRemaining < 0) {
    return {
      hasDueDate: true,
      slaStatus: 'BREACHED',
      daysRemaining,
      label: `🚨 Client Due Passed (${Math.abs(daysRemaining)}d Late • ${order.dueDate})`
    };
  }
  if (daysRemaining === 0) {
    return {
      hasDueDate: true,
      slaStatus: 'DUE_TODAY',
      daysRemaining: 0,
      label: `🔥 Client Due TODAY (${order.dueDate})`
    };
  }
  if (daysRemaining <= 3) {
    return {
      hasDueDate: true,
      slaStatus: 'CRITICAL_SOON',
      daysRemaining,
      label: `⚠️ Client Due in ${daysRemaining}d (${order.dueDate})`
    };
  }
  return {
    hasDueDate: true,
    slaStatus: 'NORMAL',
    daysRemaining,
    label: `📅 Client Due: ${order.dueDate} (${daysRemaining}d left)`
  };
};

/**
 * NEW FEATURE 01B: Bench Idle-Gap Scanner across all 63 Craftsmen
 * Detects empty date windows (e.g. Nov 24 to Dec 01 = 8 Days Free) between orders
 * or from referenceDateStr until the craftsman's next scheduled order.
 */
export const computeCraftsmanIdleGaps = (allocations = [], craftsmen = [], referenceDateStr = null) => {
  const todayStr = referenceDateStr || new Date().toISOString().split('T')[0];
  const scheduleMap = computeCraftsmanSchedules(allocations);
  const gaps = [];

  (craftsmen || []).slice(0, 63).forEach(c => {
    const cId = c.id;
    const cOrders = (allocations || [])
      .filter(a => (a.craftsmanId || '').toLowerCase() === (cId || '').toLowerCase())
      .map(a => ({ order: a, meta: scheduleMap.get(a.id || a._id || a.workOrder) }))
      .filter(x => x.meta)
      .sort((a, b) => (a.meta.benchStartDate || '').localeCompare(b.meta.benchStartDate || ''));

    const activeOrFuture = cOrders.filter(x => {
      const endD = x.meta.etaData?.targetDate || x.meta.benchStartDate;
      return !x.meta.isCompleted || endD >= todayStr;
    });

    if (activeOrFuture.length === 0) {
      // Completely free starting today for 14+ days
      gaps.push({
        gapId: `gap-${cId}-open`,
        craftsmanId: cId,
        craftsmanName: c.name,
        skillTier: c.skillTier || 'Grade B',
        gapStartDate: todayStr,
        gapEndDate: addDaysToDateStr(todayStr, 13),
        freeDays: 14,
        availableWorkHours: 14 * 11,
        nextOrderDate: null,
        nextOrderWO: null,
        gapType: 'COMPLETELY_FREE'
      });
      return;
    }

    // Check gap between todayStr and first upcoming order
    const firstStart = activeOrFuture[0].meta.benchStartDate;
    if (firstStart > todayStr) {
      const freeDays = diffDaysBetween(todayStr, firstStart);
      if (freeDays >= 1) {
        gaps.push({
          gapId: `gap-${cId}-before-${firstStart}`,
          craftsmanId: cId,
          craftsmanName: c.name,
          skillTier: c.skillTier || 'Grade B',
          gapStartDate: todayStr,
          gapEndDate: addDaysToDateStr(firstStart, -1),
          freeDays,
          availableWorkHours: parseFloat((freeDays * 11.0).toFixed(1)),
          nextOrderDate: firstStart,
          nextOrderWO: activeOrFuture[0].order.workOrder || activeOrFuture[0].order.id,
          gapType: 'BEFORE_NEXT_ORDER'
        });
      }
    }

    // Check gaps between consecutive orders (e.g., Order 1 finishes Nov 23, Order 2 starts Dec 02 -> Nov 24 to Dec 01 free!)
    for (let i = 0; i < activeOrFuture.length - 1; i++) {
      const currEnd = activeOrFuture[i].meta.etaData?.targetDate || activeOrFuture[i].meta.benchStartDate;
      const nextStart = activeOrFuture[i + 1].meta.benchStartDate;
      const gapStart = addDaysToDateStr(currEnd, 1);
      if (gapStart && nextStart && nextStart > gapStart) {
        const freeDays = diffDaysBetween(gapStart, nextStart);
        if (freeDays >= 1) {
          gaps.push({
            gapId: `gap-${cId}-${gapStart}-${nextStart}`,
            craftsmanId: cId,
            craftsmanName: c.name,
            skillTier: c.skillTier || 'Grade B',
            gapStartDate: gapStart,
            gapEndDate: addDaysToDateStr(nextStart, -1),
            freeDays,
            availableWorkHours: parseFloat((freeDays * 11.0).toFixed(1)),
            nextOrderDate: nextStart,
            nextOrderWO: activeOrFuture[i + 1].order.workOrder || activeOrFuture[i + 1].order.id,
            gapType: 'BETWEEN_ORDERS'
          });
        }
      }
    }
  });

  return gaps.sort((a, b) => b.freeDays - a.freeDays);
};

/**
 * NEW FEATURE 02: Craftsman Live Gold-in-Hand & Unsettled Balance Tracker
 * Computes active gold at bench + unsettled excess/scrap from previous orders per craftsman.
 */
export const computeCraftsmanGoldHoldings = (allocations = [], craftsmen = [], goldTx = []) => {
  const holdingsMap = new Map();

  (craftsmen || []).slice(0, 63).forEach(c => {
    holdingsMap.set((c.id || '').toUpperCase(), {
      craftsmanId: c.id,
      craftsmanName: c.name,
      skillTier: c.skillTier || 'Grade B',
      activeBenchGoldGrams: 0,
      unsettledPastGoldGrams: 0,
      totalGoldInHandGrams: 0,
      activeOrderCount: 0,
      unsettledOrders: [],
      byMetal: {}
    });
  });

  (allocations || []).forEach(order => {
    const issued = parseFloat(order.goldIssuedGrams) || 0;
    if (issued <= 0) return;

    const cKey = (order.craftsmanId || '').toUpperCase();
    if (!holdingsMap.has(cKey)) {
      holdingsMap.set(cKey, {
        craftsmanId: order.craftsmanId || 'BENCH',
        craftsmanName: order.craftsmanName || 'Craftsman',
        skillTier: order.skillTier || 'Grade B',
        activeBenchGoldGrams: 0,
        unsettledPastGoldGrams: 0,
        totalGoldInHandGrams: 0,
        activeOrderCount: 0,
        unsettledOrders: [],
        byMetal: {}
      });
    }

    const entry = holdingsMap.get(cKey);
    const metal = order.metalType || 'Gold 22K';
    const ceilingPct = getMetalScrapCeiling(metal);
    const isCompleted = order.status === 'Completed' || (order.actualHours !== null && order.actualHours !== undefined && order.actualHours !== '');

    if (!isCompleted) {
      // Order still in progress: entire issued gold (minus any already returned piece/offset) is in craftsman's hand
      const alreadyReturned = parseFloat(order.goldReturnedGrams) || 0;
      const netHolding = Math.max(0, issued - alreadyReturned);
      if (netHolding > 0.005) {
        entry.activeBenchGoldGrams = parseFloat((entry.activeBenchGoldGrams + netHolding).toFixed(3));
        entry.totalGoldInHandGrams = parseFloat((entry.totalGoldInHandGrams + netHolding).toFixed(3));
        entry.activeOrderCount += 1;
        entry.byMetal[metal] = parseFloat(((entry.byMetal[metal] || 0) + netHolding).toFixed(3));
        entry.unsettledOrders.push({
          id: order.id || order._id,
          workOrder: order.workOrder || order.id,
          date: order.date,
          metalType: metal,
          issuedGrams: issued,
          unsettledGrams: parseFloat(netHolding.toFixed(3)),
          reason: 'Active Bench Order'
        });
      }
    } else {
      // Completed order: check if scrap / excess gold was left unreturned beyond allowed wastage
      const finishGrams = parseFloat(order.finishedItemGrams) || 0;
      const scrapReturned = parseFloat(order.scrapReturnedGrams) || 0;
      const totalReturned = finishGrams > 0 ? (finishGrams + scrapReturned) : (parseFloat(order.goldReturnedGrams) || 0);
      const baseForWastage = finishGrams > 0 ? finishGrams : issued;
      const allowedLoss = baseForWastage * (ceilingPct / 100);
      const unsettledExcess = parseFloat(Math.max(0, issued - totalReturned - allowedLoss).toFixed(3));

      if (unsettledExcess > 0.05) {
        entry.unsettledPastGoldGrams = parseFloat((entry.unsettledPastGoldGrams + unsettledExcess).toFixed(3));
        entry.totalGoldInHandGrams = parseFloat((entry.totalGoldInHandGrams + unsettledExcess).toFixed(3));
        entry.byMetal[metal] = parseFloat(((entry.byMetal[metal] || 0) + unsettledExcess).toFixed(3));
        entry.unsettledOrders.push({
          id: order.id || order._id,
          workOrder: order.workOrder || order.id,
          date: order.date,
          metalType: metal,
          issuedGrams: issued,
          unsettledGrams: unsettledExcess,
          reason: 'Unreturned Scrap / Excess Gold'
        });
      }
    }
  });
  // Gold RECEIVED from another craftsman is gold in the receiver's hand (not tied to one of his orders)
  (goldTx || []).forEach(t => {
    if (t.type !== 'TRANSFER' || !t.toCraftsmanId) return;
    const grams = parseFloat(t.grams) || 0;
    if (grams <= 0) return;
    const rKey = String(t.toCraftsmanId).toUpperCase();
    const metal = t.metalType || 'Gold 22K';
    if (!holdingsMap.has(rKey)) {
      holdingsMap.set(rKey, {
        craftsmanId: t.toCraftsmanId,
        craftsmanName: t.toCraftsmanName || 'Craftsman',
        skillTier: 'Grade B',
        activeBenchGoldGrams: 0,
        unsettledPastGoldGrams: 0,
        totalGoldInHandGrams: 0,
        activeOrderCount: 0,
        unsettledOrders: [],
        byMetal: {}
      });
    }
    const e = holdingsMap.get(rKey);
    e.unsettledPastGoldGrams = parseFloat((e.unsettledPastGoldGrams + grams).toFixed(3));
    e.totalGoldInHandGrams = parseFloat((e.totalGoldInHandGrams + grams).toFixed(3));
    e.byMetal[metal] = parseFloat(((e.byMetal[metal] || 0) + grams).toFixed(3));
    e.unsettledOrders.push({
      id: t.id,
      workOrder: `From ${t.fromCraftsmanName || t.fromCraftsmanId}`,
      date: t.date,
      metalType: metal,
      issuedGrams: 0,
      unsettledGrams: parseFloat(grams.toFixed(3)),
      reason: 'Received from Transfer'
    });
  });
  // FIFO: offsets booked on newer orders clear the oldest unsettled gold first
  const offsetPool = new Map();
  (allocations || []).forEach(o => {
    const off = parseFloat(o.goldOffsetGrams) || 0;
    if (off > 0) {
      const k = `${(o.craftsmanId || '').toUpperCase()}|${o.metalType || 'Gold 22K'}`;
      offsetPool.set(k, (offsetPool.get(k) || 0) + off);
    }
  });
  // Gold handed out (returned to the workshop or given to another craftsman) also leaves his hand
  (goldTx || []).forEach(t => {
    const grams = parseFloat(t.grams) || 0;
    if (grams <= 0 || !t.fromCraftsmanId) return;
    const k = `${String(t.fromCraftsmanId).toUpperCase()}|${t.metalType || 'Gold 22K'}`;
    offsetPool.set(k, (offsetPool.get(k) || 0) + grams);
  });
  holdingsMap.forEach((entry, cKey) => {
    const past = entry.unsettledOrders
      .filter(u => u.reason !== 'Active Bench Order')
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    past.forEach(u => {
      const k = `${cKey}|${u.metalType}`;
      const pool = offsetPool.get(k) || 0;
      if (pool <= 0) return;
      const used = Math.min(pool, u.unsettledGrams);
      offsetPool.set(k, pool - used);
      u.unsettledGrams = parseFloat((u.unsettledGrams - used).toFixed(3));
      entry.unsettledPastGoldGrams = parseFloat((entry.unsettledPastGoldGrams - used).toFixed(3));
      entry.totalGoldInHandGrams = parseFloat((entry.totalGoldInHandGrams - used).toFixed(3));
      entry.byMetal[u.metalType] = parseFloat(((entry.byMetal[u.metalType] || 0) - used).toFixed(3));
    });
    entry.unsettledOrders = entry.unsettledOrders.filter(u => u.unsettledGrams > 0.05);
  });
  return Array.from(holdingsMap.values()).sort((a, b) => b.totalGoldInHandGrams - a.totalGoldInHandGrams);
};

/**
 * Day-by-day gold ledger for ONE craftsman.
 * Each order = one row: what the workshop gave (needed gold minus gold carried in from the previous order),
 * what was used in the finished item, the allowed wastage, what was returned, and the running balance
 * (gold still in the craftsman's hands after that order).
 */
export const buildCraftsmanGoldLedger = (orders = [], goldTx = [], craftsmanId = null) => {
  const r3 = (n) => Math.round(n * 1000) / 1000;
  const isDone = (o) => o.status === 'Completed' || (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== '');
  const list = (orders || [])
    .filter(o => (parseFloat(o.goldIssuedGrams) || 0) > 0)
    .sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
      String(a.id || '').localeCompare(String(b.id || '')));

  // Return / transfer entries for this craftsman become ledger rows too (same date order as the orders)
  const cKey = String(craftsmanId || '').toUpperCase();
  const txRows = (goldTx || []).filter(t => cKey && (
    String(t.fromCraftsmanId || '').toUpperCase() === cKey ||
    (t.type === 'TRANSFER' && String(t.toCraftsmanId || '').toUpperCase() === cKey)
  )).map(t => ({ __tx: true, ...t }));
  const merged = [...list, ...txRows].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')) ||
    String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
    String(a.id || '').localeCompare(String(b.id || '')));

  const bal = {};
  return merged.map(o => {
    if (o.__tx) {
      const metalTx = o.metalType || 'Gold 22K';
      const grams = parseFloat(o.grams) || 0;
      const isIn = o.type === 'TRANSFER' && String(o.toCraftsmanId || '').toUpperCase() === cKey;
      const delta = r3(isIn ? grams : -grams);
      bal[metalTx] = r3((bal[metalTx] || 0) + delta);
      const totalBalanceTx = r3(Object.values(bal).reduce((s, v) => s + v, 0));
      const label = isIn
        ? `⬅ Received from ${o.fromCraftsmanName || o.fromCraftsmanId}`
        : (o.type === 'RETURN' ? '↩ Returned to workshop' : `➡ Given to ${o.toCraftsmanName || o.toCraftsmanId}`);
      return {
        id: o.id,
        isTx: true,
        txType: isIn ? 'IN' : o.type,
        workOrder: label,
        note: o.note || '',
        time: o.time || '',
        date: o.date,
        metal: metalTx,
        issued: 0,
        carriedIn: 0,
        taken: 0,
        used: 0,
        allowed: 0,
        returned: o.type === 'RETURN' ? grams : 0,
        movedIn: isIn ? grams : 0,
        movedOut: (!isIn && o.type === 'TRANSFER') ? grams : 0,
        done: true,
        isUrgent: false,
        delta,
        metalBalance: bal[metalTx],
        totalBalance: totalBalanceTx
      };
    }
    const metal = o.metalType || 'Gold 22K';
    const pct = getMetalScrapCeiling(metal);
    const issued = parseFloat(o.goldIssuedGrams) || 0;
    const carriedIn = Math.min(issued, Math.max(0, parseFloat(o.goldOffsetGrams) || 0));
    const taken = r3(issued - carriedIn);
    const done = isDone(o);
    const finish = parseFloat(o.finishedItemGrams) || 0;
    const scrap = parseFloat(o.scrapReturnedGrams) || 0;
    const legacyReturned = parseFloat(o.goldReturnedGrams) || 0;

    let used = 0, allowed = 0, returned = 0;
    if (done) {
      if (finish > 0) {
        used = finish;
        allowed = r3(finish * (pct / 100));
        returned = scrap;
      } else {
        used = legacyReturned;
        allowed = r3(issued * (pct / 100));
      }
    } else {
      returned = legacyReturned;
    }
    const delta = r3(taken - used - allowed - returned);
    bal[metal] = r3((bal[metal] || 0) + delta);
    const totalBalance = r3(Object.values(bal).reduce((s, v) => s + v, 0));
    return {
      id: o.id || o._id,
      workOrder: o.workOrder || o.id,
      date: o.date,
      metal,
      issued,
      carriedIn,
      taken,
      used,
      allowed,
      returned,
      done,
      isUrgent: !!o.isUrgent,
      delta,
      metalBalance: bal[metal],
      totalBalance
    };
  });
};

export const getScheduledAllocationsForDate = (allocations = [], targetDateStr, todayIsoStr = null) => {
  if (!allocations || allocations.length === 0 || !targetDateStr) return [];
  const todayStr = todayIsoStr || new Date().toISOString().split('T')[0];
  const scheduleMap = computeCraftsmanSchedules(allocations);
  const result = [];

  allocations.forEach(a => {
    const meta = scheduleMap.get(a.id || a._id || a.workOrder);
    if (!meta) return;

    const { etaData, isCompleted, isQueued, benchStartDate, budgetedHours, totalSpanDays } = meta;
    const foundSlice = (etaData.dailyBreakdown || []).find(d => d.dateStr === targetDateStr);
    const isGivenOnDate = a.date === targetDateStr;

    // Carry-over: an order that is still NOT completed after its planned finish date stays on the
    // floor map of every later date (up to today) as OVERDUE until it is marked completed.
    const isCarriedOverdue = !foundSlice && !isGivenOnDate
      && !isCompleted && !isQueued
      && !!etaData.targetDate
      && targetDateStr > etaData.targetDate
      && targetDateStr <= todayStr;

    if (!foundSlice && !isGivenOnDate && !isCarriedOverdue) {
      return;
    }

    // Carried-over days add no new planned hours (avoids double counting in daily totals)
    const effectiveHours = foundSlice
      ? foundSlice.workHours
      : (isCarriedOverdue ? 0 : (isGivenOnDate && isQueued ? 0 : budgetedHours));

    const dayIndexInOrder = foundSlice ? (foundSlice.dayOffset + 1) : 1;
    const isRollover = foundSlice
      ? (foundSlice.dayOffset > 0 || benchStartDate !== a.date)
      : isCarriedOverdue;
    const dueDateSLA = evaluateDueDateSLA(a, todayStr);

    result.push({
      ...a,
      effectiveAssumedHours: effectiveHours,
      totalOrderAssumedHours: budgetedHours,
      totalSpanDays,
      dayIndexInOrder,
      isFirstDay: dayIndexInOrder === 1 && benchStartDate === a.date,
      isRollover,
      rolloverFromDate: isRollover ? a.date : null,
      orderGivenDate: meta.orderGivenDate,
      orderGivenTimeStr: meta.orderGivenTimeStr,
      benchStartDate: meta.benchStartDate,
      benchStartMin: meta.benchStartMin,
      benchStartTimeStr: meta.benchStartTimeStr,
      sliceStartTime: foundSlice ? foundSlice.startTimeStr : meta.benchStartTimeStr,
      sliceEndTime: foundSlice ? foundSlice.endTimeStr : etaData.targetETATime,
      etaData,
      isMultiDay: totalSpanDays > 1 || (etaData.targetDate && etaData.targetDate !== a.date),
      multiDayBreakdown: etaData.dailyBreakdown,
      queueIndex: meta.queueIndex,
      queueTotal: meta.queueTotal,
      isQueued,
      punctuality: meta.punctuality,
      punctualityLabel: meta.punctualityLabel,
      punctualityColor: meta.punctualityColor,
      isCompleted,
      isCarriedOverdue,
      dueDateSLA
    });
  });

  return result;
};

export const getScheduledDatesFromAllocations = (allocations = []) => {
  const dateSet = new Set();
  if (!allocations || allocations.length === 0) return dateSet;
  const scheduleMap = computeCraftsmanSchedules(allocations);
  allocations.forEach(a => {
    if (a.date) dateSet.add(a.date);
    const meta = scheduleMap.get(a.id || a._id || a.workOrder);
    if (meta?.etaData?.dailyBreakdown) {
      meta.etaData.dailyBreakdown.forEach(d => {
        if (d.dateStr) dateSet.add(d.dateStr);
      });
    }
  });
  return dateSet;
};

export const evaluateOrderLiveStatus = ({
  order,
  etaData,
  isCompleted,
  isQueued,
  effectiveMinuteOfDay,
  selectedDate,
  todayStr,
  activeBreak,
  benchStartDate,
  benchStartMin
}) => {
  if (isCompleted) {
    return {
      liveStatus: 'COMPLETED',
      isOverdue: false,
      overdueMins: 0,
      isLagging: false,
      progressPct: 100
    };
  }

  const isPaused = order?.status && (order.status === 'Paused' || order.status.includes('Paused'));
  if (isPaused) {
    return {
      liveStatus: 'PAUSED',
      isOverdue: false,
      overdueMins: 0,
      isLagging: false,
      progressPct: 85
    };
  }

  if (isQueued) {
    return {
      liveStatus: 'QUEUED',
      isOverdue: false,
      overdueMins: 0,
      isLagging: false,
      progressPct: 0
    };
  }

  let isOverdue = false;
  let overdueMins = 0;

  const evalDate = (selectedDate <= todayStr && todayStr) ? todayStr : selectedDate;
  const nowD = new Date();
  const realNowMinutes = nowD.getHours() * 60 + nowD.getMinutes();
  const evalMinute = (selectedDate === todayStr)
    ? effectiveMinuteOfDay
    : (selectedDate < todayStr ? realNowMinutes : effectiveMinuteOfDay);

  if (etaData && etaData.targetDate) {
    if (evalDate > etaData.targetDate) {
      isOverdue = true;
      const daysPast = diffDaysBetween(etaData.targetDate, evalDate);
      const minsOnFinalDay = Math.max(0, (20 * 60 + 30) - etaData.targetETAMinutes);
      const minsToday = Math.max(0, evalMinute - 7 * 60);
      overdueMins = minsOnFinalDay + Math.max(0, daysPast - 1) * (13.5 * 60) + minsToday;
    } else if (evalDate === etaData.targetDate) {
      if (evalMinute > etaData.targetETAMinutes) {
        isOverdue = true;
        overdueMins = evalMinute - etaData.targetETAMinutes;
      }
    }
  } else if (etaData && !etaData.isMultiDay) {
    if (evalMinute > etaData.targetETAMinutes) {
      isOverdue = true;
      overdueMins = evalMinute - etaData.targetETAMinutes;
    }
  }

  let elapsedWorkingMins = 0;
  if (etaData?.dailyBreakdown && etaData.dailyBreakdown.length > 0) {
    for (const daySlice of etaData.dailyBreakdown) {
      if (!daySlice.dateStr || daySlice.dateStr < selectedDate) {
        elapsedWorkingMins += daySlice.workMinutes;
      } else if (daySlice.dateStr === selectedDate) {
        const sliceStart = daySlice.startMin;
        const limitMin = Math.min(daySlice.endMin, effectiveMinuteOfDay);
        for (let m = sliceStart; m < limitMin; m++) {
          if (!FACTORY_BREAKS.some(b => m >= b.start && m < b.end)) {
            elapsedWorkingMins += 1;
          }
        }
      }
    }
  } else {
    const sMin = benchStartMin || 435;
    for (let m = sMin; m < effectiveMinuteOfDay; m++) {
      if (!FACTORY_BREAKS.some(b => m >= b.start && m < b.end)) {
        elapsedWorkingMins += 1;
      }
    }
  }

  const reqMins = etaData?.requiredWorkMinutes || 240;
  const progressPct = Math.min(100, Math.max(0, Math.round((elapsedWorkingMins / reqMins) * 100)));

  if (isOverdue) {
    return {
      liveStatus: 'OVERDUE',
      isOverdue: true,
      overdueMins: Math.round(overdueMins),
      isLagging: false,
      progressPct: 100,
      elapsedWorkingMins
    };
  }

  if (activeBreak) {
    return {
      liveStatus: 'ON_TRACK',
      isOverdue: false,
      overdueMins: 0,
      isLagging: false,
      progressPct,
      elapsedWorkingMins
    };
  }

  if (effectiveMinuteOfDay >= 20 * 60) {
    return {
      liveStatus: 'NIGHT_OT',
      isOverdue: false,
      overdueMins: 0,
      isLagging: false,
      progressPct,
      elapsedWorkingMins
    };
  }

  const isSameDayAndSlow = (!etaData?.isMultiDay) &&
    (effectiveMinuteOfDay - (benchStartMin || 435) > ((etaData?.targetETAMinutes || 1000) - (benchStartMin || 435)) * 0.82) &&
    progressPct < 70;

  if (isSameDayAndSlow) {
    return {
      liveStatus: 'AT_RISK',
      isOverdue: false,
      overdueMins: 0,
      isLagging: true,
      progressPct,
      elapsedWorkingMins
    };
  }

  return {
    liveStatus: 'ON_TRACK',
    isOverdue: false,
    overdueMins: 0,
    isLagging: false,
    progressPct,
    elapsedWorkingMins
  };
};

export const calculateGoldWastageReconciliation = (issuedGrams, finishGrams, scrapReturnedGrams, metalType = 'Gold 22K') => {
  const issued = parseFloat(issuedGrams) || 0;
  const finish = parseFloat(finishGrams) || 0;
  const scrapReturned = parseFloat(scrapReturnedGrams) || 0;
  const ceilingPct = getMetalScrapCeiling(metalType);

  const allowedWastageGrams = parseFloat((finish * (ceilingPct / 100)).toFixed(3));
  const expectedScrapGrams = parseFloat(Math.max(0, issued - (finish + allowedWastageGrams)).toFixed(3));
  const totalAccountedGrams = parseFloat((finish + scrapReturned).toFixed(3));
  const actualLossGrams = parseFloat(Math.max(0, issued - totalAccountedGrams).toFixed(3));
  const actualLossPct = issued > 0 ? parseFloat(((actualLossGrams / issued) * 100).toFixed(2)) : 0;
  const scrapVarianceGrams = parseFloat((scrapReturned - expectedScrapGrams).toFixed(3));
  const isLossPermitted = actualLossGrams <= (allowedWastageGrams + 0.005);

  return {
    issuedGrams: issued,
    finishGrams: finish,
    scrapReturnedGrams: scrapReturned,
    ceilingPct,
    allowedWastageGrams,
    expectedScrapGrams,
    totalAccountedGrams,
    actualLossGrams,
    actualLossPct,
    scrapVarianceGrams,
    isLossPermitted
  };
};

export const formatOrderQRDetails = (order, selectedDate = '') => {
  if (!order) return 'ASHADI-WO';

  const wo = order.workOrder || order.id || 'WO-PENDING';
  const date = order.date || selectedDate || new Date().toISOString().split('T')[0];
  
  let craftsman = order.craftsmanName || 'Craftsman';
  if (craftsman.startsWith('Mr. ')) craftsman = craftsman.replace('Mr. ', '');
  const craftsmanLabel = `${craftsman} (${order.craftsmanId || 'Bench'})`;

  const channel = order.channel === 'EXTERNAL_SHOP' ? 'B2B Shop' :
    order.channel === 'OWNER_SPECIAL' ? 'VIP Commission' :
    order.channel === 'FACTORY_STOCK' ? 'Factory Stock' : 'Showroom';

  let design = `${order.designCode || 'Design'} (${order.qtyAllocated || 1} pcs)`;
  if (order.isSuite && order.items && order.items.length > 0) {
    const suiteItemsStr = order.items.map(i => `${i.qty || 1}x ${i.designCode || i.designName || 'Item'}`).join(', ');
    design = `Suite: ${order.suiteName || 'Combo Set'} [${suiteItemsStr}] (${order.qtyAllocated || order.items.length} pcs)`;
  }
  const metal = `${order.metalType || 'Gold 22K'}${order.goldIssuedGrams ? ` (${order.goldIssuedGrams}g)` : ''}`;
  const ceiling = getMetalScrapCeiling(order.metalType);

  const smtMins = order.budgetedSMT || (order.assumedHours ? order.assumedHours * 60 : 240);
  const startMin = timeStringToMinutes(order.dispatchTime, 510);
  const eta = calculateDynamicETA(startMin, smtMins, order.skillTier || 'Grade B');

  return [
    'ASHADI JEWELLERS',
    `Order: ${wo} | ${date}`,
    `Craftsman: ${craftsmanLabel}`,
    `Channel: ${channel}`,
    `Design: ${design}`,
    `Metal: ${metal} | Scrap: max ${ceiling}%`,
    `Target ETA: ${eta.targetETATime}`
  ].join('\n');
};
