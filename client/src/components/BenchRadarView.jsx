import React, { useMemo, useState } from 'react';
import { AlertTriangle, Clock, ArrowRightLeft } from 'lucide-react';
import { buildRadar, buildReassignPayload } from '../utils/benchReallocation';
import { buildRanksAfterMove } from '../utils/benchSmartInsert';
import { MIN_FREE_OPTIONS, DEFAULT_MIN_FREE_MINUTES } from '../utils/benchFreeWindows';
import { fmtMins, fmtClock } from '../utils/benchTimeline';

const fmtMoment = (m, todayStr) => {
  if (!m) return '';
  const d = m.date === todayStr ? 'Today' : m.date;
  const min = m.min >= 20 * 60 + 30 ? 7 * 60 : m.min;
  return `${d} ${fmtClock(min)}`;
};

export default function BenchRadarView({ allocations = [], craftsmen = [], onUpdateAllocation, onReorderQueue }) {
  const [busyId, setBusyId] = useState(null);
  const [minFree, setMinFree] = useState(DEFAULT_MIN_FREE_MINUTES);
  const radar = useMemo(
    () => buildRadar(allocations, craftsmen, undefined, minFree),
    [allocations, craftsmen, minFree]
  );
  const todayStr = new Date().toLocaleDateString('en-CA');

  const assign = async (order, gap) => {
    const when = fmtMoment({ date: gap.gapStartDate, min: gap.gapStartMin ?? 420 }, todayStr);
    if (!window.confirm(`Move ${order.workOrder || order.id} to ${gap.craftsmanName} (${when})?`)) return;
    setBusyId(order.id);
    try {
      const payload = buildReassignPayload(gap);
      // queueRank: null => a moved order never keeps the rank it had on its old bench
      await onUpdateAllocation(order.id, { ...payload, queueRank: null });
      // If the new bench already uses manual ranks, re-number it so the order lands inside the gap
      const ranks = buildRanksAfterMove(allocations, gap.craftsmanId, order, payload);
      if (ranks && onReorderQueue) await onReorderQueue(ranks);
    } finally {
      setBusyId(null);
    }
  };

  const card = {
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(212,175,55,0.25)',
    borderRadius: 8,
    padding: '12px 14px',
    marginBottom: 10
  };

  const btn = {
    background: '#d4af37',
    color: '#1a1a1a',
    border: 0,
    borderRadius: 4,
    padding: '5px 12px',
    fontWeight: 700,
    cursor: 'pointer'
  };

  return (
    <div style={{ padding: 16 }}>
      <h2 style={{ marginTop: 0, color: '#fef08a', display: 'flex', alignItems: 'center', gap: 8 }}>
        <Clock size={20} color="#d4af37" />
        Bench Idle-Gap Radar & Smart Backlog Re-Allocation
      </h2>

      {/* Client Delivery Alerts */}
      {radar.alerts.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <h3 style={{ color: '#fca5a5', display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={16} /> Client Delivery Alerts ({radar.alerts.length})
          </h3>
          {radar.alerts.map(({ o, sla }) => (
            <div key={o.id} style={{
              ...card,
              borderColor: sla.slaStatus === 'BREACHED' ? '#ef4444' : '#f59e0b',
              background: sla.slaStatus === 'BREACHED' ? 'rgba(239,68,68,0.1)' : 'rgba(245,158,11,0.1)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ color: '#fef08a' }}>{o.workOrder || o.id}</strong>
                  <span style={{ color: '#94a3b8', marginLeft: 8 }}>{o.channelName}</span>
                  <span style={{ color: '#cbd5e1', marginLeft: 8 }}>{o.craftsmanName}</span>
                </div>
                <span style={{
                  color: sla.slaStatus === 'BREACHED' ? '#f87171' : '#fbbf24',
                  fontWeight: 'bold',
                  fontSize: 12
                }}>
                  {sla.label}
                </span>
              </div>
              {o.dueDate && (
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                  Due: {o.dueDate} · Design: {o.designCode}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Idle Gap Radar */}
      {/* Free Soon: current order finishing within 4h */}
      {radar.freeSoon.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <h3 style={{ color: '#a78bfa', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Clock size={16} /> Free Soon ({radar.freeSoon.length})
          </h3>
          {radar.freeSoon.map(f => (
            <div key={f.craftsmanId} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ color: '#d4af37' }}>{f.craftsmanId}</strong>
                  <span style={{ color: '#f8fafc', marginLeft: 6 }}>{f.craftsmanName}</span>
                  <span style={{ color: '#94a3b8', marginLeft: 8, fontSize: 11 }}>{f.skillTier}</span>
                </div>
                <span style={{ color: '#a78bfa', fontWeight: 'bold' }}>
                  {f.currentWO} done in {fmtMins(f.minutesLeft)} · {fmtMoment(f.freeAt, todayStr)}
                </span>
              </div>
              {f.suggestions.slice(0, 3).map(({ order, hours, etaDate }) => (
                <div key={order.id} style={{ fontSize: 12, color: '#cbd5e1', marginTop: 6 }}>
                  <strong style={{ color: '#fef08a' }}>{order.workOrder || order.id}</strong>
                  <span style={{ marginLeft: 6 }}>{hours.toFixed(1)}h · due {order.dueDate || 'n/a'} · now ETA {etaDate}</span>
                  <span style={{ marginLeft: 6, color: '#a78bfa' }}>
                    (starts after {f.currentWO} finishes)
                  </span>
                  <button
                    style={{ ...btn, marginLeft: 8, padding: '3px 8px' }}
                    disabled={busyId === order.id}
                    onClick={() => assign(order, {
                      craftsmanId: f.craftsmanId, craftsmanName: f.craftsmanName,
                      gapStartDate: f.freeAt.date, gapStartMin: f.freeAt.min
                    })}
                  >
                    Queue after current
                  </button>
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      <h3 style={{ color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <Clock size={16} /> Free Windows ({radar.gaps.length})
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#94a3b8', fontWeight: 400 }}>
          Min free:&nbsp;
          <select
            value={minFree}
            onChange={e => setMinFree(Number(e.target.value))}
            style={{ background: '#0f172a', color: '#f8fafc', border: '1px solid #334155', borderRadius: 4, padding: '2px 6px' }}
          >
            {MIN_FREE_OPTIONS.map(o => <option key={o.minutes} value={o.minutes}>{o.label}</option>)}
          </select>
        </span>
      </h3>

      {radar.gaps.length === 0 && (
        <div style={{ ...card, color: '#94a3b8', textAlign: 'center', padding: 24 }}>
          No bench has a free window of {MIN_FREE_OPTIONS.find(o => o.minutes === minFree)?.label}+ right now. Try a lower "Min free".
        </div>
      )}

      {radar.gaps.map(g => (
        <div key={g.gapId} style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <div>
              <strong style={{ color: '#d4af37' }}>{g.craftsmanId}</strong>
              <span style={{ color: '#f8fafc', marginLeft: 6 }}>{g.craftsmanName}</span>
              <span style={{
                marginLeft: 8,
                fontSize: 11,
                background: 'rgba(56,189,248,0.15)',
                color: '#38bdf8',
                padding: '1px 6px',
                borderRadius: 4
              }}>
                {g.skillTier}
              </span>
            </div>
            <span style={{ color: '#4ade80', fontWeight: 'bold' }}>
              {g.freeMinutes === Infinity
                ? `Free from ${fmtMoment(g.from, todayStr)} · nothing queued`
                : `${fmtMins(g.freeMinutes)} free · ${fmtMoment(g.from, todayStr)} → ${fmtMoment(g.to, todayStr)}`}
            </span>
          </div>

          {g.nextOrderWO ? (
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 8 }}>
              Next order: {g.nextOrderWO} on {g.nextOrderDate}
            </div>
          ) : (
            <div style={{ fontSize: 11, color: '#64748b', marginBottom: 8 }}>No upcoming order scheduled.</div>
          )}

          {g.suggestions.length === 0 ? (
            <div style={{ color: '#64748b', fontSize: 12 }}>
              No waiting order fits this window.
            </div>
          ) : (
            g.suggestions.slice(0, 5).map(({ order, hours, etaDate, meta }) => (
              <div key={order.id} style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                marginTop: 8,
                padding: '6px 10px',
                background: 'rgba(212,175,55,0.08)',
                borderRadius: 6,
                flexWrap: 'wrap'
              }}>
                <div style={{ fontSize: 12, color: '#cbd5e1' }}>
                  <strong style={{ color: '#fef08a' }}>{order.workOrder || order.id}</strong>
                  <span style={{ color: '#94a3b8', marginLeft: 6 }}>{order.channelName}</span>
                  <span style={{ marginLeft: 6 }}>{hours.toFixed(1)}h</span>
                  <span style={{ marginLeft: 6 }}>· due {order.dueDate || 'n/a'}</span>
                  <span style={{ marginLeft: 6, color: '#64748b', fontSize: 11 }}>
                    (now on {order.craftsmanId}{meta.isQueued ? ', queued' : ''}, ETA {etaDate})
                  </span>
                </div>
                <button
                  style={btn}
                  disabled={busyId === order.id}
                  onClick={() => assign(order, g)}
                >
                  <ArrowRightLeft size={12} style={{ marginRight: 4 }} />
                  Assign here
                </button>
              </div>
            ))
          )}
        </div>
      ))}

      {/* Backlog Summary */}
      {radar.backlog.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h3 style={{ color: '#fbbf24', display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={16} /> Backlog Orders at Risk ({radar.backlog.length})
          </h3>
          {radar.backlog.map(({ order, hours, etaDate, sla }) => (
            <div key={order.id} style={{ ...card, borderColor: 'rgba(251,191,36,0.4)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ color: '#fef08a' }}>{order.workOrder || order.id}</strong>
                  <span style={{ color: '#94a3b8', marginLeft: 8 }}>{order.channelName}</span>
                  <span style={{ color: '#cbd5e1', marginLeft: 8 }}>{order.craftsmanName}</span>
                  <span style={{ color: '#94a3b8', marginLeft: 8, fontSize: 11 }}>{hours.toFixed(1)}h · ETA {etaDate}</span>
                </div>
                <span style={{ color: '#fbbf24', fontSize: 12, fontWeight: 'bold' }}>
                  Due: {order.dueDate || 'n/a'}
                </span>
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
