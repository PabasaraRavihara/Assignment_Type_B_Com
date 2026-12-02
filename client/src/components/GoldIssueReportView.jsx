import React, { useState, useMemo } from 'react';
import { Coins, Download, Search, Users, AlertTriangle, CheckCircle2, Scale, ArrowLeftRight } from 'lucide-react';
import { getMetalScrapCeiling } from '../utils/floorTiming';

// ---------- helpers ----------
const r3 = (n) => Math.round((parseFloat(n) || 0) * 1000) / 1000;
const g = (n) => `${r3(n)}g`;
const TOL = 0.05;

const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const shiftDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDateStr(d);
};

const prettyDate = (dateStr) => {
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return dateStr || 'No date';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
};

const isDone = (o) =>
  o.status === 'Completed' || (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== '');

// Each metal family is always reported separately (never added together)
const METAL_ORDER = ['Gold 24K', 'Gold 22K', 'Gold 18K', 'Gold 14K', 'Gold 10K', 'Gold 9K', 'Gold', 'Silver', 'Platinum', 'Palladium', 'Other'];
const METAL_COLOR = {
  'Gold 24K': '#facc15', 'Gold 22K': '#fbbf24', 'Gold 18K': '#fb923c', 'Gold 14K': '#f59e0b', 'Gold 10K': '#d97706', 'Gold 9K': '#d97706',
  Gold: '#fbbf24', Silver: '#cbd5e1', Platinum: '#67e8f9', Palladium: '#a5b4fc', Other: '#94a3b8'
};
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
const groupRank = (k) => { const i = METAL_ORDER.indexOf(k); return i < 0 ? 50 : i; };
const groupColor = (k) => METAL_COLOR[k] || '#fbbf24';

const PRESETS = [
  { id: 'TODAY', label: 'Today' },
  { id: 'YESTERDAY', label: 'Yesterday' },
  { id: 'WEEK', label: 'Last 7 Days' },
  { id: 'MONTH', label: 'This Month' },
  { id: 'LAST30', label: 'Last 30 Days' },
  { id: 'ALL', label: 'All Time' }
];

const presetRange = (id) => {
  const today = localDateStr();
  switch (id) {
    case 'TODAY': return [today, today];
    case 'YESTERDAY': { const y = shiftDays(today, -1); return [y, y]; }
    case 'WEEK': return [shiftDays(today, -6), today];
    case 'MONTH': return [`${today.slice(0, 7)}-01`, today];
    case 'LAST30': return [shiftDays(today, -29), today];
    default: return ['', ''];
  }
};

const TH = { textAlign: 'left', padding: '8px 10px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#94a3b8', borderBottom: '1px solid rgba(255,255,255,0.12)', whiteSpace: 'nowrap' };
const TD = { padding: '8px 10px', fontSize: '12.5px', color: '#e2e8f0', borderBottom: '1px solid rgba(255,255,255,0.06)', verticalAlign: 'top' };
const NUM = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

