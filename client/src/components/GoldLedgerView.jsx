import React, { useMemo, useState } from 'react';
import { Coins, Search, AlertTriangle } from 'lucide-react';
import { computeCraftsmanGoldHoldings, buildCraftsmanGoldLedger } from '../utils/floorTiming';

const g = (n) => {
  const v = Math.round((parseFloat(n) || 0) * 1000) / 1000;
  return `${v}g`;
};

const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const prettyDate = (dateStr, todayStr) => {
  if (!dateStr) return 'No date';
  const d = new Date(`${dateStr}T00:00:00`);
  const label = isNaN(d.getTime())
    ? dateStr
    : d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  if (dateStr === todayStr) return `${label} • Today`;
  return label;
};

const daysBetween = (fromStr, toStr) => {
  const a = new Date(`${fromStr}T00:00:00`);
  const b = new Date(`${toStr}T00:00:00`);
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return 0;
  return Math.round((b - a) / 86400000);
};

// ---- Metal groups: every metal family is tracked separately (never added together) ----
const METAL_ORDER = ['Gold 24K', 'Gold 22K', 'Gold 18K', 'Gold 14K', 'Gold 10K', 'Gold 9K', 'Silver', 'Platinum', 'Palladium', 'Other'];
const METAL_COLOR = {
  'Gold 24K': '#facc15', 'Gold 22K': '#fbbf24', 'Gold 18K': '#fb923c', 'Gold 14K': '#f59e0b', 'Gold 10K': '#d97706', 'Gold 9K': '#d97706',
  Silver: '#cbd5e1', Platinum: '#67e8f9', Palladium: '#a5b4fc', Other: '#94a3b8'
};
const groupColor = (k) => METAL_COLOR[k] || '#fbbf24';
const groupRank = (k) => { const i = METAL_ORDER.indexOf(k); return i < 0 ? 50 : i; };
// "Gold 18K Yellow" and "Gold 18K White" -> "Gold 18K";  "Platinum 950" -> "Platinum"
const metalGroupOf = (metal = '') => {
  const m = String(metal).toLowerCase();
  if (m.includes('platinum')) return 'Platinum';
  if (m.includes('palladium')) return 'Palladium';
  if (m.includes('silver')) return 'Silver';
  const k = m.match(/(\d{1,2})\s*k/);
  if (k) return `Gold ${parseInt(k[1], 10)}K`;
  if (m.includes('gold')) return 'Gold';
  return 'Other';
};
const r3 = (n) => Math.round((parseFloat(n) || 0) * 1000) / 1000;

// one craftsman's holding split per metal group: { 'Gold 18K': {inHand, active, unsettled}, Platinum: {...} }
const splitHolding = (h) => {
  const out = {};
  (h.unsettledOrders || []).forEach(u => {
    const k = metalGroupOf(u.metalType);
    if (!out[k]) out[k] = { inHand: 0, active: 0, unsettled: 0 };
    out[k].inHand = r3(out[k].inHand + u.unsettledGrams);
    if (u.reason === 'Active Bench Order') out[k].active = r3(out[k].active + u.unsettledGrams);
    else out[k].unsettled = r3(out[k].unsettled + u.unsettledGrams);
  });
  return out;
};
const sortedKeys = (obj) => Object.keys(obj).sort((a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b));

const MetalChip = ({ k, grams, flagRed }) => (
  <span style={{
    display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px',
    background: `${groupColor(k)}22`, border: `1px solid ${flagRed ? '#f87171' : groupColor(k) + '88'}`, color: flagRed ? '#fca5a5' : groupColor(k), whiteSpace: 'nowrap'
  }}>
    <span style={{ width: 7, height: 7, borderRadius: '50%', background: groupColor(k) }} />
    {k.replace('Gold ', '')} {g(grams)}
  </span>
);

const card = {
  background: 'rgba(15, 23, 42, 0.85)',
  border: '1px solid rgba(212, 175, 55, 0.3)',
  borderRadius: '12px'
};

const th = { textAlign: 'right', padding: '6px 8px', fontSize: '10.5px', color: '#94a3b8', fontWeight: 700, whiteSpace: 'nowrap', borderBottom: '1px solid rgba(148, 163, 184, 0.25)' };
const td = { textAlign: 'right', padding: '6px 8px', fontSize: '12px', color: '#e2e8f0', whiteSpace: 'nowrap' };

