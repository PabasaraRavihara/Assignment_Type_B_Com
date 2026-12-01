import React, { useEffect, useMemo, useState } from 'react';
import { Search, CheckCircle2, X, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import {
  FACTORY_BREAKS,
  addDaysToDateStr,
  getMetalScrapCeiling,
  calculateGoldWastageReconciliation
} from '../utils/floorTiming';
import {
  buildBenchSnapshot,
  benchMatchesFilter,
  getNextGoldOrder,
  shortMetal,
  fmtMins,
  fmtClock,
  localDateStr,
  SHIFT_START_MIN,
  SHIFT_END_MIN
} from '../utils/benchTimeline';

const SPAN = SHIFT_END_MIN - SHIFT_START_MIN;
const MAX_DAYS = 31;

const COLORS = {
  running: { bg: '#16a34a', border: '#4ade80', text: '#fff' },
  urgent: { bg: '#dc2626', border: '#fca5a5', text: '#fff' },
  'urgent-queued': { bg: '#7f1d1d', border: '#f87171', text: '#fee2e2' },
  paused: { bg: '#d97706', border: '#fcd34d', text: '#1c1917' },
  queued: { bg: '#475569', border: '#94a3b8', text: '#f1f5f9' },
  done: { bg: '#1e293b', border: '#334155', text: '#64748b' }
};

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'overdue', label: '⏰ Overdue' },
  { id: 'paused', label: '⏸ Paused' },
  { id: 'urgent', label: '🚨 Urgent' },
  { id: 'late', label: 'Late (overdue / client)' },
  { id: 'client', label: '◆ Late for client' },
  { id: 'busy', label: 'Busy' },
  { id: 'idle', label: 'Idle' },
  { id: 'metal', label: 'Holding metal' }
];

const dayLabel = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' });
};

const etaLabel = (info, todayStr) => {
  if (!info.finishDate) return '—';
  const clock = fmtClock(info.finishMin);
  if (info.finishDate === todayStr) return clock;
  return `${dayLabel(info.finishDate)} ${clock}`;
};

const g = (n) => `${(Math.round((parseFloat(n) || 0) * 1000) / 1000).toString()}g`;