export default function GoldIssueReportView({
  allocations = [],
  craftsmen = [],
  goldTransactions = []
}) {
  const [preset, setPreset] = useState('LAST30');
  const [[fromDate, toDate], setRange] = useState(() => presetRange('LAST30'));
  const [metalFilter, setMetalFilter] = useState('ALL');
  const [craftsmanFilter, setCraftsmanFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | BENCH | DONE | EXCESS
  const [search, setSearch] = useState('');

  const applyPreset = (id) => { setPreset(id); setRange(presetRange(id)); };
  const inRange = (d) => !!d && (!fromDate || d >= fromDate) && (!toDate || d <= toDate);

  // ---------- every gold issue as one record ----------
  const issueRows = useMemo(() => {
    return (allocations || [])
      .filter(a => (parseFloat(a.goldIssuedGrams) || 0) > 0)
      .map(a => {
        const metal = a.metalType || 'Gold 22K';
        const issued = r3(a.goldIssuedGrams);
        const carriedIn = Math.min(issued, r3(a.goldOffsetGrams));
        const done = isDone(a);
        const finish = r3(a.finishedItemGrams);
        const scrap = r3(a.scrapReturnedGrams);
        const legacy = r3(a.goldReturnedGrams);
        const pct = getMetalScrapCeiling(metal);
        let accounted = 0, onBench = 0, excess = 0, allowed = 0, reconciled = true;
        if (done) {
          accounted = finish > 0 ? r3(finish + scrap) : legacy;
          allowed = r3((finish > 0 ? finish : issued) * pct / 100);
          excess = r3(Math.max(0, issued - accounted - allowed));
          if (excess <= TOL) excess = 0;
          reconciled = finish > 0 || legacy > 0;
        } else {
          accounted = legacy;
          onBench = r3(Math.max(0, issued - legacy));
        }
        return {
          id: a.id || a._id,
          date: a.date,
          time: a.orderGivenTime || a.dispatchTime || '',
          workOrder: a.workOrder || a.id,
          craftsmanId: a.craftsmanId,
          craftsmanName: a.craftsmanName,
          designName: a.designName || a.designCode || '',
          channelName: a.channelName || '',
          metal,
          group: metalGroupOf(metal),
          issued,
          carriedIn,
          fromVault: r3(issued - carriedIn),
          done,
          accounted,
          onBench,
          excess,
          reconciled,
          ceilingPct: pct
        };
      });
  }, [allocations]);

  const metalOptions = useMemo(
    () => [...new Set(issueRows.map(r => r.group))].sort((a, b) => groupRank(a) - groupRank(b)),
    [issueRows]
  );
  const craftsmanOptions = useMemo(() => {
    const m = new Map();
    issueRows.forEach(r => { if (r.craftsmanId && !m.has(r.craftsmanId)) m.set(r.craftsmanId, r.craftsmanName); });
    (craftsmen || []).forEach(c => { if (c.id && !m.has(c.id)) m.set(c.id, c.name); });
    return [...m.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  }, [issueRows, craftsmen]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return issueRows
      .filter(r => inRange(r.date))
      .filter(r => metalFilter === 'ALL' || r.group === metalFilter)
      .filter(r => craftsmanFilter === 'ALL' || r.craftsmanId === craftsmanFilter)
      .filter(r => statusFilter === 'ALL'
        || (statusFilter === 'BENCH' && !r.done)
        || (statusFilter === 'DONE' && r.done)
        || (statusFilter === 'EXCESS' && r.excess > 0))
      .filter(r => !q || `${r.workOrder} ${r.craftsmanName} ${r.craftsmanId} ${r.designName} ${r.channelName}`.toLowerCase().includes(q))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.time).localeCompare(String(b.time)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueRows, fromDate, toDate, metalFilter, craftsmanFilter, statusFilter, search]);

  // ---------- summaries ----------
  const metalSummary = useMemo(() => {
    const map = new Map();
    rows.forEach(r => {
      if (!map.has(r.group)) map.set(r.group, { group: r.group, count: 0, issued: 0, fromVault: 0, accounted: 0, onBench: 0, excess: 0, craftsmen: new Set() });
      const e = map.get(r.group);
      e.count += 1; e.issued += r.issued; e.fromVault += r.fromVault; e.accounted += r.accounted;
      e.onBench += r.onBench; e.excess += r.excess; e.craftsmen.add(r.craftsmanId);
    });
    return [...map.values()].sort((a, b) => groupRank(a.group) - groupRank(b.group));
  }, [rows]);

  const craftsmanSummary = useMemo(() => {
    const map = new Map();
    rows.forEach(r => {
      const k = `${r.craftsmanId}|${r.group}`;
      if (!map.has(k)) map.set(k, { key: k, craftsmanId: r.craftsmanId, craftsmanName: r.craftsmanName, group: r.group, count: 0, issued: 0, fromVault: 0, accounted: 0, onBench: 0, excess: 0 });
      const e = map.get(k);
      e.count += 1; e.issued += r.issued; e.fromVault += r.fromVault; e.accounted += r.accounted;
      e.onBench += r.onBench; e.excess += r.excess;
    });
    return [...map.values()].sort((a, b) => b.issued - a.issued);
  }, [rows]);

  const days = useMemo(() => {
    const map = new Map();
    rows.forEach(r => {
      if (!map.has(r.date)) map.set(r.date, []);
      map.get(r.date).push(r);
    });
    return [...map.entries()];
  }, [rows]);

  const movements = useMemo(() => {
    return (goldTransactions || [])
      .filter(t => inRange(t.date))
      .filter(t => metalFilter === 'ALL' || metalGroupOf(t.metalType) === metalFilter)
      .filter(t => craftsmanFilter === 'ALL' || t.fromCraftsmanId === craftsmanFilter || t.toCraftsmanId === craftsmanFilter)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.time || '').localeCompare(String(a.time || '')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goldTransactions, fromDate, toDate, metalFilter, craftsmanFilter]);

  const statusPill = (r) => {
    if (!r.done) return { text: 'On bench', color: '#38bdf8' };
    if (r.excess > 0) return { text: r.reconciled ? 'Excess gold' : 'Not reconciled', color: '#f59e0b' };
    return { text: 'Settled', color: '#34d399' };
  };

  // ---------- CSV ----------
  const downloadCsv = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['Date', 'Time', 'Work Order', 'Craftsman ID', 'Craftsman', 'Design', 'Channel', 'Metal', 'Issued (g)', 'Carried-in offset (g)', 'Taken from vault (g)', 'Accounted / returned (g)', 'Still on bench (g)', 'Unreturned excess (g)', 'Status'];
    const lines = [head.map(esc).join(',')];
    rows.forEach(r => {
      lines.push([r.date, r.time, r.workOrder, r.craftsmanId, r.craftsmanName, r.designName, r.channelName, r.metal, r.issued, r.carriedIn, r.fromVault, r.accounted, r.onBench, r.excess, statusPill(r).text].map(esc).join(','));
    });
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gold-issue-report_${fromDate || 'start'}_to_${toDate || 'today'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const rangeLabel = !fromDate && !toDate ? 'All time' : `${fromDate ? prettyDate(fromDate) : 'Start'} → ${toDate ? prettyDate(toDate) : 'Today'}`;
  const inputStyle = { padding: '7px 10px', borderRadius: '8px', background: 'rgba(15, 23, 42, 0.8)', border: '1px solid rgba(212, 175, 55, 0.3)', color: '#fff', fontSize: '12.5px' };

  return (
    <div className="gold-issue-report" style={{ maxWidth: '1440px', margin: '0 auto', padding: '0 20px 30px 20px' }}>
      <style>{`
        @media print {
          .gold-issue-report, .gold-issue-report * { color: #111 !important; background: transparent !important; box-shadow: none !important; text-shadow: none !important; }
          .gold-issue-report th, .gold-issue-report td { border-color: #bbb !important; }
          .gold-issue-report .gi-day-head { background: #eee !important; }
        }
      `}</style>

      {/* ---- Title ---- */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '12px', marginBottom: '14px' }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#d4af37', fontSize: '12px', fontWeight: 'bold', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            <Coins size={16} /> <span>Gold Issue Report</span>
          </div>
          <h2 style={{ margin: '4px 0 0 0', fontSize: '22px', color: '#fff' }}>Gold issued to craftsmen</h2>
          <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '3px' }}>Period: <strong style={{ color: '#fef08a' }}>{rangeLabel}</strong></div>
        </div>
        <button type="button" className="btn-ghost-secondary no-print" onClick={downloadCsv} disabled={rows.length === 0} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <Download size={14} /> <span>Download CSV</span>
        </button>
      </div>

      {/* ---- Filters ---- */}
      <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginBottom: '14px' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {PRESETS.map(p => (
            <button key={p.id} type="button" className="btn-ghost-secondary" onClick={() => applyPreset(p.id)}
              style={{ padding: '6px 12px', fontSize: '12px', borderColor: preset === p.id ? '#d4af37' : 'rgba(255,255,255,0.1)', color: preset === p.id ? '#fef08a' : '#cbd5e1', background: preset === p.id ? 'rgba(212, 175, 55, 0.25)' : 'rgba(15, 23, 42, 0.6)' }}>
              {p.label}
            </button>
          ))}
        </div>
        <label style={{ fontSize: '12px', color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>From
          <input type="date" value={fromDate} max={toDate || undefined} onChange={(e) => { setPreset('CUSTOM'); setRange([e.target.value, toDate]); }} style={inputStyle} />
        </label>
        <label style={{ fontSize: '12px', color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>To
          <input type="date" value={toDate} min={fromDate || undefined} onChange={(e) => { setPreset('CUSTOM'); setRange([fromDate, e.target.value]); }} style={inputStyle} />
        </label>
        <select value={metalFilter} onChange={(e) => setMetalFilter(e.target.value)} style={inputStyle}>
          <option value="ALL">All metals</option>
          {metalOptions.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <select value={craftsmanFilter} onChange={(e) => setCraftsmanFilter(e.target.value)} style={{ ...inputStyle, maxWidth: '220px' }}>
          <option value="ALL">All craftsmen</option>
          {craftsmanOptions.map(([id, name]) => <option key={id} value={id}>{name} ({id})</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={inputStyle}>
          <option value="ALL">All statuses</option>
          <option value="BENCH">Still on bench</option>
          <option value="DONE">Finished orders</option>
          <option value="EXCESS">Unreturned excess only</option>
        </select>
        <div style={{ position: 'relative', flex: '1 1 200px', minWidth: '180px' }}>
          <Search size={13} style={{ position: 'absolute', left: '10px', top: '10px', color: '#94a3b8' }} />
          <input type="text" placeholder="Search WO, craftsman, design..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...inputStyle, width: '100%', paddingLeft: '30px', boxSizing: 'border-box' }} />
        </div>
      </div>

      {rows.length === 0 ? (
        <div style={{ padding: '36px 20px', textAlign: 'center', borderRadius: '10px', border: '1px dashed rgba(212, 175, 55, 0.45)', color: '#fef08a', fontWeight: 'bold', fontSize: '14px' }}>
          No gold was issued in this period{(metalFilter !== 'ALL' || craftsmanFilter !== 'ALL' || statusFilter !== 'ALL' || search) ? ' for the selected filters' : ''}.
        </div>
      ) : (
        <>
          {/* ---- Totals per metal ---- */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '12px', marginBottom: '18px' }}>
            {metalSummary.map(m => (
              <div key={m.group} style={{ border: `1px solid ${groupColor(m.group)}55`, borderLeft: `4px solid ${groupColor(m.group)}`, borderRadius: '10px', padding: '12px 14px', background: 'rgba(15, 23, 42, 0.55)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <strong style={{ color: groupColor(m.group), fontSize: '13px' }}>{m.group}</strong>
                  <span style={{ fontSize: '11px', color: '#94a3b8' }}>{m.count} issue{m.count === 1 ? '' : 's'} • {m.craftsmen.size} craftsm{m.craftsmen.size === 1 ? 'an' : 'en'}</span>
                </div>
                <div style={{ fontSize: '26px', fontWeight: 900, color: '#fff', margin: '4px 0 8px 0' }}>{g(m.issued)}</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', rowGap: '3px', fontSize: '12px', color: '#cbd5e1' }}>
                  <span>Taken from vault (after offsets)</span><strong style={NUM}>{g(m.fromVault)}</strong>
                  <span>Returned / accounted</span><strong style={NUM}>{g(m.accounted)}</strong>
                  <span>Still on benches</span><strong style={{ ...NUM, color: '#38bdf8' }}>{g(m.onBench)}</strong>
                  <span>Unreturned excess</span><strong style={{ ...NUM, color: m.excess > 0 ? '#f59e0b' : '#34d399' }}>{g(m.excess)}</strong>
                </div>
              </div>
            ))}
          </div>

          {/* ---- Per craftsman ---- */}
          <h3 style={{ fontSize: '15px', color: '#fef08a', margin: '6px 0 8px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={15} /> <span>By Craftsman</span>
          </h3>
          <div className="table-luxury-wrap" style={{ overflowX: 'auto', marginBottom: '22px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={TH}>Craftsman</th><th style={TH}>Metal</th><th style={{ ...TH, ...NUM }}>Issues</th>
                  <th style={{ ...TH, ...NUM }}>Issued</th><th style={{ ...TH, ...NUM }}>From vault</th><th style={{ ...TH, ...NUM }}>Returned</th>
                  <th style={{ ...TH, ...NUM }}>On bench</th><th style={{ ...TH, ...NUM }}>Excess</th>
                </tr>
              </thead>
              <tbody>
                {craftsmanSummary.map(c => (
                  <tr key={c.key}>
                    <td style={TD}><strong>{c.craftsmanName}</strong> <span style={{ color: '#64748b' }}>({c.craftsmanId})</span></td>
                    <td style={{ ...TD, color: groupColor(c.group), fontWeight: 700 }}>{c.group}</td>
                    <td style={{ ...TD, ...NUM }}>{c.count}</td>
                    <td style={{ ...TD, ...NUM, fontWeight: 700 }}>{g(c.issued)}</td>
                    <td style={{ ...TD, ...NUM }}>{g(c.fromVault)}</td>
                    <td style={{ ...TD, ...NUM }}>{g(c.accounted)}</td>
                    <td style={{ ...TD, ...NUM, color: c.onBench > 0 ? '#38bdf8' : undefined }}>{g(c.onBench)}</td>
                    <td style={{ ...TD, ...NUM, color: c.excess > 0 ? '#f59e0b' : undefined, fontWeight: c.excess > 0 ? 700 : 400 }}>{g(c.excess)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* ---- Day-wise issue register ---- */}
          <h3 style={{ fontSize: '15px', color: '#fef08a', margin: '6px 0 8px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Scale size={15} /> <span>Issue Register (day by day)</span>
          </h3>
          <div className="table-luxury-wrap" style={{ overflowX: 'auto', marginBottom: '22px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={TH}>Time</th><th style={TH}>Work Order</th><th style={TH}>Craftsman</th><th style={TH}>Design</th><th style={TH}>Metal</th>
                  <th style={{ ...TH, ...NUM }}>Issued</th><th style={{ ...TH, ...NUM }}>Offset</th><th style={{ ...TH, ...NUM }}>From vault</th>
                  <th style={{ ...TH, ...NUM }}>Returned</th><th style={{ ...TH, ...NUM }}>On bench</th><th style={{ ...TH, ...NUM }}>Excess</th><th style={TH}>Status</th>
                </tr>
              </thead>
              <tbody>
                {days.map(([date, list]) => {
                  const perMetal = {};
                  list.forEach(r => { perMetal[r.group] = r3((perMetal[r.group] || 0) + r.issued); });
                  const dayTotal = Object.entries(perMetal).sort((a, b) => groupRank(a[0]) - groupRank(b[0])).map(([k, v]) => `${k}: ${g(v)}`).join('  •  ');
                  return (
                    <React.Fragment key={date}>
                      <tr className="gi-day-head">
                        <td colSpan={12} style={{ ...TD, background: 'rgba(212, 175, 55, 0.12)', color: '#fef08a', fontWeight: 800 }}>
                          {prettyDate(date)} <span style={{ color: '#cbd5e1', fontWeight: 600, marginLeft: '10px' }}>{list.length} issue{list.length === 1 ? '' : 's'} • {dayTotal}</span>
                        </td>
                      </tr>
                      {list.map(r => {
                        const st = statusPill(r);
                        return (
                          <tr key={r.id}>
                            <td style={{ ...TD, whiteSpace: 'nowrap' }}>{r.time || '—'}</td>
                            <td style={{ ...TD, whiteSpace: 'nowrap' }}>{r.workOrder}</td>
                            <td style={TD}>{r.craftsmanName} <span style={{ color: '#64748b' }}>({r.craftsmanId})</span></td>
                            <td style={TD}>{r.designName}</td>
                            <td style={{ ...TD, color: groupColor(r.group), fontWeight: 700, whiteSpace: 'nowrap' }}>{r.metal}</td>
                            <td style={{ ...TD, ...NUM, fontWeight: 700 }}>{g(r.issued)}</td>
                            <td style={{ ...TD, ...NUM }}>{r.carriedIn > 0 ? g(r.carriedIn) : '—'}</td>
                            <td style={{ ...TD, ...NUM }}>{g(r.fromVault)}</td>
                            <td style={{ ...TD, ...NUM }}>{r.accounted > 0 ? g(r.accounted) : '—'}</td>
                            <td style={{ ...TD, ...NUM, color: r.onBench > 0 ? '#38bdf8' : undefined }}>{r.onBench > 0 ? g(r.onBench) : '—'}</td>
                            <td style={{ ...TD, ...NUM, color: r.excess > 0 ? '#f59e0b' : undefined, fontWeight: r.excess > 0 ? 700 : 400 }}>{r.excess > 0 ? g(r.excess) : '—'}</td>
                            <td style={{ ...TD, whiteSpace: 'nowrap' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: st.color, fontWeight: 700, fontSize: '11.5px' }}>
                                {st.color === '#f59e0b' ? <AlertTriangle size={12} /> : st.color === '#34d399' ? <CheckCircle2 size={12} /> : null}
                                {st.text}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ---- Returns / transfers in the same period ---- */}
      {movements.length > 0 && (
        <>
          <h3 style={{ fontSize: '15px', color: '#fef08a', margin: '6px 0 8px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ArrowLeftRight size={15} /> <span>Returns & Transfers in this period</span>
          </h3>
          <div className="table-luxury-wrap" style={{ overflowX: 'auto', marginBottom: '22px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={TH}>Date</th><th style={TH}>Type</th><th style={TH}>From</th><th style={TH}>To</th><th style={TH}>Metal</th><th style={{ ...TH, ...NUM }}>Grams</th><th style={TH}>Note</th>
                </tr>
              </thead>
              <tbody>
                {movements.map(t => (
                  <tr key={t.id}>
                    <td style={{ ...TD, whiteSpace: 'nowrap' }}>{t.date} {t.time || ''}</td>
                    <td style={TD}>{t.type === 'RETURN' ? 'Returned to workshop' : 'Transfer'}</td>
                    <td style={TD}>{t.fromCraftsmanName || t.fromCraftsmanId}</td>
                    <td style={TD}>{t.type === 'RETURN' ? 'Workshop vault' : (t.toCraftsmanName || t.toCraftsmanId)}</td>
                    <td style={{ ...TD, color: groupColor(metalGroupOf(t.metalType)), fontWeight: 700 }}>{t.metalType}</td>
                    <td style={{ ...TD, ...NUM, fontWeight: 700 }}>{g(t.grams)}</td>
                    <td style={TD}>{t.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ---- Signature lines for the printed copy ---- */}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '30px', marginTop: '28px', fontSize: '11px', color: '#94a3b8' }}>
        {['Issued by (Vault)', 'Checked by (Supervisor)', 'Approved by (Owner)'].map(label => (
          <div key={label} style={{ flex: 1, borderTop: '1px solid #64748b', paddingTop: '4px', textAlign: 'center' }}>{label}</div>
        ))}
      </div>
    </div>
  );
}
