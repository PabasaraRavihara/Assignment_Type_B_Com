import React, { useState, useEffect, useRef } from 'react';
import { 
  Clock, 
  Activity, 
  CheckCircle2, 
  AlertTriangle, 
  Pause, 
  Play, 
  Sparkles, 
  Calendar, 
  Store, 
  Package, 
  Crown, 
  Search, 
  ShieldCheck, 
  ArrowRight,
  TrendingUp,
  Sliders,
  Scale,
  RefreshCw,
  Zap,
  Info,
  QrCode,
  Printer,
  X
} from 'lucide-react';
import ShopFloorQRScannerModal from './ShopFloorQRScannerModal';
import PrintableJobSlipModal from './PrintableJobSlipModal';
import BatchPrintSlipsModal from './BatchPrintSlipsModal';
import { 
  FACTORY_BREAKS, 
  formatMinutesToTime, 
  timeStringToMinutes, 
  getActiveBreak, 
  calculateDynamicETA,
  getMetalScrapCeiling,
  calculateGoldWastageReconciliation,
  STANDARD_METALS,
  formatDurationMinutes,
  getScheduledAllocationsForDate,
  evaluateOrderLiveStatus,
  computeActualWorkedMinutes,
  countWorkingMinutesBetween,
  computeCraftsmanGoldHoldings
} from '../utils/floorTiming';
import { getCraftingMethodInfo } from '../utils/craftingRoutes';

export { FACTORY_BREAKS, formatMinutesToTime, timeStringToMinutes, getActiveBreak, calculateDynamicETA, getMetalScrapCeiling, calculateGoldWastageReconciliation, STANDARD_METALS, formatDurationMinutes };