const GoldLedgerView = ({ allocations = [], craftsmen = [] }) => {
  const todayStr = localDateStr();
  const [search, setSearch] = useState('');
  const [onlyHolding, setOnlyHolding] = useState(true);
  const [rangeDays, setRangeDays] = useState(30);
  const [selectedId, setSelectedId] = useState(null);
  const [metalFilter, setMetalFilter] = useState('all');

  const holdings = useMemo(
    () => computeCraftsmanGoldHoldings(allocations, craftsmen).map(h => ({ ...h, split: splitHolding(h) })),
    [allocations, craftsmen]
  );

  // totals per metal (gold 18K, platinum ... are never added together)
  const totals = useMemo(() => {
    const perMetal = {};
    let holders = 0;
    holdings.forEach(h => {
      let any = false;
      Object.entries(h.split).forEach(([k, v]) => {
        if (!perMetal[k]) perMetal[k] = { inHand: 0, unsettled: 0, holders: 0 };
        perMetal[k].inHand = r3(perMetal[k].inHand + v.inHand);
        perMetal[k].unsettled = r3(perMetal[k].unsettled + v.unsettled);
        if (v.inHand > 0.005) { perMetal[k].holders += 1; any = true; }
      });
      if (any) holders += 1;
    });
    return { perMetal, holders };
  }, [holdings]);

  const visibleList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return holdings.filter(h => {
      const inHand = metalFilter === 'all' ? h.totalGoldInHandGrams : (h.split[metalFilter]?.inHand || 0);
      if (onlyHolding && inHand <= 0.005) return false;
      if (!q) return true;
      return String(h.craftsmanName || '').toLowerCase().includes(q) || String(h.craftsmanId || '').toLowerCase().includes(q);
    });
  }, [holdings, search, onlyHolding, metalFilter]);

  const selected = holdings.find(h => String(h.craftsmanId || '').toUpperCase() === String(selectedId || '').toUpperCase())
    || visibleList[0] || null;

  const ledgerRows = useMemo(() => {
    if (!selected) return [];
    const cid = String(selected.craftsmanId || '').toUpperCase();
    const orders = (allocations || []).filter(a => String(a.craftsmanId || '').toUpperCase() === cid);
    const bal = {};
    return buildCraftsmanGoldLedger(orders).map(r => {
      const k = metalGroupOf(r.metal);
      bal[k] = r3((bal[k] || 0) + r.delta); // running balance PER METAL GROUP
      return { ...r, group: k, groupBalance: bal[k] };
    });
  }, [selected, allocations]);

  const metalOptions = useMemo(() => {
    const set = new Set();
    holdings.forEach(h => Object.keys(h.split).forEach(k => set.add(k)));
    ledgerRows.forEach(r => set.add(r.group));
    return Array.from(set).sort((a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b));
  }, [holdings, ledgerRows]);

  const days = useMemo(() => {
    const cutoff = rangeDays === 0 ? null : (() => {
      const d = new Date();
      d.setDate(d.getDate() - rangeDays);
      return localDateStr(d);
    })();
    const map = new Map();
    ledgerRows.forEach(r => {
      if (metalFilter !== 'all' && r.group !== metalFilter) return;
      if (cutoff && String(r.date || '') < cutoff) return;
      const key = r.date || 'No date';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    });
    return Array.from(map.entries())
      .sort((a, b) => String(b[0]).localeCompare(String(a[0])))
      .map(([date, rows]) => {
        const byGroup = {};
        rows.forEach(r => { (byGroup[r.group] = byGroup[r.group] || []).push(r); });
        const sections = sortedKeys(byGroup).map(k => {
          const rs = byGroup[k];
          return {
            group: k,
            rows: rs,
            taken: r3(rs.reduce((s, r) => s + r.taken, 0)),
            usedAndAllowed: r3(rs.reduce((s, r) => s + r.used + r.allowed, 0)),
            returned: r3(rs.reduce((s, r) => s + r.returned, 0)),
            endBalance: rs[rs.length - 1].groupBalance
          };
        });
        return { date, sections };
      });
  }, [ledgerRows, rangeDays, metalFilter]);

  const unsettledPast = selected
    ? selected.unsettledOrders.filter(u => u.reason !== 'Active Bench Order' && (metalFilter === 'all' || metalGroupOf(u.metalType) === metalFilter))
    : [];

  const tile = (label, value, color, sub) => (
    <div key={label} style={{ flex: '1 1 170px', padding: '10px 12px', borderRadius: '10px', background: 'rgba(10, 15, 29, 0.7)', border: `1px solid ${color}55` }}>
      <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: '20px', fontWeight: 900, color }}>{value}</div>
      {sub && <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>{sub}</div>}
    </div>
  );

  return (
    <div style={{ padding: '4px 0 24px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '20px', color: '#fef08a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Coins size={20} /> Gold Ledger
          </h2>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
            How much gold each craftsman has taken, used, returned and still holds, day by day.
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', justifyContent: 'flex-end' }}>
            <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 700 }}>IN CRAFTSMEN'S HANDS</span>
            {sortedKeys(totals.perMetal).length === 0 && <span style={{ fontSize: '12px', color: '#94a3b8' }}>none</span>}
            {sortedKeys(totals.perMetal).map(k => <MetalChip key={k} k={k} grams={totals.perMetal[k].inHand} />)}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', justifyContent: 'flex-end' }}>
            <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 700 }}>NOT RETURNED</span>
            {sortedKeys(totals.perMetal).filter(k => totals.perMetal[k].unsettled > 0.05).length === 0
              ? <span style={{ fontSize: '12px', color: '#6ee7b7' }}>nothing pending</span>
              : sortedKeys(totals.perMetal).filter(k => totals.perMetal[k].unsettled > 0.05).map(k => <MetalChip key={k} k={k} grams={totals.perMetal[k].unsettled} flagRed />)}
            <span style={{ fontSize: '12px', padding: '2px 10px', borderRadius: '8px', background: 'rgba(56, 189, 248, 0.12)', border: '1px solid rgba(56, 189, 248, 0.4)', color: '#7dd3fc' }}>
              Craftsmen holding metal: <strong>{totals.holders}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Metal filter */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', marginBottom: '12px' }}>
        <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 700, marginRight: '4px' }}>METAL</span>
        {['all', ...metalOptions].map(k => {
          const on = metalFilter === k;
          const col = k === 'all' ? '#fef08a' : groupColor(k);
          return (
            <button key={k} type="button" onClick={() => setMetalFilter(k)} style={{
              cursor: 'pointer', fontSize: '12px', fontWeight: 700, padding: '4px 12px', borderRadius: '999px', color: on ? '#0b1220' : col,
              background: on ? col : 'rgba(10, 15, 29, 0.7)', border: `1px solid ${col}88`
            }}>{k === 'all' ? 'All metals' : k}</button>
          );
        })}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start' }}>
        {/* Left: craftsmen list */}
        <div style={{ ...card, flex: '1 1 300px', maxWidth: '380px', padding: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(10, 15, 29, 0.8)', border: '1px solid rgba(148, 163, 184, 0.3)', borderRadius: '8px', padding: '6px 8px', marginBottom: '8px' }}>
            <Search size={14} color="#94a3b8" />
            <input
              type="text"
              placeholder="Search craftsman..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#f1f5f9', fontSize: '13px' }}
            />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#cbd5e1', marginBottom: '10px', cursor: 'pointer' }}>
            <input type="checkbox" checked={onlyHolding} onChange={(e) => setOnlyHolding(e.target.checked)} />
            Only craftsmen holding gold
          </label>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '620px', overflowY: 'auto' }}>
            {visibleList.length === 0 && (
              <div style={{ fontSize: '12.5px', color: '#94a3b8', padding: '12px 4px' }}>
                No craftsman is holding gold right now.
              </div>
            )}
            {visibleList.map(h => {
              const isSel = selected && String(selected.craftsmanId).toUpperCase() === String(h.craftsmanId).toUpperCase();
              const keys = metalFilter === 'all' ? sortedKeys(h.split) : [metalFilter].filter(k => h.split[k]);
              const unsettledHere = keys.reduce((sum, k) => sum + (h.split[k]?.unsettled || 0), 0);
              const hasUnsettled = unsettledHere > 0.05;
              return (
                <button
                  key={h.craftsmanId}
                  type="button"
                  onClick={() => setSelectedId(h.craftsmanId)}
                  style={{
                    textAlign: 'left', cursor: 'pointer', padding: '10px 12px', borderRadius: '10px',
                    background: isSel ? 'rgba(212, 175, 55, 0.16)' : 'rgba(10, 15, 29, 0.6)',
                    border: hasUnsettled ? '1.5px solid rgba(239, 68, 68, 0.7)' : (isSel ? '1.5px solid rgba(212, 175, 55, 0.7)' : '1px solid rgba(148, 163, 184, 0.25)'),
                    color: '#f1f5f9'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 800, overflowWrap: 'anywhere' }}>{h.craftsmanName}</div>
                      <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>{h.craftsmanId} • {h.skillTier}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '6px' }}>
                    {keys.length === 0 && <span style={{ fontSize: '11px', color: '#64748b' }}>No metal in hand</span>}
                    {keys.map(k => <MetalChip key={k} k={k} grams={h.split[k].inHand} flagRed={h.split[k].unsettled > 0.05} />)}
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#94a3b8', marginTop: '4px' }}>
                    {h.activeOrderCount} running order{h.activeOrderCount === 1 ? '' : 's'}
                    {hasUnsettled && <span style={{ color: '#fca5a5', fontWeight: 700 }}> • Not returned: {g(unsettledHere)}</span>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: selected craftsman ledger */}
        <div style={{ ...card, flex: '3 1 520px', padding: '14px', minWidth: 0 }}>
          {!selected ? (
            <div style={{ color: '#94a3b8', fontSize: '13px' }}>Select a craftsman to see the day-by-day gold ledger.</div>
          ) : (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <div>
                  <div style={{ fontSize: '17px', fontWeight: 900, color: '#f8fafc' }}>{selected.craftsmanName}</div>
                  <div style={{ fontSize: '11px', color: '#94a3b8' }}>{selected.craftsmanId} • {selected.skillTier}</div>
                </div>
                <label style={{ fontSize: '12px', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  Show
                  <select value={rangeDays} onChange={(e) => setRangeDays(parseInt(e.target.value, 10))} style={{ background: 'rgba(10, 15, 29, 0.9)', color: '#f1f5f9', border: '1px solid rgba(148, 163, 184, 0.4)', borderRadius: '6px', padding: '4px 6px' }}>
                    <option value={7}>last 7 days</option>
                    <option value={30}>last 30 days</option>
                    <option value={90}>last 90 days</option>
                    <option value={0}>all time</option>
                  </select>
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                {sortedKeys(selected.split).filter(k => metalFilter === 'all' || k === metalFilter).length === 0 && (
                  <div style={{ fontSize: '12.5px', color: '#94a3b8' }}>No {metalFilter === 'all' ? 'metal' : metalFilter} in this craftsman's hands right now.</div>
                )}
                {sortedKeys(selected.split).filter(k => metalFilter === 'all' || k === metalFilter).map(k => {
                  const v = selected.split[k];
                  return tile(
                    `${k} in hand`, g(v.inHand), v.unsettled > 0.05 ? '#f87171' : groupColor(k),
                    `On bench ${g(v.active)}${v.unsettled > 0.05 ? ` • Not returned ${g(v.unsettled)}` : ' • nothing pending'}`
                  );
                })}
              </div>

              {unsettledPast.length > 0 && (
                <div style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.14)', border: '1.5px solid rgba(239, 68, 68, 0.6)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 800, color: '#fca5a5', marginBottom: '4px' }}>
                    <AlertTriangle size={14} /> Gold not returned to the workshop
                  </div>
                  {unsettledPast.map(u => {
                    const age = u.date ? daysBetween(u.date, todayStr) : 0;
                    return (
                      <div key={u.id + u.workOrder} style={{ fontSize: '12px', color: '#fecaca' }}>
                        {u.workOrder} ({u.date}) • <strong>{g(u.unsettledGrams)}</strong> {u.metalType}
                        {age > 0 && <span> • {age} day{age === 1 ? '' : 's'} ago</span>}
                      </div>
                    );
                  })}
                </div>
              )}

              {days.length === 0 && (
                <div style={{ fontSize: '12.5px', color: '#94a3b8' }}>No gold movements in this period.</div>
              )}

              {days.map(day => (
                <div key={day.date} style={{ marginBottom: '12px', border: '1px solid rgba(148, 163, 184, 0.22)', borderRadius: '10px', overflow: 'hidden' }}>
                  <div style={{ padding: '8px 12px', background: 'rgba(212, 175, 55, 0.1)' }}>
                    <strong style={{ fontSize: '13px', color: '#fef08a' }}>{prettyDate(day.date, todayStr)}</strong>
                  </div>
                  {day.sections.map(sec => {
                    const col = groupColor(sec.group);
                    return (
                      <div key={sec.group} style={{ borderTop: '1px solid rgba(148, 163, 184, 0.15)' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', padding: '6px 12px', background: `${col}14`, borderLeft: `4px solid ${col}` }}>
                          <strong style={{ fontSize: '12.5px', color: col }}>{sec.group}</strong>
                          <span style={{ fontSize: '11.5px', color: '#cbd5e1' }}>
                            From workshop <strong style={{ color: col }}>{g(sec.taken)}</strong>
                            {' • '}Used <strong>{g(sec.usedAndAllowed)}</strong>
                            {' • '}Returned <strong style={{ color: '#34d399' }}>{g(sec.returned)}</strong>
                            {' • '}End of day in hand <strong style={{ color: col }}>{g(sec.endBalance)}</strong>
                          </span>
                        </div>
                        <div style={{ overflowX: 'auto' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead>
                              <tr>
                                <th style={{ ...th, textAlign: 'left' }}>Order</th>
                                <th style={{ ...th, textAlign: 'left' }}>Metal</th>
                                <th style={th}>Needed</th>
                                <th style={th}>Carried in</th>
                                <th style={th}>From workshop</th>
                                <th style={th}>Item weight</th>
                                <th style={th}>Allowed loss</th>
                                <th style={th}>Returned</th>
                                <th style={th}>{sec.group} in hand after</th>
                              </tr>
                            </thead>
                            <tbody>
                              {sec.rows.map(r => (
                                <tr key={r.id} style={{ borderTop: '1px solid rgba(148, 163, 184, 0.12)' }}>
                                  <td style={{ ...td, textAlign: 'left', color: '#fef08a', fontWeight: 700 }}>
                                    {r.workOrder}
                                    {r.isUrgent && <span style={{ marginLeft: '6px', fontSize: '9.5px', color: '#fca5a5' }}>🚨</span>}
                                    {!r.done && <span style={{ marginLeft: '6px', fontSize: '9.5px', color: '#7dd3fc' }}>on bench</span>}
                                  </td>
                                  <td style={{ ...td, textAlign: 'left', color: '#cbd5e1' }}>{r.metal}</td>
                                  <td style={td}>{g(r.issued)}</td>
                                  <td style={{ ...td, color: r.carriedIn > 0 ? '#6ee7b7' : '#64748b' }}>{r.carriedIn > 0 ? `+${g(r.carriedIn)}` : '—'}</td>
                                  <td style={{ ...td, color: col, fontWeight: 700 }}>{g(r.taken)}</td>
                                  <td style={td}>{r.done ? g(r.used) : '—'}</td>
                                  <td style={td}>{r.done ? g(r.allowed) : '—'}</td>
                                  <td style={{ ...td, color: r.returned > 0 ? '#34d399' : '#64748b' }}>{r.done ? g(r.returned) : '—'}</td>
                                  <td style={{ ...td, fontWeight: 800, color: col }}>{g(r.groupBalance)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}

              <div style={{ fontSize: '11px', color: '#94a3b8', lineHeight: 1.5 }}>
                <strong>How to read:</strong> "Needed" is the gold the order requires. "Carried in" is leftover gold from the previous order,
                so the workshop only gives "From workshop". In hand after = metal given − item weight − allowed loss − metal returned.
                Every metal (22K, 18K, 14K, 10K, Silver, Platinum ...) has its own balance and is never added to another metal.
                Colour variants of the same karat (e.g. 18K Yellow and 18K White) are shown together under 18K. Rows are grouped by the order's dispatch date.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default GoldLedgerView;