export default function BenchTimelineView({ allocations = [], craftsmen = [], onUpdateAllocation, focus = null }) {
  const todayStr = localDateStr();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [from, setFrom] = useState(() => addDaysToDateStr(localDateStr(), -2));
  const [to, setTo] = useState(() => addDaysToDateStr(localDateStr(), 5));
  const [hideEmpty, setHideEmpty] = useState(false);
  const [completing, setCompleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const snap = useMemo(() => buildBenchSnapshot(allocations, craftsmen), [allocations, craftsmen]);

  // Dashboard card click: apply filter / craftsman
  useEffect(() => {
    if (!focus) return;
    if (focus.filter) setFilter(focus.filter);
    if (focus.craftsmanId) setSelectedId(String(focus.craftsmanId).toUpperCase());
    else setSelectedId(null);
    setSelectedOrderId(null);
    setCompleting(null);
  }, [focus]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snap.benches
      .filter(b => benchMatchesFilter(b, filter))
      .filter(b => !q || b.name.toLowerCase().includes(q) || String(b.id).toLowerCase().includes(q))
      .sort((a, b) =>
        (b.overdueCount + b.pausedCount + b.urgentRunning) - (a.overdueCount + a.pausedCount + a.urgentRunning)
        || String(a.id).localeCompare(String(b.id)));
  }, [snap, filter, search]);

  const selected = useMemo(() => {
    const byId = snap.benches.find(b => b.key === selectedId);
    if (byId) return byId;
    return visible[0] || null;
  }, [snap, selectedId, visible]);

  const selectedInfo = useMemo(
    () => (selected && selectedOrderId ? selected.orders.find(i => String(i.id) === String(selectedOrderId)) : null),
    [selected, selectedOrderId]
  );

  const days = useMemo(() => {
    const list = [];
    let d = from <= to ? from : to;
    const end = from <= to ? to : from;
    while (d <= end && list.length < MAX_DAYS) {
      list.push(d);
      d = addDaysToDateStr(d, 1);
    }
    return list;
  }, [from, to]);

  const shiftRange = (n) => {
    setFrom(addDaysToDateStr(from, n));
    setTo(addDaysToDateStr(to, n));
  };
  const preset = (a, b) => {
    setFrom(addDaysToDateStr(todayStr, a));
    setTo(addDaysToDateStr(todayStr, b));
  };

  const sliceMap = useMemo(() => {
    // dateStr -> [{info, slice}]
    const map = {};
    if (!selected) return map;
    selected.orders.forEach(info => {
      (info.slices || []).forEach(sl => {
        if (!sl.dateStr) return;
        (map[sl.dateStr] = map[sl.dateStr] || []).push({ info, sl });
      });
    });
    return map;
  }, [selected]);

  const dueMap = useMemo(() => {
    const map = {};
    if (!selected) return map;
    selected.orders.forEach(info => {
      if (!info.done && info.order.dueDate) (map[info.order.dueDate] = map[info.order.dueDate] || []).push(info);
    });
    return map;
  }, [selected]);

  const shownDays = hideEmpty
    ? days.filter(d => d === todayStr || sliceMap[d]?.length || dueMap[d]?.length)
    : days;

  const pct = (min) => `${Math.max(0, Math.min(100, ((min - SHIFT_START_MIN) / SPAN) * 100))}%`;

  // ---- actions ----
  const resumeOrder = async (info) => {
    if (!onUpdateAllocation) return;
    const o = info.order;
    const nowD = new Date();
    setBusy(true);
    try {
      await onUpdateAllocation(o.id || o._id, {
        ...o,
        status: 'In Progress',
        pausedForUrgent: false,
        pausedAt: null,
        resumeAtDate: localDateStr(nowD),
        resumeAtMin: nowD.getHours() * 60 + nowD.getMinutes()
      });
    } finally { setBusy(false); }
  };

  const openComplete = (info) => {
    const o = info.order;
    const hrs = o.assumedHours ? parseFloat(o.assumedHours) : (o.budgetedSMT ? o.budgetedSMT / 60 : 0);
    setCompleting({ info, actualHours: hrs ? String(parseFloat(hrs.toFixed(2))) : '', finishGrams: '', carry: true });
  };

  const completePreview = useMemo(() => {
    if (!completing) return null;
    const o = completing.info.order;
    const issued = parseFloat(o.goldIssuedGrams) || 0;
    const fin = parseFloat(completing.finishGrams);
    if (!issued || !fin) return { issued, hasGold: !!issued };
    const pct = getMetalScrapCeiling(o.metalType);
    const leftover = Math.max(0, parseFloat((issued - fin - fin * (pct / 100)).toFixed(3)));
    const next = completing.carry ? getNextGoldOrder(o, allocations) : null;
    const carry = next ? parseFloat(Math.min(leftover, next.needGrams).toFixed(3)) : 0;
    return { issued, hasGold: true, fin, pct, leftover, next, carry, scrap: parseFloat((leftover - carry).toFixed(3)) };
  }, [completing, allocations]);

  const submitComplete = async () => {
    if (!completing || !onUpdateAllocation) return;
    const o = completing.info.order;
    const hrs = parseFloat(completing.actualHours);
    if (!hrs || hrs <= 0) { window.alert('Enter the actual hours worked.'); return; }
    const p = completePreview || {};
    const fin = parseFloat(completing.finishGrams) || null;
    let recon = null;
    let returned = null;
    let lossPct = null;
    if (p.hasGold && fin) {
      recon = calculateGoldWastageReconciliation(o.goldIssuedGrams, fin, p.scrap || 0, o.metalType || 'Gold 22K');
      returned = recon.totalAccountedGrams;
      lossPct = recon.actualLossPct;
    }
    const assumed = o.assumedHours || (o.budgetedSMT / 60);
    const varianceHours = hrs ? parseFloat((hrs - assumed).toFixed(2)) : 0;
    const variancePct = assumed > 0 ? parseFloat(((varianceHours / assumed) * 100).toFixed(1)) : 0;
    const now = new Date();
    const timeStr = `${String(now.getHours() % 12 || 12).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${now.getHours() >= 12 ? 'PM' : 'AM'}`;

    setBusy(true);
    try {
      if (p.next && p.carry > 0.005) {
        const n = p.next.order;
        const newOffset = parseFloat(((parseFloat(n.goldOffsetGrams) || 0) + p.carry).toFixed(3));
        await onUpdateAllocation(n.id || n._id, {
          ...n,
          goldOffsetGrams: newOffset,
          netGoldIssuedGrams: parseFloat(((parseFloat(n.goldIssuedGrams) || 0) - newOffset).toFixed(3))
        });
      }
      await onUpdateAllocation(o.id || o._id, {
        ...o,
        actualHours: hrs,
        finishedItemGrams: fin,
        scrapReturnedGrams: p.hasGold && fin ? p.scrap : (o.scrapReturnedGrams ?? 0),
        goldReturnedGrams: returned,
        allowedWastageGrams: recon ? recon.allowedWastageGrams : null,
        expectedScrapGrams: recon ? recon.expectedScrapGrams : null,
        actualLossGrams: recon ? recon.actualLossGrams : null,
        goldLossPct: lossPct,
        varianceHours,
        variancePct,
        status: 'Completed',
        completedAtTime: timeStr
      });
      setCompleting(null);
    } finally { setBusy(false); }
  };

  // ---- small UI pieces ----
  const chip = (active) => ({
    padding: '5px 10px', borderRadius: 14, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
    border: `1px solid ${active ? '#d4af37' : 'rgba(255,255,255,0.15)'}`,
    background: active ? 'rgba(212,175,55,0.2)' : 'rgba(255,255,255,0.04)',
    color: active ? '#fef08a' : '#cbd5e1'
  });
  const panel = { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(212,175,55,0.22)', borderRadius: 8, padding: 12 };
  const inp = { background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 4, color: '#f1f5f9', padding: '5px 8px', fontSize: 12 };
  const btn = { background: '#d4af37', color: '#1a1a1a', border: 0, borderRadius: 4, padding: '6px 12px', fontWeight: 700, cursor: 'pointer', fontSize: 12 };
  const btnGhost = { ...btn, background: 'rgba(255,255,255,0.08)', color: '#e2e8f0', border: '1px solid rgba(255,255,255,0.2)' };

  const MetalChips = ({ byMetal }) => {
    const entries = Object.entries(byMetal || {}).filter(([, v]) => v > 0.0005);
    if (!entries.length) return <span style={{ color: '#64748b', fontSize: 11 }}>no metal in hand</span>;
    return (
      <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
        {entries.map(([m, v]) => (
          <span key={m} style={{ background: 'rgba(212,175,55,0.15)', border: '1px solid rgba(212,175,55,0.4)', color: '#fde68a', borderRadius: 10, padding: '1px 7px', fontSize: 11 }}>
            {shortMetal(m)} {g(v)}
          </span>
        ))}
      </span>
    );
  };

  const benchBadge = (b) => {
    if (b.pausedCount) return <span style={{ color: '#fbbf24' }}>⏸ {b.pausedCount} paused</span>;
    if (b.overdueCount) return <span style={{ color: '#f87171' }}>⏰ {b.overdueCount} overdue</span>;
    if (b.lateClientCount) return <span style={{ color: '#f87171' }}>◆ {b.lateClientCount} late</span>;
    if (b.urgentRunning) return <span style={{ color: '#f87171' }}>🚨 urgent</span>;
    if (b.busy) return <span style={{ color: '#4ade80' }}>on time</span>;
    return <span style={{ color: '#64748b' }}>idle</span>;
  };

  const openOrders = selected ? selected.orders.filter(i => !i.done) : [];
  const current = selected?.current || null;
  const thenList = openOrders.filter(i => i !== current);

  return (
    <div style={{ padding: 16 }}>
      <h2 style={{ marginTop: 0, color: '#fef08a' }}>📅 Bench Timeline</h2>

      {/* top summary: totals + metal on benches */}
      <div style={{ ...panel, marginBottom: 12, display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ color: '#e2e8f0', fontSize: 13 }}>
          <strong>BENCH ({snap.totals.benches})</strong> · {snap.totals.busy} busy · {snap.totals.idle} idle
        </span>
        <span style={{ color: '#fbbf24', fontSize: 13 }}>⏸ {snap.totals.pausedOrders} paused</span>
        <span style={{ color: '#f87171', fontSize: 13 }}>⏰ {snap.totals.overdueOrders} overdue</span>
        <span style={{ color: '#f87171', fontSize: 13 }}>🚨 {snap.totals.urgentRunning} urgent running</span>
        <span style={{ fontSize: 13, color: '#cbd5e1' }}>
          Metal on benches: <MetalChips byMetal={snap.metalTotals} />
        </span>
      </div>

      {/* filters + date range */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {FILTERS.map(f => (
          <button key={f.id} style={chip(filter === f.id)} onClick={() => setFilter(f.id)}>{f.label}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <button style={btnGhost} onClick={() => shiftRange(-(days.length || 7))} title="Earlier"><ChevronLeft size={12} /> Earlier</button>
        <label style={{ fontSize: 12, color: '#94a3b8' }}>From <input type="date" style={inp} value={from} onChange={e => e.target.value && setFrom(e.target.value)} /></label>
        <label style={{ fontSize: 12, color: '#94a3b8' }}>To <input type="date" style={inp} value={to} onChange={e => e.target.value && setTo(e.target.value)} /></label>
        <button style={btnGhost} onClick={() => shiftRange(days.length || 7)} title="Later">Later <ChevronRight size={12} /></button>
        <button style={btnGhost} onClick={() => preset(-2, 5)}>Today ±</button>
        <button style={btnGhost} onClick={() => preset(-7, 0)}>Past 7d</button>
        <button style={btnGhost} onClick={() => preset(0, 7)}>Next 7d</button>
        <button style={btnGhost} onClick={() => preset(-14, 14)}>±14d</button>
        <label style={{ fontSize: 12, color: '#94a3b8', display: 'flex', gap: 4, alignItems: 'center' }}>
          <input type="checkbox" checked={hideEmpty} onChange={e => setHideEmpty(e.target.checked)} /> hide empty days
        </label>
        {days.length >= MAX_DAYS && <span style={{ fontSize: 11, color: '#fbbf24' }}>max {MAX_DAYS} days shown</span>}
      </div>

      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {/* LEFT: craftsman list */}
        <div style={{ ...panel, flex: '0 0 270px', maxWidth: '100%', padding: 8 }}>
          <div style={{ position: 'relative', marginBottom: 8 }}>
            <Search size={13} style={{ position: 'absolute', left: 8, top: 8, color: '#94a3b8' }} />
            <input
              style={{ ...inp, width: '100%', paddingLeft: 26, boxSizing: 'border-box' }}
              placeholder="Search craftsman"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <div style={{ maxHeight: 560, overflowY: 'auto' }}>
            {visible.length === 0 && <div style={{ color: '#64748b', fontSize: 12, padding: 8 }}>No craftsmen match this filter.</div>}
            {visible.map(b => (
              <div
                key={b.key}
                onClick={() => { setSelectedId(b.key); setSelectedOrderId(null); setCompleting(null); }}
                style={{
                  display: 'flex', justifyContent: 'space-between', gap: 6, padding: '7px 8px', cursor: 'pointer', borderRadius: 5,
                  fontSize: 12, color: '#e2e8f0',
                  background: selected?.key === b.key ? 'rgba(212,175,55,0.18)' : 'transparent',
                  borderLeft: `3px solid ${selected?.key === b.key ? '#d4af37' : 'transparent'}`
                }}
              >
                <span>{b.name} <span style={{ color: '#64748b' }}>({b.id})</span></span>
                <span style={{ whiteSpace: 'nowrap' }}>{benchBadge(b)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* RIGHT: selected craftsman */}
        <div style={{ flex: '1 1 520px', minWidth: 0 }}>
          {!selected && <div style={panel}>Select a craftsman.</div>}
          {selected && (
            <>
              <div style={{ ...panel, marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ color: '#fef08a', fontSize: 15 }}>{selected.name} ({selected.id}) <span style={{ color: '#94a3b8', fontSize: 12 }}>{selected.tier}</span></strong>
                  <span style={{ fontSize: 12 }}>{benchBadge(selected)}</span>
                </div>
                <div style={{ marginTop: 6, fontSize: 12, color: '#cbd5e1' }}>Gold in hand: <MetalChips byMetal={selected.byMetal} /></div>

                {/* Now / Then lines */}
                <div style={{ marginTop: 8, fontSize: 13, lineHeight: 1.6, color: '#e2e8f0' }}>
                  <div>
                    <strong>Now:</strong>{' '}
                    {current
                      ? <>{current.order.workOrder}{current.order.isUrgent ? ' (urgent 🚨)' : ''}, until {etaLabel(current, todayStr)}
                        {current.overdue && <span style={{ color: '#f87171' }}> ⏰ overdue</span>}</>
                      : <span style={{ color: '#94a3b8' }}>nothing running</span>}
                  </div>
                  {thenList.slice(0, 6).map(i => (
                    <div key={i.id}>
                      <strong>Then:</strong>{' '}
                      {i.paused
                        ? <>⏸ {i.order.workOrder} ({fmtMins(i.remainingMins)} left)</>
                        : <>{i.order.workOrder}</>}
                      , ETA {etaLabel(i, todayStr)}
                      {i.lateForClient && <span style={{ marginLeft: 6, background: '#dc2626', color: '#fff', borderRadius: 8, padding: '0 6px', fontSize: 11 }}>LATE for client ({i.order.dueDate})</span>}
                      {i.overdue && <span style={{ marginLeft: 6, color: '#f87171' }}>⏰ overdue</span>}
                    </div>
                  ))}
                  {thenList.length > 6 && <div style={{ color: '#94a3b8' }}>+ {thenList.length - 6} more orders</div>}
                </div>
              </div>

              {/* GANTT */}
              <div style={{ ...panel, overflowX: 'auto' }}>
                <div style={{ minWidth: 640 }}>
                  <div style={{ display: 'flex', marginBottom: 4 }}>
                    <div style={{ flex: '0 0 92px' }} />
                    <div style={{ position: 'relative', flex: 1, height: 16 }}>
                      {Array.from({ length: 14 }, (_, i) => 7 + i).map(h => (
                        <span key={h} style={{ position: 'absolute', left: pct(h * 60), fontSize: 10, color: '#64748b', transform: 'translateX(-50%)' }}>
                          {String(h).padStart(2, '0')}
                        </span>
                      ))}
                    </div>
                  </div>

                  {shownDays.length === 0 && <div style={{ color: '#64748b', fontSize: 12 }}>No days with orders in this range.</div>}
                  {shownDays.map(d => {
                    const isToday = d === todayStr;
                    const isPast = d < todayStr;
                    return (
                      <div key={d} style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
                        <div style={{ flex: '0 0 92px', fontSize: 11, color: isToday ? '#fef08a' : (isPast ? '#64748b' : '#cbd5e1'), fontWeight: isToday ? 700 : 400 }}>
                          {dayLabel(d)}{isToday ? ' • today' : ''}
                        </div>
                        <div style={{ position: 'relative', flex: 1, height: 34, background: 'rgba(0,0,0,0.25)', borderRadius: 4, overflow: 'hidden' }}>
                          {FACTORY_BREAKS.map(b => (
                            <div key={b.name} title={b.name} style={{
                              position: 'absolute', top: 0, bottom: 0, left: pct(b.start), width: `${((b.end - b.start) / SPAN) * 100}%`,
                              background: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.05), rgba(255,255,255,0.05) 3px, transparent 3px, transparent 6px)'
                            }} />
                          ))}
                          {(sliceMap[d] || []).map(({ info, sl }, idx) => {
                            const c = COLORS[info.kind] || COLORS.queued;
                            const left = Math.max(sl.startMin, SHIFT_START_MIN);
                            const right = Math.min(sl.endMin, SHIFT_END_MIN);
                            if (right <= left) return null;
                            const wo = info.order.workOrder;
                            const icon = info.kind === 'urgent' || info.kind === 'urgent-queued' ? '🚨 ' : info.paused ? '⏸ ' : '';
                            return (
                              <div
                                key={`${info.id}-${idx}`}
                                onClick={() => { setSelectedOrderId(info.id); setCompleting(null); }}
                                title={`${wo} • ${fmtClock(left)} – ${fmtClock(right)}${info.overdue ? ' • OVERDUE' : ''}`}
                                style={{
                                  position: 'absolute', top: 3, bottom: 3, left: pct(left), width: `${((right - left) / SPAN) * 100}%`, minWidth: 6,
                                  background: c.bg, color: c.text, borderRadius: 4, cursor: 'pointer', overflow: 'hidden',
                                  border: `1px solid ${info.overdue ? '#ef4444' : c.border}`,
                                  boxShadow: info.overdue ? '0 0 0 2px rgba(239,68,68,0.55)' : (String(selectedOrderId) === String(info.id) ? '0 0 0 2px #fef08a' : 'none'),
                                  opacity: info.done ? 0.55 : 1,
                                  fontSize: 10, lineHeight: '24px', padding: '0 4px', whiteSpace: 'nowrap', boxSizing: 'border-box'
                                }}
                              >
                                {icon}{info.overdue ? '⏰ ' : ''}{wo}
                                {info.lateForClient && <span style={{ marginLeft: 3, background: '#fff', color: '#b91c1c', borderRadius: 6, padding: '0 3px' }}>LATE</span>}
                              </div>
                            );
                          })}
                          {(dueMap[d] || []).map((info, i) => (
                            <div key={`due-${info.id}`} title={`Client due: ${info.order.workOrder} (${info.order.dueDate})`}
                              style={{ position: 'absolute', right: 2 + i * 12, top: 0, fontSize: 13, color: info.lateForClient ? '#f87171' : '#fde68a', pointerEvents: 'none' }}>◆</div>
                          ))}
                          {isToday && (
                            <div style={{ position: 'absolute', top: 0, bottom: 0, left: pct(snap.now.min), width: 2, background: '#fef08a', pointerEvents: 'none' }} />
                          )}
                        </div>
                      </div>
                    );
                  })}

                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10, fontSize: 11, color: '#94a3b8' }}>
                    {[['running', 'Running now'], ['urgent', '🚨 Urgent'], ['paused', '⏸ Paused'], ['queued', 'Next orders'], ['done', 'Completed']].map(([k, label]) => (
                      <span key={k}><span style={{ display: 'inline-block', width: 10, height: 10, background: COLORS[k].bg, border: `1px solid ${COLORS[k].border}`, marginRight: 4, borderRadius: 2 }} />{label}</span>
                    ))}
                    <span><span style={{ color: '#ef4444' }}>▭</span> ⏰ overdue (red outline)</span>
                    <span>◆ client due date</span>
                    <span><span style={{ color: '#fef08a' }}>|</span> now</span>
                  </div>
                </div>
              </div>

              {/* ORDER DETAIL */}
              {selectedInfo && (() => {
                const o = selectedInfo.order;
                const net = o.netGoldIssuedGrams ?? ((parseFloat(o.goldIssuedGrams) || 0) - (parseFloat(o.goldOffsetGrams) || 0));
                return (
                  <div style={{ ...panel, marginTop: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ color: '#fef08a' }}>{o.workOrder} · {o.designName || o.designCode}</strong>
                      <X size={16} style={{ cursor: 'pointer', color: '#94a3b8' }} onClick={() => { setSelectedOrderId(null); setCompleting(null); }} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 6, marginTop: 8, fontSize: 12, color: '#e2e8f0' }}>
                      <div><span style={{ color: '#94a3b8' }}>Client: </span>{o.channelName || '—'}</div>
                      <div><span style={{ color: '#94a3b8' }}>Status: </span>{o.status || '—'}{o.isUrgent ? ' · 🚨 urgent' : ''}</div>
                      <div><span style={{ color: '#94a3b8' }}>Due date: </span>{o.dueDate ? `${o.dueDate} — ${selectedInfo.sla.label || ''}` : 'none'}</div>
                      <div><span style={{ color: '#94a3b8' }}>Planned finish: </span>{etaLabel(selectedInfo, todayStr)}{selectedInfo.overdue ? ' ⏰ overdue' : ''}</div>
                      <div><span style={{ color: '#94a3b8' }}>Time: </span>{fmtMins(selectedInfo.totalMins)} total{selectedInfo.workedMins ? `, ${fmtMins(selectedInfo.workedMins)} already worked` : ''}</div>
                      <div><span style={{ color: '#94a3b8' }}>Metal: </span>{o.metalType || 'Gold 22K'}</div>
                      <div><span style={{ color: '#94a3b8' }}>Gold issued: </span>{g(o.goldIssuedGrams)} · carried in {g(o.goldOffsetGrams)} · from workshop {g(net)}</div>
                      {selectedInfo.done && <div><span style={{ color: '#94a3b8' }}>Finished item: </span>{g(o.finishedItemGrams)} · scrap returned {g(o.scrapReturnedGrams)}</div>}
                    </div>
                    {selectedInfo.paused && (
                      <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: 'rgba(217,119,6,0.18)', border: '1px solid #d97706', color: '#fde68a', fontSize: 12 }}>
                        ⏸ {o.pausedForUrgent
                          ? <>Paused for urgent order <strong>{o.pausedForWorkOrder || '—'}</strong>, {fmtMins(selectedInfo.workedMins)} already worked</>
                          : <>Paused on the bench (manual pause)</>}
                        {o.pausedAt && <> · paused at {new Date(o.pausedAt).toLocaleString('en-GB')}</>}
                      </div>
                    )}

                    {!selectedInfo.done && !completing && (
                      <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {selectedInfo.paused && o.pausedForUrgent && (
                          <button style={btnGhost} disabled={busy} onClick={() => resumeOrder(selectedInfo)}><Play size={12} /> Resume order</button>
                        )}
                        {!selectedInfo.paused && (
                          <button style={btn} onClick={() => openComplete(selectedInfo)}>✅ Complete this order</button>
                        )}
                      </div>
                    )}

                    {completing && completing.info.id === selectedInfo.id && (
                      <div style={{ marginTop: 10, padding: 10, borderRadius: 6, border: '1px solid rgba(74,222,128,0.5)', background: 'rgba(22,163,74,0.1)' }}>
                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                          <label style={{ fontSize: 12, color: '#cbd5e1' }}>Actual hours worked<br />
                            <input style={{ ...inp, width: 110 }} type="number" step="0.05" value={completing.actualHours}
                              onChange={e => setCompleting({ ...completing, actualHours: e.target.value })} />
                          </label>
                          {completePreview?.hasGold && (
                            <label style={{ fontSize: 12, color: '#cbd5e1' }}>Finished item weight (g)<br />
                              <input style={{ ...inp, width: 130 }} type="number" step="0.001" value={completing.finishGrams}
                                onChange={e => setCompleting({ ...completing, finishGrams: e.target.value })} />
                            </label>
                          )}
                        </div>
                        {completePreview?.hasGold && completePreview.fin > 0 && (
                          <div style={{ marginTop: 8, fontSize: 12, color: '#e2e8f0', lineHeight: 1.6 }}>
                            Issued {g(completePreview.issued)} − item {g(completePreview.fin)} − allowed wastage ({completePreview.pct}%) = leftover <strong>{g(completePreview.leftover)}</strong>
                            {completePreview.next && (
                              <label style={{ display: 'block' }}>
                                <input type="checkbox" checked={completing.carry} onChange={e => setCompleting({ ...completing, carry: e.target.checked })} />{' '}
                                Carry {g(completePreview.carry)} to next order {completePreview.next.order.workOrder} (needs {g(completePreview.next.needGrams)})
                              </label>
                            )}
                            <div>Scrap returned to vault: <strong>{g(completePreview.scrap)}</strong></div>
                          </div>
                        )}
                        {completePreview?.hasGold && !completing.finishGrams && (
                          <div style={{ marginTop: 6, fontSize: 11, color: '#fbbf24' }}>Gold was issued on this order — enter the finished item weight so the Gold Ledger balances.</div>
                        )}
                        <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
                          <button style={btn} disabled={busy} onClick={submitComplete}><CheckCircle2 size={12} /> Confirm complete</button>
                          <button style={btnGhost} disabled={busy} onClick={() => setCompleting(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