export default function LiveFloorMonitor({
  allocations,
  craftsmen,
  designs,
  leaves = [],
  clientShops,
  targetDate,
  onUpdateAllocation,
  onOpenEditModal,
  onOpenCarryModal,
  onNavigateTab,
  goldTransactions = []
}) {
  const craftsmenCount = (craftsmen || []).length || 63;
  const getLocalDateStr = (d = new Date()) => {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Real-time ticking clock
  const [currentRealTime, setCurrentRealTime] = useState(new Date());

  // Simulation mode: 'REAL' or custom minutes from midnight (e.g. 570 for 09:30 AM)
  const [simulationMode, setSimulationMode] = useState('REAL');
  const [simulatedMinutes, setSimulatedMinutes] = useState(690); // default 11:30 AM for demo

  // Quick filters
  const [floorStatusFilter, setFloorStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState(() => {
    if (targetDate) return targetDate;
    try {
      const saved = sessionStorage.getItem('ashadi_selected_date');
      if (saved) return saved;
    } catch (e) {}
    return getLocalDateStr();
  });

  const updateSelectedDate = (newDate) => {
    setSelectedDate(newDate);
    try {
      sessionStorage.setItem('ashadi_selected_date', newDate);
      window.dispatchEvent(new CustomEvent('ashadi:date_changed', { detail: { date: newDate } }));
    } catch (e) {}
  };

  useEffect(() => {
    if (targetDate) {
      setSelectedDate(targetDate);
    } else {
      try {
        const saved = sessionStorage.getItem('ashadi_selected_date');
        if (saved) setSelectedDate(saved);
      } catch (e) {}
    }
  }, [targetDate]);

  useEffect(() => {
    const handleDateChangedEvent = (e) => {
      if (e.detail?.date) {
        setSelectedDate(e.detail.date);
      }
    };
    window.addEventListener('ashadi:date_changed', handleDateChangedEvent);
    return () => window.removeEventListener('ashadi:date_changed', handleDateChangedEvent);
  }, []);

  // QR Kiosk & Printable Slip Modal states
  const [showQRKiosk, setShowQRKiosk] = useState(false);
  const [showBatchPrintModal, setShowBatchPrintModal] = useState(false);
  const [printingSlipOrder, setPrintingSlipOrder] = useState(null);
  const [scanNotification, setScanNotification] = useState(null);
  const [highlightedBenchId, setHighlightedBenchId] = useState(null);
  const toastTimerRef = useRef(null);
  const floorLockoutsRef = useRef({});

  // 30-second Anti-Flap Lockout Protection for live floor scans with sessionStorage persistence
  const getFloorLockoutState = (item) => {
    if (!item) return { locked: false, remainingSec: 0 };
    const keys = [item.craftsmanId, item.workOrder, item.id, item._id]
      .filter(Boolean)
      .map(k => String(k).toUpperCase());
    const nowMs = Date.now();
    for (const k of keys) {
      let entry = floorLockoutsRef.current[k];
      if (!entry) {
        try {
          const raw = sessionStorage.getItem(`ashadi_lock_${k}`);
          if (raw) entry = JSON.parse(raw);
        } catch (e) {}
      }
      if (entry && (nowMs - entry.time) < 30000) {
        return { locked: true, remainingSec: Math.ceil((30000 - (nowMs - entry.time)) / 1000) };
      }
    }
    return { locked: false, remainingSec: 0 };
  };

  const recordFloorLockout = (item, action) => {
    if (!item) return;
    const keys = [item.craftsmanId, item.workOrder, item.id, item._id]
      .filter(Boolean)
      .map(k => String(k).toUpperCase());
    const nowMs = Date.now();
    for (const k of keys) {
      floorLockoutsRef.current[k] = { action, time: nowMs };
      try {
        sessionStorage.setItem(`ashadi_lock_${k}`, JSON.stringify({ action, time: nowMs }));
      } catch (e) {}
    }
  };

  // Trigger floating 3.8s Shop Floor QR scan notification toast & card pulse
  const triggerScanNotification = (notif) => {
    if (!notif) return;
    setScanNotification(notif);
    const targetBenchId = notif.craftsmanId || notif.allocationId || notif.workOrder;
    setHighlightedBenchId(targetBenchId);

    // Play clear audio chime if browser allows
    try {
      const audio = new Audio('/sounds/chime.wav');
      audio.volume = 0.85;
      const p = audio.play();
      if (p !== undefined) {
        p.catch(() => {
          // Fallback tone with proper AudioContext cleanup
          try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            const audioCtx = new AudioCtx();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(notif.actionColor === '#f59e0b' ? 784.0 : 1046.5, audioCtx.currentTime);
            gain.gain.setValueAtTime(0.30, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
            osc.onended = () => {
              audioCtx.close().catch(() => {});
            };
            osc.start();
            osc.stop(audioCtx.currentTime + 0.35);
          } catch (e2) {}
        });
      }
    } catch (e) {}

    // Auto-scroll the bench card into view smoothly
    setTimeout(() => {
      const el = document.getElementById(`bench-card-${notif.craftsmanId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 60);

    // Auto-dismiss after 3.8 seconds
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setScanNotification(null);
      setHighlightedBenchId(null);
    }, 3800);
  };

  // Listen to remote scan events (e.g. craftsman scanning on Phone or Kiosk) and Dashboard Bench clicks
  useEffect(() => {
    const handleRemoteScanEvent = (e) => {
      if (e.detail) {
        triggerScanNotification(e.detail);
      }
    };

    const handleHighlightBench = (e) => {
      if (e.detail && e.detail.craftsmanId) {
        if (e.detail.date) {
          setSelectedDate(e.detail.date);
        }
        setFloorStatusFilter('ALL'); // Reset filter to ensure the target bench is visible
        setHighlightedBenchId(e.detail.craftsmanId);
        setTimeout(() => {
          const el = document.getElementById(`bench-card-${e.detail.craftsmanId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 180);
        setTimeout(() => setHighlightedBenchId(null), 4500);
      }
    };

    window.addEventListener('ashadi:floor_scan_event', handleRemoteScanEvent);
    window.addEventListener('ashadi:highlight_bench', handleHighlightBench);
    return () => {
      window.removeEventListener('ashadi:floor_scan_event', handleRemoteScanEvent);
      window.removeEventListener('ashadi:highlight_bench', handleHighlightBench);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Modal for Quick Vault Check-In / Completion
  const [completingAlloc, setCompletingAlloc] = useState(null);
  const [vaultActualHours, setVaultActualHours] = useState('');
  const [vaultFinishGrams, setVaultFinishGrams] = useState('');
  const [vaultScrapGrams, setVaultScrapGrams] = useState('');
  const [vaultGoldReturned, setVaultGoldReturned] = useState('');
  const [vaultCompletedQty, setVaultCompletedQty] = useState(1);
  const [vaultCarryForward, setVaultCarryForward] = useState(false);
  const [vaultNightWorked, setVaultNightWorked] = useState(false);
  const [vaultHoursEdited, setVaultHoursEdited] = useState(false);
  const [vaultNow, setVaultNow] = useState(new Date());

  useEffect(() => {
    setVaultCarryForward(completingAlloc ? !!getNextQueuedGoldOrder(completingAlloc) : false);
    setVaultGoldReturned('');
  }, [completingAlloc]);
  const vaultModalRef = useRef(null);
  const vaultActualHoursInputRef = useRef(null);

  // Auto "Actual Hours Taken": live-update while the modal is open (until the user types their own value)
  useEffect(() => {
    if (!completingAlloc) return;
    const t = setInterval(() => setVaultNow(new Date()), 30000);
    return () => clearInterval(t);
  }, [completingAlloc]);

  const vaultAutoCalc = completingAlloc ? computeActualWorkedMinutes(completingAlloc, vaultNow, vaultNightWorked) : null;

  useEffect(() => {
    if (!completingAlloc || vaultHoursEdited || !vaultAutoCalc) return;
    setVaultActualHours(String(parseFloat((vaultAutoCalc.workedMins / 60).toFixed(2))));
  }, [completingAlloc, vaultHoursEdited, vaultNightWorked, vaultNow]);

  // Modal for Quick Time Adjust (Working Hours & ETA)
  const [quickTimeOrder, setQuickTimeOrder] = useState(null);
  const [quickAssumedHours, setQuickAssumedHours] = useState('');
  const [quickDispatchTime, setQuickDispatchTime] = useState('07:15');
  const quickModalRef = useRef(null);
  const quickHoursInputRef = useRef(null);

  const handleOpenQuickTime = (order) => {
    if (!order) return;
    setQuickTimeOrder(order);
    const currentHours = order.assumedHours || (order.budgetedSMT ? (order.budgetedSMT / 60) : 8.0);
    setQuickAssumedHours(String(parseFloat(currentHours).toFixed(1)));

    let initialTime = '07:15';
    if (order.dispatchTime) {
      const match = String(order.dispatchTime).match(/(\d{1,2}):(\d{2})/);
      if (match) {
        let h = parseInt(match[1], 10);
        const m = match[2];
        if (/pm/i.test(order.dispatchTime) && h < 12) h += 12;
        if (/am/i.test(order.dispatchTime) && h === 12) h = 0;
        initialTime = `${String(h).padStart(2, '0')}:${m}`;
      } else {
        initialTime = order.dispatchTime;
      }
    }
    setQuickDispatchTime(initialTime);
  };

  const handlePresetAdjust = (deltaHours) => {
    const current = parseFloat(quickAssumedHours) || 0;
    const next = Math.max(0.5, parseFloat((current + deltaHours).toFixed(1)));
    setQuickAssumedHours(String(next));
  };

  // Auto-scroll and focus to Quick Time modal when opened
  useEffect(() => {
    if (quickTimeOrder) {
      const timer = setTimeout(() => {
        if (quickModalRef.current) {
          quickModalRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        if (quickHoursInputRef.current) {
          quickHoursInputRef.current.focus();
          quickHoursInputRef.current.select();
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [quickTimeOrder]);

  // Close Quick Time modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && quickTimeOrder) {
        setQuickTimeOrder(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [quickTimeOrder]);

  // Dynamic live calculation preview for Quick Time modal
  const quickTimePreview = (() => {
    if (!quickTimeOrder) return null;
    const numHours = parseFloat(quickAssumedHours);
    const validHours = isNaN(numHours) || numHours <= 0 ? 0.5 : numHours;
    const newBudgetedSMT = parseFloat((validHours * 60).toFixed(1));
    const startMin = timeStringToMinutes(quickDispatchTime, 435);
    const eta = calculateDynamicETA(startMin, newBudgetedSMT, quickTimeOrder.skillTier || 'Grade B');
    const oldHours = quickTimeOrder.assumedHours || (quickTimeOrder.budgetedSMT ? (quickTimeOrder.budgetedSMT / 60) : 8.0);
    const diffHours = parseFloat((validHours - oldHours).toFixed(1));
    return {
      validHours,
      newBudgetedSMT,
      targetETATime: eta.targetETATime,
      breaksSummary: eta.breakSummary || 'None encountered',
      totalBreakMins: eta.totalBreakMinutesEncountered,
      diffHours,
      speedMultiplier: eta.speedMultiplier
    };
  })();

  const handleSaveQuickTime = (e) => {
    e.preventDefault();
    if (!quickTimeOrder || !onUpdateAllocation) return;

    const numHours = parseFloat(quickAssumedHours);
    if (isNaN(numHours) || numHours <= 0) {
      alert('Please enter a valid target hours value (e.g. 8.0, 9.5).');
      return;
    }
    const newBudgetedSMT = parseFloat((numHours * 60).toFixed(1));
    const targetId = quickTimeOrder.id || quickTimeOrder._id;

    const startMin = timeStringToMinutes(quickDispatchTime, 435);
    const eta = calculateDynamicETA(startMin, newBudgetedSMT, quickTimeOrder.skillTier || 'Grade B');

    const updatedAlloc = {
      ...quickTimeOrder,
      assumedHours: numHours,
      budgetedSMT: newBudgetedSMT,
      dispatchTime: quickDispatchTime
    };

    onUpdateAllocation(targetId, updatedAlloc);

    triggerScanNotification({
      craftsmanName: quickTimeOrder.craftsmanName,
      craftsmanId: quickTimeOrder.craftsmanId,
      skillTier: quickTimeOrder.skillTier,
      workOrder: quickTimeOrder.workOrder,
      designName: quickTimeOrder.designName || quickTimeOrder.designCode,
      actionTitle: `Target Adjusted to ${numHours}h (ETA ${eta.targetETATime})`,
      actionIcon: '⏱️',
      actionColor: '#38bdf8',
      timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      allocationId: targetId
    });

    setQuickTimeOrder(null);
  };

  // Auto-scroll and focus to Vault Check-In when opened
  useEffect(() => {
    if (completingAlloc) {
      const timer = setTimeout(() => {
        if (vaultModalRef.current) {
          vaultModalRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        if (vaultActualHoursInputRef.current) {
          vaultActualHoursInputRef.current.focus();
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [completingAlloc]);

  // Close Vault Check-In on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && completingAlloc) {
        setCompletingAlloc(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [completingAlloc]);

  // Tick clock every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentRealTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Process instant background scan from barcode gun while viewing the main screen
  const processLiveScan = (code) => {
    const trimmed = (code || '').trim();
    if (!trimmed) return;

    // Strict Ashadi QR / Barcode Filter: Reject external codes
    const isAshadiCode = 
      trimmed.startsWith('ACTION:') ||
      /WO-[a-zA-Z0-9_-]+/i.test(trimmed) ||
      /AL-[0-9]+/i.test(trimmed) ||
      /^C\d{3,}$/i.test(trimmed) ||
      trimmed.includes('ASHADI') ||
      /Order:\s*[a-zA-Z0-9_-]+/i.test(trimmed);

    if (!isAshadiCode) {
      // Discard any external / non-Ashadi barcodes or QR codes completely
      return;
    }

    let targetCode = trimmed;
    const woMatch = trimmed.match(/ORDER ID:\s*([^\n\r]+)/i) || 
                    trimmed.match(/Order:\s*([a-zA-Z0-9_-]+)/i) ||
                    trimmed.match(/wo=([a-zA-Z0-9_-]+)/i) || 
                    trimmed.match(/(WO-[a-zA-Z0-9_-]+)/i) ||
                    trimmed.match(/(AL-[0-9]+)/i);
    if (woMatch && woMatch[1]) {
      targetCode = woMatch[1].trim();
    }
    const targetUpper = targetCode.toUpperCase();

    // Strict exact matching in allocations (No loose substring inclusions)
    let found = (allocations || []).find(a => 
      (a.workOrder && a.workOrder.toUpperCase() === targetUpper) ||
      (a.id && String(a.id).toUpperCase() === targetUpper) ||
      (a._id && String(a._id).toUpperCase() === targetUpper)
    );

    if (!found && /^C\d{3,}$/i.test(targetCode)) {
      found = (allocations || []).find(a => 
        a.craftsmanId && a.craftsmanId.toUpperCase() === targetUpper && a.status !== 'Completed'
      ) || (allocations || []).find(a => 
        a.craftsmanId && a.craftsmanId.toUpperCase() === targetUpper
      );
    }

    if (found && onUpdateAllocation) {
      const isCompleted = found.status === 'Completed' || (found.actualHours !== null && found.actualHours !== undefined && found.actualHours !== '');
      if (isCompleted) return;

      const lockout = getFloorLockoutState(found);
      if (lockout.locked) {
        // Prevent accidental rapid toggling / double-bounce
        return;
      }

      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const formattedNow = formatMinutesToTime(now.getHours() * 60 + now.getMinutes());
      const nowMin = now.getHours() * 60 + now.getMinutes();

      let updated = { ...found };
      let actionTitle = '';
      let actionIcon = '⚡';
      let actionColor = '#38bdf8';

      const isPaused = found.status && found.status.includes('Paused');

      if (!found.dispatchTime || found.status === 'Standby') {
        updated.dispatchTime = timeStr;
        updated.status = 'In Progress';
        actionTitle = 'Started Morning Bench';
        actionIcon = '▶';
        actionColor = '#4ade80';
      } else if (isPaused) {
        updated.status = 'In Progress';
        actionTitle = 'Resumed Bench Work';
        actionIcon = '▶';
        actionColor = '#4ade80';
      } else {
        // Pause logic based on shift clock
        if (nowMin >= 8 * 60 + 15 && nowMin <= 9 * 60 + 15) {
          updated.status = 'Paused (Breakfast Break)';
          actionTitle = 'Paused for Breakfast';
          actionIcon = '🥣';
          actionColor = '#f59e0b';
        } else if (nowMin >= 12 * 60 + 30 && nowMin <= 14 * 60 + 30) {
          updated.status = 'Paused (Lunch Interval)';
          actionTitle = 'Paused for Plant Lunch';
          actionIcon = '🍱';
          actionColor = '#f59e0b';
        } else if (nowMin >= 19 * 60 && nowMin <= 20 * 60 + 15) {
          updated.status = 'Paused (Dinner Interval)';
          actionTitle = 'Paused for Night Dinner';
          actionIcon = '🍛';
          actionColor = '#f59e0b';
        } else {
          updated.status = 'Paused (Tea Break)';
          actionTitle = 'Paused for Tea Break';
          actionIcon = '☕';
          actionColor = '#f59e0b';
        }
      }

      // Record 30s anti-flap lockout using the updated object without mutating props
      recordFloorLockout(updated, updated.status);

      onUpdateAllocation(found.id || found._id, updated);
      triggerScanNotification({
        craftsmanName: found.craftsmanName,
        craftsmanId: found.craftsmanId,
        skillTier: found.skillTier,
        workOrder: found.workOrder,
        designName: found.designName || found.designCode,
        actionTitle,
        actionIcon,
        actionColor,
        timeStr: formattedNow,
        allocationId: found.id || found._id,
        source: 'BARCODE_GUN'
      });
    }
  };

  // Global Keydown Listener for Wireless USB Barcode Guns (No popup required!)
  useEffect(() => {
    let buffer = '';
    let lastKeyTime = Date.now();

    const handleGlobalScanKeyDown = (e) => {
      // Don't intercept if user is typing in search bar or date input
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

      // Don't intercept if ShopFloorQRScannerModal or any luxury modal is open
      if (document.querySelector('.modal-backdrop-luxury')) return;

      const now = Date.now();
      if (now - lastKeyTime > 200) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter') {
        const code = buffer.trim();
        buffer = '';
        if (code.length >= 3) {
          processLiveScan(code);
        }
      } else if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleGlobalScanKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalScanKeyDown);
  }, [allocations, onUpdateAllocation]);

  // Determine active floor time in minutes from midnight
  const todayStr = getLocalDateStr(currentRealTime);
  const isPastDate = selectedDate < todayStr;
  const isFutureDate = selectedDate > todayStr;

  let effectiveMinuteOfDay;
  if (simulationMode === 'REAL') {
    if (selectedDate === todayStr) {
      effectiveMinuteOfDay = currentRealTime.getHours() * 60 + currentRealTime.getMinutes();
    } else if (isPastDate) {
      effectiveMinuteOfDay = 20 * 60; // Past shift: evaluate at 08:00 PM (End of 13-Hour Shift)
    } else {
      effectiveMinuteOfDay = 7 * 60; // Future shift: evaluate at 07:00 AM (Start of Shift)
    }
  } else {
    effectiveMinuteOfDay = simulatedMinutes;
  }

  const activeBreak = getActiveBreak(effectiveMinuteOfDay);
  const isShiftActive = effectiveMinuteOfDay >= 7 * 60 && effectiveMinuteOfDay < 20 * 60; // 07:00 AM - 08:00 PM (13.0-Hour Factory Span)
  const isNightShift = effectiveMinuteOfDay >= 20 * 60; // 08:00 PM onwards (Night Work & Overtime)

  // Scheduled allocations for selected floor shift date (includes multi-day rollovers & queued multi-order schedules)
  const dayAllocations = getScheduledAllocationsForDate(allocations, selectedDate, todayStr);
  const activeDayLeaves = (leaves || []).filter(l => l.date === selectedDate);

  // Compute live ETA and status metrics for each scheduled bench allocation
  const activeOrdersEnriched = dayAllocations.map((a, index) => {
    const defaultStartMin = 7 * 60 + Math.min(30, (index % 10) * 3);
    const startMinutes = a.benchStartMin !== undefined ? a.benchStartMin : (a.dispatchTime ? timeStringToMinutes(a.dispatchTime, defaultStartMin) : defaultStartMin);
    const startTimeStr = a.benchStartTimeStr || formatMinutesToTime(startMinutes);
    const orderGivenTimeStr = a.orderGivenTimeStr || startTimeStr;
    const budgetedSMT = a.budgetedSMT || (a.assumedHours ? Math.round(parseFloat(a.assumedHours) * 60) : 240);
    const etaData = a.etaData || calculateDynamicETA(startMinutes, budgetedSMT, a.skillTier || 'Grade B', a.benchStartDate || a.date || selectedDate);
    const isCompleted = a.isCompleted || a.status === 'Completed' || (a.actualHours !== null && a.actualHours !== undefined && a.actualHours !== '');

    const evalRes = evaluateOrderLiveStatus({
      order: a,
      etaData,
      isCompleted,
      isQueued: a.isQueued,
      effectiveMinuteOfDay,
      selectedDate,
      todayStr,
      activeBreak,
      benchStartDate: a.benchStartDate || a.date || selectedDate,
      benchStartMin: startMinutes
    });

    let progressPct = evalRes.progressPct || 0;
    if (a.pausedForUrgent) {
      const totalMin = Math.round((parseFloat(a.assumedHours) || 0) * 60) || budgetedSMT;
      progressPct = totalMin > 0 ? Math.min(99, Math.round(((parseFloat(a.pausedWorkedMins) || 0) / totalMin) * 100)) : progressPct;
    }
    const elapsedWorkingMins = evalRes.elapsedWorkingMins || 0;
    const remainingWorkMinutes = Math.max(0, etaData.requiredWorkMinutes - elapsedWorkingMins);
    const totalElapsedWallClock = Math.max(0, effectiveMinuteOfDay - startMinutes);

    let liveStatus = evalRes.liveStatus || 'ON_TRACK';
    let statusLabel = 'On Track';
    let statusColor = '#10b981';
    let statusBg = 'rgba(16, 185, 129, 0.15)';
    let statusBorder = 'rgba(16, 185, 129, 0.4)';

    if (liveStatus === 'COMPLETED') {
      statusLabel = a.punctualityLabel ? `Completed (${a.punctualityLabel})` : 'Completed & Vaulted';
      statusColor = '#38bdf8';
      statusBg = 'rgba(56, 189, 248, 0.15)';
      statusBorder = 'rgba(56, 189, 248, 0.45)';
    } else if (liveStatus === 'QUEUED') {
      statusLabel = a.punctualityLabel || 'Waiting in Bench Queue';
      statusColor = '#c084fc';
      statusBg = 'rgba(192, 132, 252, 0.18)';
      statusBorder = '1.5px solid rgba(192, 132, 252, 0.5)';
    } else if (liveStatus === 'PAUSED') {
      let cleanPause = a.status;
      if (cleanPause.includes('Breakfast')) cleanPause = 'Paused (Breakfast • 30m)';
      else if (cleanPause.includes('Lunch')) cleanPause = 'Paused (Lunch • 45m)';
      else if (cleanPause.includes('Dinner')) cleanPause = 'Paused (Dinner • 30m)';
      else if (cleanPause.includes('Tea')) cleanPause = 'Paused (Tea Break • 15m)';
      statusLabel = cleanPause.startsWith('Paused') ? `☕ ${cleanPause}` : cleanPause;
      if (a.pausedForUrgent) {
        statusLabel = `⏸ Paused for Urgent${a.pausedForWorkOrder ? ` (${a.pausedForWorkOrder})` : ''}`;
      }
      statusColor = '#f59e0b';
      statusBg = 'rgba(245, 158, 11, 0.2)';
      statusBorder = 'rgba(245, 158, 11, 0.55)';
    } else if (liveStatus === 'OVERDUE') {
      const formattedOverdue = formatDurationMinutes(evalRes.overdueMins);
      statusLabel = `Overdue (+${formattedOverdue})`;
      statusColor = '#ff2e56';
      statusBg = 'rgba(255, 46, 86, 0.22)';
      statusBorder = '1.5px solid #ff2e56';
    } else if (liveStatus === 'NIGHT_OT') {
      const otMins = effectiveMinuteOfDay - 20 * 60;
      statusLabel = `🌙 Night OT (+${Math.floor(otMins / 60)}h ${otMins % 60}m)`;
      statusColor = '#c084fc';
      statusBg = 'rgba(168, 85, 247, 0.2)';
      statusBorder = 'rgba(168, 85, 247, 0.5)';
    } else if (liveStatus === 'AT_RISK') {
      statusLabel = 'Pace Lagging (Slow)';
      statusColor = '#f97316';
      statusBg = 'rgba(249, 115, 22, 0.18)';
      statusBorder = '1.5px solid #f97316';
    } else if (activeBreak) {
      statusLabel = `⚡ Working at Bench (${activeBreak.name} Window)`;
      statusColor = '#38bdf8';
      statusBg = 'rgba(56, 189, 248, 0.18)';
      statusBorder = 'rgba(56, 189, 248, 0.45)';
    } else if (a.isRollover) {
      statusLabel = `Rollover Day ${a.dayIndexInOrder}/${a.totalSpanDays} • On Track`;
    }

    return {
      ...a,
      startMinutes,
      startTimeStr,
      orderGivenTimeStr,
      budgetedSMT,
      etaData,
      totalElapsedWallClock,
      elapsedWorkingMins,
      progressPct: isCompleted ? 100 : progressPct,
      remainingWorkMinutes: isCompleted ? 0 : remainingWorkMinutes,
      liveStatus,
      statusLabel,
      statusColor,
      statusBg,
      statusBorder,
      isCompleted,
      queueIndex: a.queueIndex || 0,
      queueTotal: a.queueTotal || 1,
      punctuality: a.punctuality,
      punctualityLabel: a.punctualityLabel,
      punctualityColor: a.punctualityColor
    };
  });

  // Track craftsmen who have an allocation today
  const orderCraftsmanIds = new Set(dayAllocations.map(a => (a.craftsmanId || '').toLowerCase()));

  // For all craftsmen on the roster without an active order today (Standby or Leave)
  const idleOrLeaveBenches = (craftsmen || [])
    .filter(c => !orderCraftsmanIds.has((c.id || '').toLowerCase()))
    .map(c => {
      const leave = activeDayLeaves.find(l => l.craftsmanId && l.craftsmanId.toLowerCase() === c.id.toLowerCase());
      if (leave) {
        return {
          id: `leave-${c.id}-${selectedDate}`,
          craftsmanId: c.id,
          craftsmanName: c.name,
          skillTier: c.skillTier || 'Grade B',
          isLeave: true,
          leaveType: leave.leaveType || 'Approved Leave',
          leaveReason: leave.reason || 'Medical / Personal Leave',
          hoursDeducted: leave.hoursDeducted || 13.0,
          liveStatus: 'LEAVE',
          statusLabel: 'On Leave',
          statusColor: '#f43f5e',
          statusBg: 'rgba(244, 63, 94, 0.16)',
          statusBorder: '1.5px solid rgba(244, 63, 94, 0.55)',
          isCompleted: false
        };
      }
      return {
        id: `standby-${c.id}-${selectedDate}`,
        craftsmanId: c.id,
        craftsmanName: c.name,
        skillTier: c.skillTier || 'Grade B',
        isStandby: true,
        liveStatus: 'STANDBY',
        statusLabel: 'Standby (Idle)',
        statusColor: '#94a3b8',
        statusBg: 'rgba(148, 163, 184, 0.1)',
        statusBorder: 'rgba(255, 255, 255, 0.12)',
        isCompleted: false
      };
    });

  // Sort all benches sequentially by Bench ID (C001, C002, ...)
  const enrichedFloorOrders = [...activeOrdersEnriched, ...idleOrLeaveBenches].sort((a, b) => {
    const idA = a.craftsmanId || a.id || '';
    const idB = b.craftsmanId || b.id || '';
    return idA.localeCompare(idB, undefined, { numeric: true });
  });

  // Apply filters
  const filteredFloorOrders = enrichedFloorOrders.filter(item => {
    // Status filter
    if (floorStatusFilter === 'ACTIVE' && (item.isCompleted || item.liveStatus === 'PAUSED' || item.isLeave || item.isStandby)) return false;
    if (floorStatusFilter === 'ON_TRACK' && item.liveStatus !== 'ON_TRACK') return false;
    if (floorStatusFilter === 'PAUSED' && item.liveStatus !== 'PAUSED') return false;
    if (floorStatusFilter === 'AT_RISK' && item.liveStatus !== 'AT_RISK') return false;
    if (floorStatusFilter === 'OVERDUE' && item.liveStatus !== 'OVERDUE') return false;
    if (floorStatusFilter === 'COMPLETED' && !item.isCompleted) return false;
    if (floorStatusFilter === 'STANDBY' && !item.isStandby) return false;
    if (floorStatusFilter === 'LEAVE' && !item.isLeave) return false;

    // Search query
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchName = (item.craftsmanName || '').toLowerCase().includes(q);
      const matchBench = (item.craftsmanId || '').toLowerCase().includes(q);
      const matchWO = (item.workOrder || '').toLowerCase().includes(q);
      const matchDesign = (item.designCode || '').toLowerCase().includes(q) || 
        (item.designName || '').toLowerCase().includes(q) ||
        (item.suiteName || '').toLowerCase().includes(q) ||
        (item.items && item.items.some(it => (it.designCode || '').toLowerCase().includes(q) || (it.designName || '').toLowerCase().includes(q)));
      const matchClient = (item.channelName || '').toLowerCase().includes(q);
      const matchReason = (item.leaveReason || '').toLowerCase().includes(q);
      return matchName || matchBench || matchWO || matchDesign || matchClient || matchReason;
    }
    return true;
  });

  // KPI calculations
  const totalBenches = enrichedFloorOrders.length;
  const completedCount = enrichedFloorOrders.filter(o => o.isCompleted).length;
  const onTrackCount = enrichedFloorOrders.filter(o => o.liveStatus === 'ON_TRACK').length;
  const pausedCount = enrichedFloorOrders.filter(o => o.liveStatus === 'PAUSED').length;
  const atRiskCount = enrichedFloorOrders.filter(o => o.liveStatus === 'AT_RISK').length;
  const overdueCount = enrichedFloorOrders.filter(o => o.liveStatus === 'OVERDUE').length;
  const activeCount = enrichedFloorOrders.filter(o => !o.isCompleted && !o.isLeave && !o.isStandby).length;
  const standbyCount = enrichedFloorOrders.filter(o => o.isStandby).length;
  const leaveCount = enrichedFloorOrders.filter(o => o.isLeave).length;

  // Automated Overdue Alarm (Plays loud alert.wav ONLY when orders become OVERDUE)
  const alertedOverdueOrdersRef = useRef(new Set());
  const isInitialMountRef = useRef(true);
  const [autoOverdueAlarm, setAutoOverdueAlarm] = useState(() => {
    try {
      return localStorage.getItem('ashadi_auto_overdue_sound') !== 'false';
    } catch (e) {
      return true;
    }
  });

  // Reset alerted orders when date changes
  useEffect(() => {
    isInitialMountRef.current = true;
    alertedOverdueOrdersRef.current = new Set();
  }, [selectedDate]);

  // Automated Alarm Sound for Live Floor Monitor (100% silent on past dates and tab switching)
  useEffect(() => {
    // Past historical dates are closed shifts (evaluated at 08:00 PM close) — never play alarm when viewing history
    if (isPastDate && simulationMode === 'REAL') return;

    if (!autoOverdueAlarm) return;
    const overdues = enrichedFloorOrders.filter(o => o.liveStatus === 'OVERDUE');

    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      overdues.forEach(o => {
        const id = o.craftsmanId || o.allocationId || o.id;
        if (id) alertedOverdueOrdersRef.current.add(id);
      });
      return;
    }

    if (overdues.length === 0) return;

    // Only ring alarm when an active bench turns OVERDUE while watching the live floor
    const newlyOverdue = overdues.filter(o => {
      const id = o.craftsmanId || o.allocationId || o.id;
      return id && !alertedOverdueOrdersRef.current.has(id);
    });

    if (newlyOverdue.length > 0) {
      try {
        const audio = new Audio('/sounds/alert.wav');
        audio.volume = 0.85;
        audio.play().catch(() => {});
      } catch (e) {}
      newlyOverdue.forEach(o => {
        const id = o.craftsmanId || o.allocationId || o.id;
        if (id) alertedOverdueOrdersRef.current.add(id);
      });
    }
  }, [enrichedFloorOrders, autoOverdueAlarm, isPastDate, simulationMode]);

  // Handle Quick Check-In / Vault Modal Submission
  // Next unfinished order in the same craftsman's queue that has gold issued in the same metal
  const getNextQueuedGoldOrder = (order) => {
    if (!order || !Array.isArray(allocations)) return null;
    const isDoneOrder = (o) => o.status === 'Completed' || (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== '');
    const sameKey = (o) => String(o.craftsmanId || '').toUpperCase() === String(order.craftsmanId || '').toUpperCase()
      && (o.metalType || 'Gold 22K') === (order.metalType || 'Gold 22K');
    const qKey = (o) => [
      o.date || '9999-12-31',
      String(timeStringToMinutes(o.orderGivenTime || o.dispatchTime || o.orderStartTime, 435)).padStart(5, '0'),
      o.createdAt || ''
    ].join('|');
    const myId = order.id || order._id;
    const myKey = qKey(order);
    const candidates = allocations
      .filter(o => (o.id || o._id) !== myId && sameKey(o) && !isDoneOrder(o) && (parseFloat(o.goldIssuedGrams) || 0) > 0)
      .filter(o => qKey(o) >= myKey)
      .sort((x, y) => qKey(x).localeCompare(qKey(y)));
    for (const o of candidates) {
      const need = (parseFloat(o.goldIssuedGrams) || 0) - (parseFloat(o.goldOffsetGrams) || 0);
      if (need > 0.005) return { order: o, needGrams: parseFloat(need.toFixed(3)) };
    }
    return null;
  };

  const handleConfirmVaultReturn = (e) => {
    e.preventDefault();
    if (!completingAlloc || !onUpdateAllocation) return;

    const actualHoursNum = parseFloat(vaultActualHours);
    const completedQtyNum = parseInt(vaultCompletedQty, 10) || completingAlloc.qtyAllocated || 1;
    const finishGramsNum = vaultFinishGrams ? parseFloat(vaultFinishGrams) : null;
    // Gold actually handed back to the workshop = ONLY what the user types (default 0).
    // Leftover gold (Issued - Item - Allowed loss) that is not returned stays with the craftsman
    // and is either carried to his next order or stays "in hand" in the ledger.
    let scrapGramsNum = 0;   // actually returned to workshop
    let carryGramsNum = 0;   // moved to next order
    let carryNextInfo = null;
    let leftoverNum = 0;
    if (completingAlloc.goldIssuedGrams && finishGramsNum) {
      const issuedNum = parseFloat(completingAlloc.goldIssuedGrams) || 0;
      const pct = getMetalScrapCeiling(completingAlloc.metalType);
      leftoverNum = Math.max(0, parseFloat((issuedNum - finishGramsNum - finishGramsNum * (pct / 100)).toFixed(3)));
      scrapGramsNum = Math.max(0, parseFloat(vaultGoldReturned) || 0);
      const stillHeld = Math.max(0, parseFloat((leftoverNum - scrapGramsNum).toFixed(3)));
      carryNextInfo = (vaultCarryForward && stillHeld > 0.005) ? getNextQueuedGoldOrder(completingAlloc) : null;
      carryGramsNum = carryNextInfo ? parseFloat(Math.min(stillHeld, carryNextInfo.needGrams).toFixed(3)) : 0;
    }

    let recon = null;
    let returnedGramsNum = null;
    let scrapLoss = null;

    if (completingAlloc.goldIssuedGrams && finishGramsNum) {
      // Leftover that is still with the craftsman is accounted for (not a loss), so the loss % stays honest
      recon = calculateGoldWastageReconciliation(
        completingAlloc.goldIssuedGrams,
        finishGramsNum,
        Math.max(leftoverNum, scrapGramsNum),
        completingAlloc.metalType || 'Gold 22K'
      );
      returnedGramsNum = recon.totalAccountedGrams;
      scrapLoss = recon.actualLossPct;
    } else if (completingAlloc.goldIssuedGrams && vaultGoldReturned) {
      returnedGramsNum = parseFloat(vaultGoldReturned);
      scrapLoss = parseFloat((((completingAlloc.goldIssuedGrams - returnedGramsNum) / completingAlloc.goldIssuedGrams) * 100).toFixed(2));
    }

    const assumed = completingAlloc.assumedHours || (completingAlloc.budgetedSMT / 60);
    const varianceHours = actualHoursNum ? parseFloat((actualHoursNum - assumed).toFixed(2)) : 0;
    const variancePct = assumed > 0 ? parseFloat(((varianceHours / assumed) * 100).toFixed(1)) : 0;

    const now = new Date();
    const timeStr = `${String(now.getHours() % 12 || 12).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${now.getHours() >= 12 ? 'PM' : 'AM'}`;

    const targetId = completingAlloc.id || completingAlloc._id;

    // Carry leftover gold forward to the next order in the craftsman's queue (reduces that order's issue)
    if (carryNextInfo && carryGramsNum > 0.005) {
      const nextOrder = carryNextInfo.order;
      const newOffset = parseFloat(((parseFloat(nextOrder.goldOffsetGrams) || 0) + carryGramsNum).toFixed(3));
      onUpdateAllocation(nextOrder.id || nextOrder._id, {
        ...nextOrder,
        goldOffsetGrams: newOffset,
        netGoldIssuedGrams: parseFloat(((parseFloat(nextOrder.goldIssuedGrams) || 0) - newOffset).toFixed(3))
      });
    }

    onUpdateAllocation(targetId, {
      ...completingAlloc,
      actualHours: actualHoursNum,
      finishedItemGrams: finishGramsNum,
      scrapReturnedGrams: scrapGramsNum,
      goldReturnedGrams: returnedGramsNum,
      allowedWastageGrams: recon ? recon.allowedWastageGrams : null,
      expectedScrapGrams: recon ? recon.expectedScrapGrams : null,
      actualLossGrams: recon ? recon.actualLossGrams : null,
      goldLossPct: scrapLoss,
      qtyAllocated: completedQtyNum,
      varianceHours,
      variancePct,
      status: 'Completed',
      completedAtTime: timeStr
    });

    triggerScanNotification({
      craftsmanName: completingAlloc.craftsmanName,
      craftsmanId: completingAlloc.craftsmanId,
      skillTier: completingAlloc.skillTier,
      workOrder: completingAlloc.workOrder,
      designName: completingAlloc.designName || completingAlloc.designCode,
      actionTitle: 'Vaulted & Piecework Pay Logged',
      actionIcon: '💎',
      actionColor: '#10b981',
      timeStr,
      allocationId: targetId,
      source: 'VAULT_STORE'
    });

    setCompletingAlloc(null);
    setVaultHoursEdited(false);
    setVaultNightWorked(false);
    setVaultActualHours('');
    setVaultFinishGrams('');
    setVaultScrapGrams('');
    setVaultGoldReturned('');
  };

  // Quick pause / resume bench toggle
  const handleTogglePause = (order) => {
    if (!onUpdateAllocation) return;
    const isCurrentlyPaused = order.liveStatus === 'PAUSED' || (order.status && (order.status === 'Paused' || order.status.includes('Paused')));
    const newStatus = isCurrentlyPaused ? 'In Progress' : 'Paused';
    const targetId = order.id || order._id;

    // Resume an order that was paused because an urgent order was inserted: continue with the REMAINING time
    if (isCurrentlyPaused && order.pausedForUrgent) {
      const isOpen = (o) => !(o.status === 'Completed' || (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== ''));
      const blocking = (allocations || []).find(o => o.isUrgent && isOpen(o) && (o.id || o._id) !== targetId
        && String(o.craftsmanId || '').toUpperCase() === String(order.craftsmanId || '').toUpperCase());
      if (blocking && !window.confirm(`Urgent order ${blocking.workOrder} is still in progress for ${order.craftsmanName}. Resume ${order.workOrder} anyway?`)) {
        return;
      }
      const nowD = new Date();
      onUpdateAllocation(targetId, {
        ...order,
        status: 'In Progress',
        pausedForUrgent: false,
        pausedAt: null,
        resumeAtDate: getLocalDateStr(nowD),
        resumeAtMin: nowD.getHours() * 60 + nowD.getMinutes()
      });
      return;
    }
    // Track manual pause time so it can be removed from the Actual Hours Taken
    const nowP = new Date();
    const nowDateStr = getLocalDateStr(nowP);
    const nowMinP = nowP.getHours() * 60 + nowP.getMinutes();
    if (newStatus === 'Paused') {
      onUpdateAllocation(targetId, { ...order, status: newStatus, manualPauseStartDate: nowDateStr, manualPauseStartMin: nowMinP });
    } else {
      let added = 0;
      if (order.manualPauseStartDate) {
        added = countWorkingMinutesBetween(order.manualPauseStartDate, order.manualPauseStartMin || 0, nowDateStr, nowMinP, false);
      }
      onUpdateAllocation(targetId, {
        ...order,
        status: newStatus,
        manualPausedWorkMins: (parseFloat(order.manualPausedWorkMins) || 0) + added,
        manualPauseStartDate: null,
        manualPauseStartMin: null
      });
    }
  };

  return (
    <div>
      {/* Floating Live Scan Notification Toast */}
      {scanNotification && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 99998,
            background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.98) 0%, rgba(30, 41, 59, 0.98) 100%)',
            border: `2px solid ${scanNotification.actionColor || '#38bdf8'}`,
            borderRadius: '14px',
            padding: '14px 18px',
            boxShadow: `0 16px 40px rgba(0, 0, 0, 0.85), 0 0 24px ${scanNotification.actionColor ? `${scanNotification.actionColor}66` : 'rgba(56, 189, 248, 0.4)'}`,
            minWidth: '300px',
            maxWidth: '400px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
            animation: 'fadeIn 0.25s ease-out'
          }}
        >
          <div style={{
            fontSize: '22px',
            background: 'rgba(255, 255, 255, 0.08)',
            borderRadius: '10px',
            width: '40px',
            height: '40px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            {scanNotification.actionIcon || '⚡'}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: '900', color: scanNotification.actionColor || '#38bdf8', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                {scanNotification.actionTitle}
              </span>
              <span style={{ fontSize: '10px', color: '#94a3b8', fontFamily: 'monospace' }}>
                {scanNotification.timeStr}
              </span>
            </div>
            <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#f8fafc', marginTop: '3px' }}>
              {scanNotification.craftsmanName}{' '}
              {scanNotification.craftsmanId && (
                <span style={{ fontSize: '11px', color: '#fef08a', background: 'rgba(212, 175, 55, 0.2)', padding: '1px 6px', borderRadius: '4px' }}>
                  {scanNotification.craftsmanId}
                </span>
              )}
            </div>
            <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '2px' }}>
              {scanNotification.workOrder} • {scanNotification.designName}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setScanNotification(null);
              setHighlightedBenchId(null);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '2px',
              display: 'flex',
              alignItems: 'center'
            }}
            title="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Top Floor Header */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.9) 100%)',
        border: '1px solid rgba(212, 175, 55, 0.35)',
        borderRadius: '14px',
        padding: '20px 24px',
        marginBottom: '20px',
        boxShadow: '0 8px 30px rgba(0, 0, 0, 0.45)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px', flexWrap: 'wrap' }}>
              <div style={{
                background: 'rgba(239, 68, 68, 0.2)',
                border: '1px solid rgba(239, 68, 68, 0.5)',
                color: '#fca5a5',
                padding: '3px 9px',
                borderRadius: '20px',
                fontSize: '11px',
                fontWeight: '900',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#ef4444', display: 'inline-block', boxShadow: '0 0 8px #ef4444' }}></span>
                REAL-TIME MONITOR
              </div>
              <div style={{
                background: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                color: '#4ade80',
                padding: '3px 9px',
                borderRadius: '20px',
                fontSize: '11px',
                fontWeight: 'bold',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
              title="Automatic multi-device synchronization active (Phone Kiosk <-> Laptop Live Monitor auto-updates every 3.5s)"
              >
                <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10b981', display: 'inline-block', boxShadow: '0 0 8px #10b981' }}></span>
                <span>☁️ Live Cloud Sync (3.5s)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowQRKiosk(true)}
                className="btn-gold-primary"
                style={{ fontSize: '11px', padding: '3px 10px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                title="Open Floor Kiosk Scanner for craftsmen without computers"
              >
                <QrCode size={13} />
                <span>📷 Floor QR Kiosk</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBatchPrintModal(true)}
                className="btn-ghost-secondary"
                style={{ fontSize: '11px', padding: '3px 10px', borderColor: 'rgba(52, 211, 153, 0.5)', color: '#34d399', background: 'rgba(52, 211, 153, 0.12)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                title="Batch print all dispatched bench QR slips for this shift (4 per A4 sheet with cut lines)"
              >
                <Printer size={13} color="#34d399" />
                <span>🖨️ Batch Print Slips (4 / A4)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextVal = !autoOverdueAlarm;
                  setAutoOverdueAlarm(nextVal);
                  try {
                    localStorage.setItem('ashadi_auto_overdue_sound', String(nextVal));
                  } catch (e) {}
                  if (nextVal) {
                    try {
                      const a = new Audio('/sounds/alert.wav');
                      a.volume = 0.85;
                      a.play().catch(() => {});
                    } catch (e) {}
                  }
                }}
                className="btn-ghost-secondary"
                style={{
                  fontSize: '11px',
                  padding: '3px 10px',
                  borderColor: autoOverdueAlarm ? '#ff2e56' : 'rgba(255, 255, 255, 0.15)',
                  color: autoOverdueAlarm ? '#fda4af' : '#94a3b8',
                  background: autoOverdueAlarm ? 'rgba(239, 68, 68, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: 'pointer'
                }}
                title={autoOverdueAlarm ? "Overdue Alarm is ACTIVE: Rings alert.wav automatically when orders pass target ETA" : "Overdue Alarm is MUTED"}
              >
                <span>{autoOverdueAlarm ? '🔔' : '🔕'}</span>
                <span>{autoOverdueAlarm ? 'Overdue Alarm: ON' : 'Overdue Alarm: OFF'}</span>
              </button>
              <h1 className="live-floor-main-title" style={{ fontSize: '20px', fontWeight: 'bold', color: '#fef08a', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Activity size={20} color="#d4af37" />
                Live Shop Floor Tracker & Dynamic ETA Countdown
              </h1>
            </div>
            <p className="live-floor-main-subtitle" style={{ fontSize: '13px', color: '#cbd5e1', margin: 0, lineHeight: '1.5' }}>
              Precision SMT-driven countdown predicting exact completion times per bench, factoring in craftsman skill tier and plant tea/lunch breaks.
            </p>
          </div>

          {/* Plant Clock & Simulation Controls */}
          <div className="floor-clock-panel" style={{
            background: 'rgba(10, 17, 40, 0.85)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            borderRadius: '10px',
            padding: '12px 18px',
            textAlign: 'right',
            minWidth: '220px',
            maxWidth: '100%',
            boxSizing: 'border-box'
          }}>
            <div className="floor-clock-label" style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '4px' }}>
              Factory Floor Time (13-Hour Shift)
            </div>
            <div style={{ fontSize: '22px', fontWeight: '900', color: '#38bdf8', fontFamily: 'monospace' }}>
              {simulationMode === 'REAL' && !isPastDate && !isFutureDate ? (
                <>
                  <span style={{ color: '#4ade80' }}>
                    {currentRealTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
                  </span>
                  <span style={{ fontSize: '11px', color: '#4ade80', marginLeft: '6px', fontWeight: 'bold' }}>
                    (Live Ticking ⚡)
                  </span>
                </>
              ) : (
                <>
                  {formatMinutesToTime(effectiveMinuteOfDay)}
                  {simulationMode !== 'REAL' && <span style={{ fontSize: '11px', color: '#f59e0b', marginLeft: '6px' }}>(Simulated)</span>}
                  {simulationMode === 'REAL' && isPastDate && <span style={{ fontSize: '11px', color: '#fda4af', marginLeft: '6px' }}>(Shift Concluded)</span>}
                  {simulationMode === 'REAL' && isFutureDate && <span style={{ fontSize: '11px', color: '#94a3b8', marginLeft: '6px' }}>(Upcoming Shift)</span>}
                </>
              )}
            </div>
            <div style={{ fontSize: '11px', marginTop: '4px', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' }}>
              {isPastDate && simulationMode === 'REAL' ? (
                <span style={{ color: '#fda4af', fontWeight: 'bold' }}>
                  🏁 Historical Shift Record (Evaluated at 08:00 PM Shift Close)
                </span>
              ) : activeBreak ? (
                <span style={{ color: '#fbbf24', fontWeight: 'bold' }}>
                  ☕ {activeBreak.name} Active ({formatMinutesToTime(activeBreak.start)} - {formatMinutesToTime(activeBreak.end)})
                </span>
              ) : isNightShift ? (
                <span style={{ color: '#c084fc', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  🌙 Night Work & Overtime Active (Post-8:00 PM Bench Window)
                </span>
              ) : isShiftActive ? (
                <span style={{ color: '#4ade80', fontWeight: 'bold' }}>
                  🟢 Standard Shift Active (07:00 AM – 08:00 PM Window)
                </span>
              ) : (
                <span style={{ color: '#94a3b8' }}>
                  🌌 Early Morning Standby (Pre-07:00 AM)
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Shift Simulation Slider / Quick Presets */}
        <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#cbd5e1' }}>
            <Sliders size={14} color="#d4af37" />
            <span className="shift-simulation-label" style={{ fontWeight: 'bold', color: '#fef08a' }}>Shift Simulation Mode:</span>
            <span className="shift-simulation-hint" style={{ color: '#94a3b8', fontSize: '11px' }}>(Jump to any shift window to test ETA countdowns & break triggers)</span>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              onClick={() => setSimulationMode('REAL')}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'REAL' ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'REAL' ? '#38bdf8' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'REAL' ? 'rgba(56, 189, 248, 0.2)' : 'transparent',
                color: simulationMode === 'REAL' ? '#38bdf8' : '#94a3b8',
                fontWeight: simulationMode === 'REAL' ? 'bold' : 'normal'
              }}
            >
              🔴 Live Clock
            </button>
            <button
              onClick={() => { setSimulationMode('SIMULATED'); setSimulatedMinutes(7 * 60 + 15); }}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'SIMULATED' && simulatedMinutes === 435 ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'SIMULATED' && simulatedMinutes === 435 ? '#d4af37' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'SIMULATED' && simulatedMinutes === 435 ? 'rgba(212, 175, 55, 0.2)' : 'transparent',
                color: simulationMode === 'SIMULATED' && simulatedMinutes === 435 ? '#fef08a' : '#cbd5e1'
              }}
            >
              🌅 07:15 AM (Shift Start)
            </button>
            <button
              onClick={() => { setSimulationMode('SIMULATED'); setSimulatedMinutes(8 * 60 + 40); }}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'SIMULATED' && simulatedMinutes === 520 ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'SIMULATED' && simulatedMinutes === 520 ? '#fbbf24' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'SIMULATED' && simulatedMinutes === 520 ? 'rgba(251, 191, 36, 0.2)' : 'transparent',
                color: simulationMode === 'SIMULATED' && simulatedMinutes === 520 ? '#fbbf24' : '#cbd5e1'
              }}
            >
              🥣 08:40 AM (Breakfast)
            </button>
            <button
              onClick={() => { setSimulationMode('SIMULATED'); setSimulatedMinutes(9 * 60 + 30); }}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'SIMULATED' && simulatedMinutes === 570 ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'SIMULATED' && simulatedMinutes === 570 ? '#d4af37' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'SIMULATED' && simulatedMinutes === 570 ? 'rgba(212, 175, 55, 0.2)' : 'transparent',
                color: simulationMode === 'SIMULATED' && simulatedMinutes === 570 ? '#fef08a' : '#cbd5e1'
              }}
            >
              🔨 09:30 AM (Morning Bench)
            </button>
            <button
              onClick={() => { setSimulationMode('SIMULATED'); setSimulatedMinutes(10 * 60 + 35); }}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'SIMULATED' && simulatedMinutes === 635 ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'SIMULATED' && simulatedMinutes === 635 ? '#fbbf24' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'SIMULATED' && simulatedMinutes === 635 ? 'rgba(251, 191, 36, 0.2)' : 'transparent',
                color: simulationMode === 'SIMULATED' && simulatedMinutes === 635 ? '#fbbf24' : '#cbd5e1'
              }}
            >
              ☕ 10:35 AM (Tea Break)
            </button>
            <button
              onClick={() => { setSimulationMode('SIMULATED'); setSimulatedMinutes(13 * 60 + 15); }}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'SIMULATED' && simulatedMinutes === 795 ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'SIMULATED' && simulatedMinutes === 795 ? '#fbbf24' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'SIMULATED' && simulatedMinutes === 795 ? 'rgba(251, 191, 36, 0.2)' : 'transparent',
                color: simulationMode === 'SIMULATED' && simulatedMinutes === 795 ? '#fbbf24' : '#cbd5e1'
              }}
            >
              🍱 01:15 PM (Lunch)
            </button>
            <button
              onClick={() => { setSimulationMode('SIMULATED'); setSimulatedMinutes(14 * 60 + 45); }}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'SIMULATED' && simulatedMinutes === 885 ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'SIMULATED' && simulatedMinutes === 885 ? '#d4af37' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'SIMULATED' && simulatedMinutes === 885 ? 'rgba(212, 175, 55, 0.2)' : 'transparent',
                color: simulationMode === 'SIMULATED' && simulatedMinutes === 885 ? '#fef08a' : '#cbd5e1'
              }}
            >
              ⚡ 02:45 PM (Afternoon)
            </button>
            <button
              onClick={() => { setSimulationMode('SIMULATED'); setSimulatedMinutes(19 * 60 + 30); }}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'SIMULATED' && simulatedMinutes === 1170 ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'SIMULATED' && simulatedMinutes === 1170 ? '#fbbf24' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'SIMULATED' && simulatedMinutes === 1170 ? 'rgba(251, 191, 36, 0.2)' : 'transparent',
                color: simulationMode === 'SIMULATED' && simulatedMinutes === 1170 ? '#fde047' : '#cbd5e1'
              }}
            >
              🍛 07:30 PM (Night Dinner)
            </button>
            <button
              onClick={() => { setSimulationMode('SIMULATED'); setSimulatedMinutes(21 * 60 + 15); }}
              className={`btn-ghost-secondary shift-sim-preset-btn ${simulationMode === 'SIMULATED' && simulatedMinutes === 1275 ? 'active' : ''}`}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: simulationMode === 'SIMULATED' && simulatedMinutes === 1275 ? '#c084fc' : 'rgba(255, 255, 255, 0.1)',
                background: simulationMode === 'SIMULATED' && simulatedMinutes === 1275 ? 'rgba(168, 85, 247, 0.25)' : 'transparent',
                color: simulationMode === 'SIMULATED' && simulatedMinutes === 1275 ? '#e9d5ff' : '#cbd5e1'
              }}
            >
              🌙 09:15 PM (Night Work / OT)
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards Ribbon */}
      <div className="floor-kpis-ribbon" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px', marginBottom: '20px' }}>
        <div className="floor-kpi-card floor-kpi-card-dispatched" style={{ background: 'rgba(15, 23, 42, 0.8)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '10px', padding: '14px' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 'bold' }}>Dispatched Benches</div>
          <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#f8fafc', marginTop: '4px' }}>{totalBenches}</div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{activeCount} active in progress</div>
        </div>

        <div className="floor-kpi-card floor-kpi-card-ontrack" style={{ background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '10px', padding: '14px' }}>
          <div style={{ fontSize: '11px', color: '#6ee7b7', textTransform: 'uppercase', fontWeight: 'bold' }}>🟢 On Track (Pacing Well)</div>
          <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#4ade80', marginTop: '4px' }}>{onTrackCount}</div>
          <div style={{ fontSize: '11px', color: '#6ee7b7', marginTop: '2px' }}>ETA on or ahead of budget</div>
        </div>

        <div className="floor-kpi-card floor-kpi-card-lagging" style={{ background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '10px', padding: '14px' }}>
          <div style={{ fontSize: '11px', color: '#fde047', textTransform: 'uppercase', fontWeight: 'bold' }}>🟡 Pace at Risk (Lagging)</div>
          <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#fbbf24', marginTop: '4px' }}>{atRiskCount}</div>
          <div style={{ fontSize: '11px', color: '#fef08a', marginTop: '2px' }}>High bench time spent</div>
        </div>

        <div className="floor-kpi-card floor-kpi-card-overdue" style={{ background: 'rgba(255, 46, 86, 0.08)', border: '1px solid rgba(255, 46, 86, 0.35)', borderRadius: '10px', padding: '14px' }}>
          <div style={{ fontSize: '11px', color: '#fda4af', textTransform: 'uppercase', fontWeight: 'bold' }}>🚨 Critical Overdue</div>
          <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#ff2e56', marginTop: '4px' }}>{overdueCount}</div>
          <div style={{ fontSize: '11px', color: '#fca5a5', marginTop: '2px' }}>Past target ETA ceiling</div>
        </div>

        <div className="floor-kpi-card floor-kpi-card-vaulted" style={{ background: 'rgba(56, 189, 248, 0.08)', border: '1px solid rgba(56, 189, 248, 0.3)', borderRadius: '10px', padding: '14px' }}>
          <div style={{ fontSize: '11px', color: '#7dd3fc', textTransform: 'uppercase', fontWeight: 'bold' }}>✅ Completed & Vaulted</div>
          <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#38bdf8', marginTop: '4px' }}>{completedCount}</div>
          <div style={{ fontSize: '11px', color: '#bae6fd', marginTop: '2px' }}>Scrap & hours recorded</div>
        </div>
      </div>

      {/* Date & Filter Controls Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '18px' }}>
        {/* Date Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Calendar size={15} color="#d4af37" />
          <span style={{ fontSize: '12px', color: '#cbd5e1', fontWeight: 'bold' }}>Shift Date:</span>
          <input 
            type="date"
            value={selectedDate}
            onChange={(e) => updateSelectedDate(e.target.value)}
            style={{ padding: '4px 10px', fontSize: '12px', fontWeight: 'bold', color: '#fef08a', background: 'rgba(15, 23, 42, 0.8)', border: '1px solid rgba(212, 175, 55, 0.4)', borderRadius: '6px' }}
          />
          <button
            type="button"
            onClick={() => updateSelectedDate(getLocalDateStr())}
            className="floor-today-switch-btn"
            style={{
              padding: '4px 10px',
              fontSize: '11px',
              fontWeight: 'bold',
              borderRadius: '6px',
              cursor: 'pointer',
              border: selectedDate === getLocalDateStr() ? '1px solid #10b981' : '1px solid rgba(245, 158, 11, 0.5)',
              background: selectedDate === getLocalDateStr() ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.15)',
              color: selectedDate === getLocalDateStr() ? '#4ade80' : '#fef08a',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px'
            }}
            title="Switch to Today's Live Date"
          >
            {selectedDate === getLocalDateStr() ? '🟢 Today (Live Active)' : '⚡ Switch to Today (Live)'}
          </button>
        </div>

        {/* Historical Past Date Alert Banner */}
        {isPastDate && (
          <div style={{
            width: '100%',
            marginTop: '10px',
            padding: '9px 14px',
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '12px',
            color: '#fca5a5'
          }}>
            <span>
              ℹ️ <strong>Historical Shift View:</strong> Showing concluded shift records for <strong>{selectedDate}</strong> (evaluated at 08:00 PM shift close). Real-time clock only ticks on Today's active shift.
            </span>
            <button
              type="button"
              onClick={() => updateSelectedDate(getLocalDateStr())}
              style={{
                background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                color: '#fff',
                border: 'none',
                padding: '4px 12px',
                borderRadius: '5px',
                fontSize: '11px',
                fontWeight: 'bold',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              ⚡ Return to Live Today ({getLocalDateStr()})
            </button>
          </div>
        )}

        {/* Search Box */}
        <div style={{ position: 'relative', minWidth: '240px', flex: 1, maxWidth: '340px' }}>
          <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
          <input 
            type="text"
            placeholder="Search bench, craftsman, work order..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: '100%', paddingLeft: '32px', height: '32px', fontSize: '12px' }}
          />
        </div>

        {/* Status Filter Pills */}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'ALL', label: `All (${enrichedFloorOrders.length})` },
            { id: 'ACTIVE', label: `Active (${activeCount})` },
            { id: 'ON_TRACK', label: `🟢 On Track (${onTrackCount})` },
            { id: 'PAUSED', label: `☕ On Break (${pausedCount})` },
            { id: 'AT_RISK', label: `⚠️ Lagging (${atRiskCount})` },
            { id: 'OVERDUE', label: `🚨 Overdue (${overdueCount})` },
            { id: 'COMPLETED', label: `🔵 Vault Done (${completedCount})` },
            { id: 'STANDBY', label: `⚪ Standby (${standbyCount})` },
            { id: 'LEAVE', label: `🚫 On Leave (${leaveCount})` }
          ].map(f => (
            <button
              key={f.id}
              onClick={() => setFloorStatusFilter(f.id)}
              className="btn-ghost-secondary floor-filter-pill"
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderColor: floorStatusFilter === f.id ? '#d4af37' : 'rgba(255, 255, 255, 0.08)',
                color: floorStatusFilter === f.id ? 'var(--gold-light, #fef08a)' : '#94a3b8',
                background: floorStatusFilter === f.id ? 'rgba(212, 175, 55, 0.2)' : 'transparent',
                fontWeight: floorStatusFilter === f.id ? 'bold' : 'normal'
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bench Station Grid */}
      {filteredFloorOrders.length === 0 ? (
        <div style={{
          background: 'rgba(15, 23, 42, 0.6)',
          border: '1px dashed rgba(255, 255, 255, 0.15)',
          borderRadius: '12px',
          padding: '40px 20px',
          textAlign: 'center',
          color: '#94a3b8'
        }}>
          <Clock size={32} color="#64748b" style={{ margin: '0 auto 12px' }} />
          <h3 style={{ color: '#cbd5e1', fontSize: '15px', marginBottom: '6px' }}>No Active Benches Found for {selectedDate}</h3>
          <p style={{ fontSize: '12px', margin: 0 }}>
            Switch dates or click "Fast {craftsmenCount}-Bench Batch Worksheet" in the Daily Dispatch tab to populate work orders.
          </p>
        </div>
      ) : (
        <div className="floor-benches-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '16px' }}>
          {filteredFloorOrders.map(order => {
            const ceiling = getMetalScrapCeiling(order.metalType);
            const isHighlighted = highlightedBenchId && (
              highlightedBenchId === order.id || 
              highlightedBenchId === order._id || 
              highlightedBenchId === order.craftsmanId || 
              (order.workOrder && String(highlightedBenchId).includes(order.workOrder))
            );

            return (
              <div 
                key={order.id}
                id={`bench-card-${order.craftsmanId}`}
                className="floor-bench-card"
                style={{
                  background: isHighlighted ? 'rgba(30, 41, 59, 0.95)' : 'rgba(15, 23, 42, 0.85)',
                  border: isHighlighted ? `2px solid ${scanNotification?.actionColor || '#38bdf8'}` : `1px solid ${order.statusBorder}`,
                  borderRadius: '12px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  boxShadow: isHighlighted ? `0 0 35px ${scanNotification?.actionColor ? `${scanNotification.actionColor}99` : 'rgba(56, 189, 248, 0.9)'}` : order.liveStatus === 'OVERDUE' ? '0 0 16px rgba(239, 68, 68, 0.25)' : order.liveStatus === 'PAUSED' ? '0 0 16px rgba(245, 158, 11, 0.25)' : 'none',
                  transform: isHighlighted ? 'scale(1.025)' : 'none',
                  animation: isHighlighted ? 'benchCardPulse 1.8s ease-in-out infinite' : 'none',
                  transition: 'all 0.3s ease',
                  position: 'relative',
                  overflow: 'hidden'
                }}
              >
                {/* Status Bar Top Line */}
                <div style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: '3px',
                  background: order.statusColor
                }} />

                <div>
                  {/* Card Header: Bench & Craftsman */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '10px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className="floor-bench-card-id" style={{ fontSize: '11px', fontWeight: 'bold', color: '#94a3b8', background: 'rgba(255, 255, 255, 0.08)', padding: '2px 6px', borderRadius: '4px' }}>
                          {order.craftsmanId || 'BENCH'}
                        </span>
                        {isHighlighted && scanNotification && (
                          <span style={{
                            fontSize: '9px',
                            fontWeight: '900',
                            background: scanNotification?.actionColor || '#f59e0b',
                            color: '#000000',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            letterSpacing: '0.5px'
                          }}>
                            🔴 SCANNED NOW
                          </span>
                        )}
                        {isHighlighted && !scanNotification && (
                          <span style={{
                            fontSize: '9px',
                            fontWeight: '900',
                            background: '#d4af37',
                            color: '#0a0f1d',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            letterSpacing: '0.5px'
                          }}>
                            🎯 SELECTED BENCH
                          </span>
                        )}
                        <span className={`floor-bench-card-tier-pill ${order.skillTier === 'Grade A' ? 'tier-a' : order.skillTier === 'Grade B' ? 'tier-b' : 'tier-c'}`} style={{
                          fontSize: '10px',
                          fontWeight: 'bold',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background: order.skillTier === 'Grade A' ? 'rgba(212, 175, 55, 0.2)' : order.skillTier === 'Grade B' ? 'rgba(56, 189, 248, 0.15)' : 'rgba(148, 163, 184, 0.15)',
                          color: order.skillTier === 'Grade A' ? '#fef08a' : order.skillTier === 'Grade B' ? '#7dd3fc' : '#cbd5e1'
                        }}>
                          {order.skillTier || 'Grade B'} {order.skillTier === 'Grade A' ? '(110% Speed)' : order.skillTier === 'Grade C' ? '(85% Speed)' : '(100% Speed)'}
                        </span>
                      </div>
                      <div className="floor-bench-craftsman-name" style={{ fontSize: '15px', fontWeight: 'bold', color: '#f8fafc', marginTop: '4px' }}>
                        {order.craftsmanName}
                      </div>
                    </div>

                    {/* Live Status Badge */}
                    <div style={{
                      background: order.statusBg,
                      color: order.statusColor,
                      border: `1px solid ${order.statusBorder}`,
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 'bold',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}>
                      {order.liveStatus === 'OVERDUE' && <span style={{ fontSize: '13px' }}>🚨</span>}
                      {order.liveStatus === 'AT_RISK' && <span style={{ fontSize: '13px' }}>⚠️</span>}
                      {order.isLeave && <span style={{ fontSize: '13px' }}>🚫</span>}
                      {order.liveStatus === 'COMPLETED' && <CheckCircle2 size={12} />}
                      {order.liveStatus === 'ON_TRACK' && <Activity size={12} />}
                      {order.liveStatus === 'PAUSED' && <Pause size={12} />}
                      {order.statusLabel}
                    </div>
                  </div>

                  {order.isLeave ? (
                    <div className="floor-bench-card-leave" style={{ background: 'rgba(244, 63, 94, 0.12)', border: '1px solid rgba(244, 63, 94, 0.35)', borderRadius: '8px', padding: '14px', marginBottom: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#fda4af' }}>
                          🚫 {order.leaveType}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: 'bold', color: '#f43f5e', background: 'rgba(244, 63, 94, 0.2)', padding: '2px 8px', borderRadius: '4px' }}>
                          -{order.hoursDeducted}h Deducted
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#cbd5e1', marginBottom: '4px' }}>
                        Reason: <strong style={{ color: '#ffffff' }}>{order.leaveReason}</strong>
                      </div>
                      <div style={{ fontSize: '11px', color: '#fda4af' }}>
                        Craftsman on approved leave. Bench capacity unavailable for this shift.
                      </div>
                    </div>
                  ) : order.isStandby ? (
                    <div className="floor-bench-card-standby" style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px dashed rgba(255, 255, 255, 0.15)', borderRadius: '8px', padding: '16px', marginBottom: '12px', textAlign: 'center' }}>
                      <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#cbd5e1', marginBottom: '4px' }}>
                        ⚪ Bench Standby (Idle)
                      </div>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                        No active work order dispatched yet for this bench on {selectedDate}.
                      </div>
                      <div style={{ fontSize: '10px', color: '#64748b', marginTop: '4px' }}>
                        Bench is available for jewellery job allocation.
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Order & Design Details */}
                      <div className="floor-bench-card-details" style={{ background: 'rgba(10, 17, 40, 0.6)', padding: '10px 12px', borderRadius: '8px', marginBottom: '12px', border: '1px solid rgba(255, 255, 255, 0.05)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <span style={{ fontSize: '11px', color: '#d4af37', fontWeight: 'bold' }}>
                            {order.workOrder || order.id}
                            {order.isUrgent && (
                              <span style={{ marginLeft: '6px', fontSize: '9.5px', background: 'rgba(239, 68, 68, 0.2)', color: '#fca5a5', border: '1px solid rgba(239, 68, 68, 0.6)', padding: '1px 6px', borderRadius: '5px', fontWeight: 800 }}>🚨 URGENT</span>
                            )}
                          </span>
                          <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                            Qty: <strong style={{ color: '#f8fafc' }}>{order.qtyAllocated || 1} pcs</strong>
                          </span>
                        </div>

                        <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#f1f5f9', marginBottom: '4px' }}>
                          {order.isSuite ? (
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span style={{ 
                                  background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.3), rgba(217, 119, 6, 0.2))', 
                                  color: '#fbbf24', 
                                  padding: '2px 8px', 
                                  borderRadius: '4px', 
                                  fontSize: '11px',
                                  border: '1px solid rgba(245, 158, 11, 0.4)',
                                  fontWeight: 'bold'
                                }}>
                                  👑 Suite ({order.qtyAllocated || 1} pcs)
                                </span>
                                <span style={{ color: '#fff' }}>{order.suiteName || 'Jewellery Suite / Set'}</span>
                              </div>
                              {order.items && order.items.length > 0 && (
                                <div style={{ fontSize: '10.5px', color: '#cbd5e1', fontWeight: 'normal', marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                  {order.items.map((it, idx) => (
                                    <span key={idx} style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '1px 5px', borderRadius: '3px' }}>
                                      <strong>{it.qty}x</strong> {it.designName || it.designCode}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : (
                            `${order.designCode} — ${order.designName}`
                          )}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: '#94a3b8', flexWrap: 'wrap', gap: '6px' }}>
                          <span>Metal: <strong style={{ color: '#fef08a' }}>{order.metalType || 'Gold 22K'}</strong></span>
                          <span>Route: <strong style={{ color: getCraftingMethodInfo(order.craftingMethod).color }}>{getCraftingMethodInfo(order.craftingMethod).label}</strong></span>
                          <span style={{ color: '#cbd5e1' }}>Destination: <strong>{order.channelName || order.channel}</strong></span>
                        </div>
                      </div>

                      {/* Dynamic ETA & Timing Box with Queue & Multi-Day Rollover */}
                      <div className="floor-bench-card-eta" style={{
                        background: 'rgba(30, 41, 59, 0.5)',
                        border: '1px solid rgba(212, 175, 55, 0.2)',
                        borderRadius: '8px',
                        padding: '10px 12px',
                        marginBottom: '12px'
                      }}>
                        {/* Multi-Day Span Banner (adapts dynamically to 2, 3+ day orders) */}
                        {order.totalSpanDays > 1 && (
                          <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '10.5px',
                            background: 'rgba(56, 189, 248, 0.14)',
                            border: '1px solid rgba(56, 189, 248, 0.35)',
                            color: '#bae6fd',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            marginBottom: '6px'
                          }}>
                            <span>📅 <strong>Day {order.dayIndexInOrder} of {order.totalSpanDays}</strong> {order.isRollover ? `(from ${order.rolloverFromDate || order.date})` : ''}</span>
                            <span>Today: <strong>{Number(order.effectiveAssumedHours || 0).toFixed(1)}h</strong> / Total: <strong>{Number(order.totalOrderAssumedHours || 0).toFixed(1)}h</strong></span>
                          </div>
                        )}

                        {/* Queue Banner if craftsman is busy with previous order */}
                        {order.queueIndex > 0 && !order.isCompleted && (
                          <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '10.5px',
                            background: 'rgba(192, 132, 252, 0.15)',
                            border: '1px solid rgba(192, 132, 252, 0.35)',
                            color: '#e9d5ff',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            marginBottom: '6px'
                          }}>
                            <span>⏳ <strong>In Bench Queue (#{order.queueIndex + 1} of {order.queueTotal})</strong></span>
                            <span>Starts: {order.benchStartDate && order.benchStartDate !== selectedDate ? `${order.benchStartDate} ` : ''}{order.benchStartTimeStr}</span>
                          </div>
                        )}

                        {/* Completed Punctuality Badge */}
                        {order.isCompleted && order.punctualityLabel && (
                          <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '10.5px',
                            background: `${order.punctualityColor || '#10b981'}15`,
                            border: `1px solid ${order.punctualityColor || '#10b981'}40`,
                            color: order.punctualityColor || '#10b981',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            marginBottom: '6px',
                            fontWeight: 'bold'
                          }}>
                            <span>Delivery Status:</span>
                            <span>{order.punctualityLabel}</span>
                          </div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                            Given: <strong style={{ color: '#cbd5e1' }}>{order.orderGivenTimeStr || order.startTimeStr}</strong>
                            {order.startTimeStr && order.startTimeStr !== order.orderGivenTimeStr && (
                              <span style={{ marginLeft: '6px', color: '#38bdf8' }}>
                                Start: <strong>{order.startTimeStr}</strong>
                              </span>
                            )}
                          </div>
                          <div 
                            className="floor-eta-target" 
                            onClick={() => handleOpenQuickTime(order)}
                            title="Click to Quick Adjust Allocated Target Hours & ETA"
                            style={{ 
                              fontSize: '12px', 
                              fontWeight: '900', 
                              color: order.statusColor,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              background: 'rgba(56, 189, 248, 0.1)',
                              border: '1px solid rgba(56, 189, 248, 0.25)',
                              transition: 'all 0.2s ease'
                            }}
                          >
                            <span>🎯 ETA: {order.etaData.targetDate === selectedDate ? order.etaData.timeOnly : (order.etaData.targetDate ? `${order.etaData.targetDate} ${order.etaData.timeOnly}` : order.etaData.targetETATime)}</span>
                            <span style={{ fontSize: '10px' }} title="Adjust Time">⏱️</span>
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div style={{ marginBottom: '6px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '3px' }}>
                            <span style={{ color: '#94a3b8' }}>Working Progress</span>
                            <span style={{ color: order.statusColor, fontWeight: 'bold' }}>
                              {order.liveStatus === 'PAUSED' ? `${order.progressPct}% (Paused)` : `${order.progressPct}%`}
                            </span>
                          </div>
                          <div style={{ height: '6px', background: 'rgba(255, 255, 255, 0.1)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{
                              height: '100%',
                              width: `${order.progressPct}%`,
                              background: order.liveStatus === 'OVERDUE' ? '#ef4444' : (order.liveStatus === 'AT_RISK' || order.liveStatus === 'PAUSED') ? '#f59e0b' : '#10b981',
                              transition: 'width 0.4s ease'
                            }} />
                          </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#94a3b8' }}>
                          <span>Budget: {order.budgetedSMT ? (order.budgetedSMT / 60).toFixed(1) : (order.assumedHours || 4)}h ({order.budgetedSMT}m)</span>
                          <span title={`Factory break offset: ${formatDurationMinutes(order.etaData.totalBreakMinutesEncountered)} encountered (${order.etaData.breakSummary || 'Scheduled Plant Intervals'})`}>
                            Breaks: +{formatDurationMinutes(order.etaData.totalBreakMinutesEncountered)}
                          </span>
                          <span>
                            {order.isCompleted 
                              ? 'Finished' 
                              : order.liveStatus === 'OVERDUE' 
                                ? `Overdue by ${formatDurationMinutes(effectiveMinuteOfDay - order.etaData.targetETAMinutes)}`
                                : `${Math.floor(order.remainingWorkMinutes / 60)}h ${order.remainingWorkMinutes % 60}m left`
                            }
                          </span>
                        </div>
                      </div>

                      {/* Gold Issued / Returned Scrap Audit with 3.75% Breakdown */}
                      {order.goldIssuedGrams && (() => {
                        const issuedNum = parseFloat(order.goldIssuedGrams) || 0;
                        const pieceWeight = order.finishedItemGrams ? parseFloat(order.finishedItemGrams) : (
                          (order.goldIssuedGrams && order.goldReturnedGrams && parseFloat(order.goldReturnedGrams) < issuedNum * 0.9 && (order.goldLossPct > 10 || !order.isCompleted))
                            ? parseFloat(order.goldReturnedGrams)
                            : null
                        );
                        const scrapWeight = order.scrapReturnedGrams ? parseFloat(order.scrapReturnedGrams) : 0;
                        const allowedWastage = pieceWeight ? parseFloat((pieceWeight * (ceiling / 100)).toFixed(3)) : null;
                        const expectedScrap = (pieceWeight && issuedNum) ? parseFloat(Math.max(0, issuedNum - (pieceWeight + allowedWastage)).toFixed(3)) : null;
                        const totalAccounted = (pieceWeight && scrapWeight > 0) ? parseFloat((pieceWeight + scrapWeight).toFixed(3)) : null;
                        const actualLossPct = (totalAccounted && issuedNum > 0) ? parseFloat((((issuedNum - totalAccounted) / issuedNum) * 100).toFixed(2)) : null;
                        const isBalanced = actualLossPct !== null ? actualLossPct <= ceiling : false;

                        return (
                          <div className="floor-bench-card-gold" style={{ background: 'rgba(0, 0, 0, 0.35)', borderRadius: '6px', padding: '6px 10px', marginBottom: '12px', border: '1px solid rgba(212, 175, 55, 0.2)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', marginBottom: '3px' }}>
                              <span style={{ color: '#94a3b8' }}>
                                Issued: <strong style={{ color: '#fef08a' }}>{order.goldIssuedGrams}g</strong> ({order.metalType || 'Gold 22K'})
                              </span>
                              {pieceWeight ? (
                                <span style={{ color: '#38bdf8' }}>
                                  Piece: <strong style={{ color: '#fff' }}>{pieceWeight}g</strong> | Scrap: <strong style={{ color: scrapWeight > 0 ? '#4ade80' : '#fbbf24' }}>{scrapWeight > 0 ? `${scrapWeight}g` : (order.isCompleted ? 'Pending' : 'At Bench')}</strong>
                                </span>
                              ) : order.goldReturnedGrams && order.isCompleted ? (
                                <span style={{ color: order.goldLossPct > ceiling ? '#ef4444' : '#4ade80', fontWeight: 'bold' }}>
                                  Returned: {order.goldReturnedGrams}g ({order.goldLossPct}% loss • max {ceiling}%)
                                </span>
                              ) : (
                                <span style={{ color: '#38bdf8' }}>🟡 Bench In-Progress (Pending Vault Return)</span>
                              )}
                            </div>
                            {pieceWeight && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#94a3b8', borderTop: '1px dashed rgba(255, 255, 255, 0.1)', paddingTop: '3px' }}>
                                <span>Allowed {ceiling}% Loss: <strong style={{ color: '#cbd5e1' }}>{allowedWastage}g</strong> (Exp Scrap: <strong style={{ color: '#fde047' }}>{expectedScrap}g</strong>)</span>
                                <span>
                                  {!order.isCompleted ? (
                                    <span style={{ color: '#38bdf8', fontWeight: '600' }}>At Bench • Pending Return</span>
                                  ) : scrapWeight > 0 ? (
                                    <span style={{ color: isBalanced ? '#4ade80' : '#ef4444', fontWeight: 'bold' }}>
                                      {isBalanced ? `✅ Balanced (Within ${ceiling}%)` : `⚠️ Excess Loss (${actualLossPct}%)`}
                                    </span>
                                  ) : (
                                    <span style={{ color: '#fbbf24', fontWeight: '600' }}>⚠️ Piece Vaulted • Scrap Return Pending (~{expectedScrap}g)</span>
                                  )}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>

                {/* Card Action Buttons Footer */}
                <div className="floor-bench-card-footer" style={{ display: 'flex', gap: '6px', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '10px' }}>
                  {order.isLeave ? (
                    <div style={{ width: '100%', fontSize: '11px', color: '#f87171', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span>🔒 Plant capacity reduced by {order.hoursDeducted}h</span>
                      <span style={{ color: '#94a3b8' }}>Shift Leave Recorded</span>
                    </div>
                  ) : order.isStandby ? (
                    <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>Available for new job</span>
                      {onNavigateTab && (
                        <button 
                          type="button" 
                          className="btn-gold-primary" 
                          onClick={() => onNavigateTab('dispatch')}
                          style={{ fontSize: '11px', padding: '4px 10px' }}
                        >
                          + Dispatch Work
                        </button>
                      )}
                    </div>
                  ) : !order.isCompleted ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setCompletingAlloc(order);
                          // Auto-calc actual hours: Given/bench start -> now, minus breaks, off-shift & paused time
                          const nowD = new Date();
                          setVaultNow(nowD);
                          setVaultHoursEdited(false);
                          setVaultNightWorked(false);
                          const auto = computeActualWorkedMinutes(order, nowD, false);
                          setVaultActualHours(String(parseFloat((auto.workedMins / 60).toFixed(2))));
                          setVaultCompletedQty(order.qtyAllocated || 1);
                        }}
                        className="btn-gold-primary"
                        style={{ flex: 1, fontSize: '11px', padding: '6px 8px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                        title="Complete this order directly from the card & record returned gold"
                      >
                        <CheckCircle2 size={13} />
                        <span>Vault Check-In (Complete)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTogglePause(order)}
                        className="btn-ghost-secondary"
                        style={{ fontSize: '11px', padding: '6px 8px' }}
                        title={order.pausedForUrgent ? 'Resume this order (continues with the remaining time)' : (order.liveStatus === 'PAUSED' || (order.status && order.status.includes('Paused'))) ? 'Resume Bench Work' : 'Pause Bench (Meeting/Break)'}
                      >
                        {(order.liveStatus === 'PAUSED' || (order.status && order.status.includes('Paused'))) ? <Play size={13} color="#4ade80" /> : <Pause size={13} color="#fbbf24" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenQuickTime(order)}
                        className="btn-ghost-secondary"
                        style={{ fontSize: '11px', padding: '6px 8px' }}
                        title="Quick Adjust Working Hours & ETA (+30m, +1h, etc.)"
                      >
                        <Clock size={13} color="#38bdf8" />
                      </button>

                      {onOpenCarryModal && (
                        <button
                          type="button"
                          onClick={() => onOpenCarryModal(order)}
                          className="btn-ghost-secondary"
                          style={{ fontSize: '11px', padding: '6px 8px' }}
                          title="Carry over remaining quantity to tomorrow"
                        >
                          <ArrowRight size={13} color="#38bdf8" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setPrintingSlipOrder(order)}
                        className="btn-ghost-secondary"
                        style={{ fontSize: '11px', padding: '6px 8px' }}
                        title="Print Craftsman Bench QR Job Card"
                      >
                        <QrCode size={13} color="#fef08a" />
                      </button>
                    </>
                  ) : (
                    <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                        Actual: <strong style={{ color: '#4ade80' }}>{order.actualHours} hrs</strong> (Var: {order.varianceHours > 0 ? `+${order.varianceHours}` : order.varianceHours}h)
                      </span>
                      {onOpenEditModal && (
                        <button
                          type="button"
                          onClick={() => onOpenEditModal(order)}
                          className="btn-ghost-secondary"
                          style={{ fontSize: '10px', padding: '3px 8px' }}
                        >
                          Edit Record
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Floor QR Kiosk Modal */}
      {showQRKiosk && (
        <ShopFloorQRScannerModal
          isOpen={showQRKiosk}
          onClose={() => setShowQRKiosk(false)}
          allocations={allocations}
          onUpdateAllocation={onUpdateAllocation}
        />
      )}

      {/* Printable Bench QR Slip Modal */}
      {printingSlipOrder && (
        <PrintableJobSlipModal
          isOpen={!!printingSlipOrder}
          onClose={() => setPrintingSlipOrder(null)}
          order={printingSlipOrder}
          designs={designs}
        />
      )}

      {/* Batch 4-per-A4 Print Modal */}
      {showBatchPrintModal && (
        <BatchPrintSlipsModal
          isOpen={showBatchPrintModal}
          onClose={() => setShowBatchPrintModal(false)}
          allocations={dayAllocations && dayAllocations.length > 0 ? dayAllocations : allocations}
          selectedDate={selectedDate}
          designs={designs}
        />
      )}

      {/* Quick Vault Check-In Modal with Auto-Scroll & Viewport Center Pop-in */}
      {completingAlloc && (
        <div 
          className="modal-backdrop-luxury"
          onClick={() => setCompletingAlloc(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0, 0, 0, 0.85)',
            backdropFilter: 'blur(8px)',
            padding: '16px'
          }}
        >
          <div 
            ref={vaultModalRef}
            className="modal-window-luxury" 
            style={{ 
              maxWidth: '500px', 
              width: '100%', 
              maxHeight: '92vh', 
              overflowY: 'auto',
              position: 'relative',
              boxShadow: '0 25px 60px rgba(0, 0, 0, 0.9), 0 0 40px rgba(212, 175, 55, 0.25)',
              border: '1.5px solid rgba(212, 175, 55, 0.5)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid rgba(255, 255, 255, 0.1)', paddingBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CheckCircle2 size={20} color="#10b981" />
                <h3 style={{ margin: 0, color: '#fff', fontSize: '18px', fontFamily: 'var(--font-serif)', fontWeight: '700' }}>
                  Vault Check-In & Bench Completion
                </h3>
              </div>
              <button 
                type="button" 
                className="modal-luxury-close" 
                onClick={() => setCompletingAlloc(null)}
                title="Close modal (Esc)"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmVaultReturn} style={{ padding: '4px 0 0 0' }}>
              <div style={{ background: 'rgba(56, 189, 248, 0.08)', padding: '10px 14px', borderRadius: '8px', marginBottom: '16px', fontSize: '12px', color: '#bae6fd', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
                Completing <strong>{completingAlloc.workOrder}</strong> for <strong>{completingAlloc.craftsmanName}</strong> ({completingAlloc.isSuite ? `👑 ${completingAlloc.suiteName || 'Suite'}` : completingAlloc.designCode} • {completingAlloc.metalType}).
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#cbd5e1', marginBottom: '4px' }}>
                    Actual Hours Taken
                  </label>
                  <input 
                    ref={vaultActualHoursInputRef}
                    autoFocus
                    type="number"
                    step="any"
                    required
                    value={vaultActualHours}
                    onChange={(e) => { setVaultHoursEdited(true); setVaultActualHours(e.target.value); }}
                    style={{ width: '100%', fontSize: '15px', fontWeight: 'bold', color: '#4ade80' }}
                  />
                  <span style={{ fontSize: '10px', color: '#94a3b8' }}>
                    Assumed: {completingAlloc.assumedHours || (completingAlloc.budgetedSMT / 60).toFixed(1)} hrs
                  </span>
                  {vaultAutoCalc && (
                    <div style={{ fontSize: '10px', color: '#7dd3fc', marginTop: '4px', lineHeight: 1.4 }}>
                      ⏱ {vaultHoursEdited ? 'Manual value. ' : 'Auto: '}
                      {formatMinutesToTime(completingAlloc.benchStartMin ?? completingAlloc.startMinutes ?? 435)} → {formatMinutesToTime(vaultNow.getHours() * 60 + vaultNow.getMinutes())}
                      {' '}= {formatDurationMinutes(vaultAutoCalc.wallMins)}
                      {vaultAutoCalc.breakMins > 0 && <> − breaks {formatDurationMinutes(vaultAutoCalc.breakMins)}</>}
                      {vaultAutoCalc.offMins > 0 && <> − off/night {formatDurationMinutes(vaultAutoCalc.offMins)}</>}
                      {vaultAutoCalc.manualPaused > 0 && <> − paused {formatDurationMinutes(vaultAutoCalc.manualPaused)}</>}
                      {' '}= <strong>{formatDurationMinutes(vaultAutoCalc.workedMins)}</strong>
                      {vaultHoursEdited && (
                        <button type="button" onClick={() => setVaultHoursEdited(false)} style={{ marginLeft: '6px', background: 'none', border: 'none', color: '#fbbf24', cursor: 'pointer', fontSize: '10px', textDecoration: 'underline', padding: 0 }}>
                          reset to auto
                        </button>
                      )}
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '3px', color: '#c4b5fd', cursor: 'pointer' }}>
                        <input type="checkbox" checked={vaultNightWorked} onChange={(e) => { setVaultNightWorked(e.target.checked); }} style={{ width: 'auto' }} />
                        🌙 Night OT (after 8 PM) was worked
                      </label>
                    </div>
                  )}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#cbd5e1', marginBottom: '4px' }}>
                    Completed Qty (Pcs)
                  </label>
                  <input 
                    type="number"
                    min="1"
                    required
                    value={vaultCompletedQty}
                    onChange={(e) => setVaultCompletedQty(e.target.value)}
                    style={{ width: '100%', fontSize: '15px', fontWeight: 'bold', color: '#fef08a' }}
                  />
                  <span style={{ fontSize: '10px', color: '#94a3b8' }}>
                    Dispatched: {completingAlloc.qtyAllocated || 1} pcs
                  </span>
                </div>
              </div>

              {completingAlloc.goldIssuedGrams && (() => {
                const issued = parseFloat(completingAlloc.goldIssuedGrams) || 0;
                const finish = parseFloat(vaultFinishGrams) || 0;
                const ceilingPct = getMetalScrapCeiling(completingAlloc.metalType);
                // Allowed loss is calculated on the finished item weight
                const allowedWastage = parseFloat((finish * (ceilingPct / 100)).toFixed(3));
                const rawBalance = parseFloat((issued - finish - allowedWastage).toFixed(3));
                // Gold the craftsman still holds = Issued - (Item + Allowed wastage)
                const leftover = Math.max(0, rawBalance);
                const nextInfo = leftover > 0.005 ? getNextQueuedGoldOrder(completingAlloc) : null;
                const returnedNow = Math.max(0, parseFloat(vaultGoldReturned) || 0);
                const stillHeldAfterReturn = Math.max(0, parseFloat((leftover - returnedNow).toFixed(3)));
                const carry = (vaultCarryForward && nextInfo) ? parseFloat(Math.min(stillHeldAfterReturn, nextInfo.needGrams).toFixed(3)) : 0;
                const keptInHand = parseFloat(Math.max(0, stillHeldAfterReturn - carry).toFixed(3));
                // Gold this craftsman is still holding from EARLIER orders (never returned)
                const myHold = computeCraftsmanGoldHoldings(allocations, craftsmen, goldTransactions)
                  .find(h => String(h.craftsmanId || '').toUpperCase() === String(completingAlloc.craftsmanId || '').toUpperCase());
                const earlierHeld = parseFloat(((myHold?.unsettledOrders || [])
                  .filter(u => u.reason !== 'Active Bench Order' && u.metalType === (completingAlloc.metalType || 'Gold 22K') && u.id !== (completingAlloc.id || completingAlloc._id))
                  .reduce((sum, u) => sum + u.unsettledGrams, 0)).toFixed(3));

                return (
                  <div style={{ marginBottom: '16px', background: 'rgba(15, 23, 42, 0.85)', padding: '14px', borderRadius: '10px', border: '1.5px solid rgba(212, 175, 55, 0.4)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', borderBottom: '1px solid rgba(212, 175, 55, 0.25)', paddingBottom: '8px' }}>
                      <span style={{ fontSize: '13px', fontWeight: '800', color: '#fef08a' }}>
                        ⚖️ Gold Wastage Audit ({ceilingPct}% Factory Benchmark)
                      </span>
                      <span style={{ fontSize: '11px', background: 'rgba(212, 175, 55, 0.15)', color: '#fef08a', padding: '2px 8px', borderRadius: '6px', border: '1px solid rgba(212, 175, 55, 0.3)' }}>
                        Gold Issued: <strong style={{ color: '#fff' }}>{issued}g</strong>
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                      {/* Input: Finished Item Weight */}
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: '700', color: '#38bdf8', marginBottom: '4px' }}>
                          💍 Finished Item Weight (g) *
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          placeholder="e.g. 16.250"
                          value={vaultFinishGrams}
                          onChange={(e) => setVaultFinishGrams(e.target.value)}
                          style={{ width: '100%', fontSize: '14px', fontWeight: '800', color: '#38bdf8', background: 'rgba(10, 15, 29, 0.8)', border: '1px solid rgba(56, 189, 248, 0.4)', borderRadius: '6px', padding: '6px 8px' }}
                        />
                        <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '3px' }}>
                          Allowed {ceilingPct}% Loss: <strong style={{ color: '#fef08a' }}>{allowedWastage}g</strong>
                        </div>
                      </div>

                      {/* Real return: only what the craftsman actually hands back */}
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: '700', color: '#fbbf24', marginBottom: '4px' }}>
                          ⚖️ Actually Returned to Workshop (g)
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          placeholder="0 = not returned"
                          value={vaultGoldReturned}
                          onChange={(e) => setVaultGoldReturned(e.target.value)}
                          style={{ width: '100%', fontSize: '14px', fontWeight: '800', color: '#fbbf24', background: 'rgba(10, 15, 29, 0.8)', border: '1px solid rgba(251, 191, 36, 0.45)', borderRadius: '6px', padding: '6px 8px' }}
                        />
                        <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '3px' }}>
                          Type only what he really handed back. Empty = 0.
                        </div>
                      </div>
                    </div>

                    {finish > 0 && (
                      <div style={{ padding: '8px 12px', borderRadius: '6px', background: rawBalance >= 0 ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.18)', border: rawBalance >= 0 ? '1px solid rgba(16, 185, 129, 0.4)' : '1.5px solid #ef4444', fontSize: '11.5px', color: '#cbd5e1' }}>
                        🧮 <strong>{issued}g</strong> − (<strong>{finish}g</strong> + <strong>{allowedWastage}g</strong>) = <strong style={{ color: rawBalance >= 0 ? '#fbbf24' : '#f87171' }}>{rawBalance}g</strong>
                        {rawBalance < 0 && <div style={{ color: '#fca5a5', marginTop: '4px' }}>⚠️ Item weight + allowed loss is more than the gold issued. Please re-check the weight.</div>}
                        {rawBalance >= 0 && leftover > 0.005 && (
                          <div style={{ marginTop: '6px', color: '#fde68a', lineHeight: 1.5 }}>
                            🧾 Leftover with craftsman: <strong>{leftover}g</strong>
                            {returnedNow > 0 && <> − returned <strong>{returnedNow}g</strong></>}
                            {carry > 0 && <> − to next order <strong>{carry}g</strong></>}
                            {' '}= <strong style={{ color: keptInHand > 0.005 ? '#fbbf24' : '#6ee7b7' }}>{keptInHand}g stays in his hand</strong>
                          </div>
                        )}
                        {earlierHeld > 0.005 && (
                          <div style={{ marginTop: '4px', color: '#fca5a5' }}>
                            ⚠️ He is also still holding <strong>{earlierHeld}g</strong> from earlier orders that was never returned.
                          </div>
                        )}
                        {returnedNow > leftover + 0.0005 && <div style={{ marginTop: '4px', color: '#fca5a5' }}>⚠️ Returned is more than this order's leftover ({leftover}g). Please re-check.</div>}
                      </div>
                    )}

                    {finish > 0 && leftover > 0.005 && (nextInfo ? (
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer', marginTop: '10px', fontSize: '11.5px', color: '#cbd5e1' }}>
                        <input type="checkbox" checked={vaultCarryForward} onChange={(e) => setVaultCarryForward(e.target.checked)} style={{ marginTop: '2px' }} />
                        <span>
                          He keeps the unreturned gold and uses it in the next order <strong>{nextInfo.order.workOrder}</strong> (needs {parseFloat(nextInfo.order.goldIssuedGrams) || 0}g).
                          {vaultCarryForward && <> Workshop issues only <strong style={{ color: '#4ade80' }}>{parseFloat((nextInfo.needGrams - carry).toFixed(3))}g</strong> for it.</>}
                        </span>
                      </label>
                    ) : (
                      <div style={{ color: '#94a3b8', marginTop: '8px', fontSize: '11px' }}>No next order in this craftsman's queue. Unreturned gold stays in his hand until it is returned.</div>
                    ))}
                  </div>
                );
              })()}

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 12px', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '8px', marginBottom: '14px', fontSize: '11px', color: '#6ee7b7' }}>
                <CheckCircle2 size={15} color="#34d399" style={{ flexShrink: 0 }} />
                <span>Auto-Bridge: Daily piece-rate wages, efficiency % & quality bonus will be automatically logged to the Piecework Calculator table.</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
                <button type="button" className="btn-ghost-secondary" onClick={() => setCompletingAlloc(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-gold-primary">
                  Confirm & Vault Store
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Time Adjust Modal (Working Hours & ETA) */}
      {quickTimeOrder && quickTimePreview && (
        <div 
          className="modal-backdrop-luxury"
          onClick={() => setQuickTimeOrder(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0, 0, 0, 0.85)',
            backdropFilter: 'blur(8px)',
            padding: '16px'
          }}
        >
          <div 
            ref={quickModalRef}
            className="modal-window-luxury" 
            style={{ maxWidth: '520px', width: '92%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid rgba(255, 255, 255, 0.1)', paddingBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Clock size={20} color="#38bdf8" />
                <h3 style={{ margin: 0, color: '#fff', fontSize: '18px', fontFamily: 'var(--font-serif)', fontWeight: '700' }}>
                  Quick Adjust Working Hours & ETA
                </h3>
              </div>
              <button 
                type="button" 
                className="modal-luxury-close" 
                onClick={() => setQuickTimeOrder(null)}
                title="Close modal (Esc)"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveQuickTime} style={{ padding: '4px 0 0 0' }}>
              {/* Bench Summary Banner */}
              <div style={{ background: 'rgba(56, 189, 248, 0.08)', padding: '10px 14px', borderRadius: '8px', marginBottom: '16px', fontSize: '12px', color: '#bae6fd', border: '1px solid rgba(56, 189, 248, 0.25)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <span style={{ color: '#94a3b8' }}>Craftsman:</span> <strong>{quickTimeOrder.craftsmanName}</strong> ({quickTimeOrder.craftsmanId})
                  <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '2px' }}>
                    {quickTimeOrder.workOrder} • {quickTimeOrder.isSuite ? `👑 ${quickTimeOrder.suiteName || 'Suite'}` : quickTimeOrder.designCode} ({quickTimeOrder.metalType})
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '10px', background: 'rgba(212, 175, 55, 0.2)', color: '#fef08a', border: '1px solid rgba(212, 175, 55, 0.4)', fontWeight: 'bold' }}>
                    {quickTimeOrder.skillTier || 'Grade B'} ({(quickTimePreview.speedMultiplier * 100).toFixed(0)}% Speed)
                  </span>
                </div>
              </div>

              {/* 1-Click Quick Adjust Presets */}
              <div style={{ marginBottom: '16px' }}>
                <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#94a3b8', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span>⚡ 1-Click Adjust Presets:</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => handlePresetAdjust(-1.0)}
                    style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', padding: '8px 4px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.15s ease' }}
                    title="Deduct 1 hour from target"
                  >
                    -1 Hour
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePresetAdjust(-0.5)}
                    style={{ background: 'rgba(249, 115, 22, 0.15)', border: '1px solid rgba(249, 115, 22, 0.4)', color: '#fdba74', padding: '8px 4px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.15s ease' }}
                    title="Deduct 30 mins from target"
                  >
                    -30m
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePresetAdjust(0.5)}
                    style={{ background: 'rgba(56, 189, 248, 0.15)', border: '1px solid rgba(56, 189, 248, 0.4)', color: '#7dd3fc', padding: '8px 4px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.15s ease' }}
                    title="Add 30 mins to target"
                  >
                    +30m
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePresetAdjust(1.0)}
                    style={{ background: 'rgba(212, 175, 55, 0.2)', border: '1px solid rgba(212, 175, 55, 0.5)', color: '#fef08a', padding: '8px 4px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.15s ease' }}
                    title="Add 1 hour to target"
                  >
                    +1 Hour
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePresetAdjust(2.0)}
                    style={{ background: 'rgba(212, 175, 55, 0.25)', border: '1px solid rgba(212, 175, 55, 0.6)', color: '#fef08a', padding: '8px 4px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.15s ease' }}
                    title="Add 2 hours to target"
                  >
                    +2 Hours
                  </button>
                </div>
              </div>

              {/* Numerical Inputs */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#cbd5e1', marginBottom: '4px' }}>
                    Target Working Hours (hrs)
                  </label>
                  <input 
                    ref={quickHoursInputRef}
                    type="number"
                    step="0.1"
                    min="0.5"
                    max="24"
                    required
                    value={quickAssumedHours}
                    onChange={(e) => setQuickAssumedHours(e.target.value)}
                    style={{ width: '100%', fontSize: '16px', fontWeight: 'bold', color: '#38bdf8' }}
                  />
                  <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '3px' }}>
                    Original: {(quickTimeOrder.assumedHours || (quickTimeOrder.budgetedSMT / 60)).toFixed(1)} hrs
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#cbd5e1', marginBottom: '4px' }}>
                    Dispatch Start Time
                  </label>
                  <input 
                    type="time"
                    required
                    value={quickDispatchTime}
                    onChange={(e) => setQuickDispatchTime(e.target.value)}
                    style={{ width: '100%', fontSize: '16px', fontWeight: 'bold', color: '#cbd5e1' }}
                  />
                  <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '3px' }}>
                    Shift start time (e.g. 07:15)
                  </div>
                </div>
              </div>

              {/* Dynamic Live Simulation Preview Box */}
              <div style={{ background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.85) 0%, rgba(30, 41, 59, 0.7) 100%)', border: '1px solid rgba(212, 175, 55, 0.35)', borderRadius: '10px', padding: '14px', marginBottom: '16px', boxShadow: '0 4px 16px rgba(0,0,0,0.3)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', color: '#94a3b8' }}>Dynamic Simulated ETA:</span>
                  <span style={{ fontSize: '18px', fontWeight: '900', color: '#fef08a', textShadow: '0 0 10px rgba(254, 240, 138, 0.3)' }}>
                    🎯 {quickTimePreview.targetETATime}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '11px', paddingTop: '6px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                  <div>
                    <span style={{ color: '#94a3b8' }}>Planned SMT:</span>{' '}
                    <strong style={{ color: '#38bdf8' }}>{quickTimePreview.newBudgetedSMT} mins</strong> ({(quickTimePreview.newBudgetedSMT / 60).toFixed(1)}h)
                  </div>
                  <div>
                    <span style={{ color: '#94a3b8' }}>Break Offset:</span>{' '}
                    <strong style={{ color: '#f59e0b' }}>+{quickTimePreview.totalBreakMins}m</strong>
                  </div>
                </div>

                <div style={{ fontSize: '10px', color: '#64748b', marginTop: '6px' }}>
                  Breaks included: {quickTimePreview.breaksSummary}
                </div>

                <div style={{ marginTop: '8px', paddingTop: '6px', borderTop: '1px solid rgba(255, 255, 255, 0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px' }}>
                  <span style={{ color: '#94a3b8' }}>Shift Adjustment:</span>
                  {quickTimePreview.diffHours > 0 ? (
                    <span style={{ color: '#38bdf8', fontWeight: 'bold' }}>
                      +{quickTimePreview.diffHours} hrs Extended (Craftsman given more time)
                    </span>
                  ) : quickTimePreview.diffHours < 0 ? (
                    <span style={{ color: '#fb923c', fontWeight: 'bold' }}>
                      {quickTimePreview.diffHours} hrs Reduced (Target tightened)
                    </span>
                  ) : (
                    <span style={{ color: '#94a3b8' }}>No duration change</span>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button type="button" className="btn-ghost-secondary" onClick={() => setQuickTimeOrder(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-gold-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Clock size={14} />
                  <span>Confirm New ETA & Hours</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
