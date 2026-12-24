import React, { useEffect, useMemo, useState, useCallback } from 'react';
import api from '../api';

// Workshop Board: per craftsman queue (NOW / NEXT), overdue + today's work, TV mode with auto paging.
// Data: GET /main-orders/dept-items?dept=2&days=30  (synced from the main system; refreshed every 30 s)

const WORKSHOP_DEPT_ID = '2';
const PER_PAGE = 12;
const ROTATE_MS = 20000;

const localIso = (d = new Date()) => d.toLocaleDateString('en-CA'); // yyyy-mm-dd in local time
const dayDiff = (iso, today) => Math.round((new Date(iso + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const WINDOWS = [[3, '3 days'], [7, '7 days'], [14, '14 days'], [30, '30 days'], [0, 'All']];
const loadWin = () => { try { const v = parseInt(localStorage.getItem('wb_window'), 10); return WINDOWS.some(([n]) => n === v) ? v : 3; } catch (e) { return 3; } };
const loadSort = () => { try { return localStorage.getItem('wb_sort') === 'arrival' ? 'arrival' : 'due'; } catch (e) { return 'due'; } };
const qtyOf = (txt) => { const m = String(txt || '').match(/\(x(\d+)\)/i); return m ? parseInt(m[1], 10) : 1; };
const cleanNames = (c) => String(c || '').split(',').map((n) => n.replace(/\s*\d{2}-\d{2}-\d{4}.*$/, '').trim()).filter((n) => n && n !== '-');
const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
};

const gold = '#fef08a';
const card = { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(212,175,55,0.25)', borderRadius: 10, padding: 12 };

function DueBadge({ due, today, big }) {
  const fs = big ? 13 : 11;
  if (!due) return <span style={{ fontSize: fs, color: '#64748b' }}>no due date</span>;
  const d = dayDiff(due, today);
  if (d < 0) return <span style={{ fontSize: fs, color: '#fff', background: '#dc2626', borderRadius: 4, padding: '1px 6px' }}>OVERDUE {-d}d</span>;
  if (d === 0) return <span style={{ fontSize: fs, color: '#111', background: '#fbbf24', borderRadius: 4, padding: '1px 6px' }}>DUE TODAY</span>;
  return <span style={{ fontSize: fs, color: '#94a3b8' }}>due {due.slice(5)} (in {d}d)</span>;
}

function Job({ it, label, color, today, big }) {
  if (!it) {
    return (
      <div style={{ padding: '6px 8px', borderLeft: `3px solid ${color}55`, marginTop: 6, opacity: 0.45 }}>
        <div style={{ fontSize: 10, color }}>{label}</div>
        <div style={{ fontSize: big ? 14 : 12, color: '#94a3b8' }}>—</div>
      </div>
    );
  }
  return (
    <div style={{ padding: '6px 8px', borderLeft: `3px solid ${color}`, marginTop: 6, background: 'rgba(0,0,0,0.2)', borderRadius: 4 }}>
      <div style={{ fontSize: 10, color, letterSpacing: 1 }}>{label}</div>
      <div style={{ fontSize: big ? 17 : 14, color: '#f1f5f9', fontWeight: 700 }}>{it.coid}</div>
      <div style={{ fontSize: big ? 14 : 12, color: '#cbd5e1' }}>{it.item}</div>
      <div style={{ marginTop: 2 }}><DueBadge due={it.dueDate} today={today} big={big} /></div>
    </div>
  );
}

export default function WorkshopBoardView() {
  const [items, setItems] = useState([]);
  const [tv, setTv] = useState(false);
  const [page, setPage] = useState(0);
  const [clock, setClock] = useState(new Date());
  const [q, setQ] = useState('');
  const [win, setWin] = useState(loadWin);
  const [sortMode, setSortMode] = useState(loadSort);
  const [open, setOpen] = useState({});
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/main-orders/dept-items', { params: { dept: WORKSHOP_DEPT_ID, days: 60 } });
      if (Array.isArray(r.data)) setItems(r.data);
      setError('');
    } catch (e) {
      setError('Server eka DB ekata connect wenawa (previous data penawa)...');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setClock(new Date()), 1000); return () => clearInterval(t); }, []);

  const today = localIso(clock);
  const changeSort = (m) => { setSortMode(m); try { localStorage.setItem('wb_sort', m); } catch (e) { /* ignore */ } };
  const toggleOpen = (name) => setOpen((o) => ({ ...o, [name]: !o[name] }));
  const changeWin = (n) => { setWin(n); setPage(0); try { localStorage.setItem('wb_window', String(n)); } catch (e) { /* ignore */ } };

  // Only work whose due date (or order date when there is no due date) is within the window is shown.
  const cutoff = win ? addDays(today, -win) : '0000-00-00';
  const windowItems = useMemo(
    () => items.filter((i) => ((i.dueDate || i.orderDate || '9999') >= cutoff)),
    [items, cutoff]
  );

  // queues per craftsman (only items that are on a bench = Assigned)
  const people = useMemo(() => {
    const m = {};
    windowItems.filter((i) => i.status === 'Assigned').forEach((i) => {
      cleanNames(i.craftsman).forEach((n) => { (m[n] = m[n] || []).push(i); });
    });
    const byId = (a, b) => (parseInt(a.itemId, 10) || 0) - (parseInt(b.itemId, 10) || 0);
    const byDue = (a, b) =>
      (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') ||
      (a.orderDate || '').localeCompare(b.orderDate || '') || byId(a, b);
    // arrival = the order in which the jobs reached the main system (oldest first)
    const byArrival = (a, b) => (a.orderDate || '').localeCompare(b.orderDate || '') || byId(a, b);
    const cmp = sortMode === 'arrival' ? byArrival : byDue;
    return Object.entries(m).map(([name, list]) => {
      const queue = list.slice().sort(cmp);
      const overdue = queue.filter((i) => i.dueDate && i.dueDate < today).length;
      const dueToday = queue.filter((i) => i.dueDate === today).length;
      return { name, queue, overdue, dueToday, pieces: queue.reduce((a, i) => a + qtyOf(i.item), 0) };
    }).sort((a, b) => b.overdue - a.overdue || b.dueToday - a.dueToday || b.queue.length - a.queue.length || a.name.localeCompare(b.name));
  }, [windowItems, today, sortMode]);

  const filteredPeople = useMemo(() => {
    const n = q.trim().toLowerCase();
    return n ? people.filter((p) => p.name.toLowerCase().includes(n) || p.queue.some((i) => String(i.coid).toLowerCase().includes(n))) : people;
  }, [people, q]);

  const isActive = (i) => ['Pending', 'Approved', 'Assigned'].includes(i.status);
  const active = windowItems.filter(isActive);
  const hiddenOld = items.filter((i) => isActive(i) && !windowItems.includes(i)).length;
  const overdueItems = active.filter((i) => i.dueDate && i.dueDate < today).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const dueTodayItems = active.filter((i) => i.dueDate === today);
  const orderedToday = items.filter((i) => i.orderDate === today);   // not limited by the window
  const notAssigned = active.filter((i) => i.status !== 'Assigned');
  const noDue = active.filter((i) => !i.dueDate).length;

  // orders due in the next 5 days (tomorrow .. +5), grouped by day
  const upcomingDays = useMemo(() => {
    const days = [];
    for (let n = 1; n <= 5; n++) {
      const iso = addDays(today, n);
      const list = items.filter((i) => isActive(i) && i.dueDate === iso)
        .sort((a, b) => (a.status === 'Assigned' ? 0 : 1) - (b.status === 'Assigned' ? 0 : 1) || String(a.coid).localeCompare(String(b.coid)));
      days.push({ iso, n, list });
    }
    return days;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, today]);
  const upcomingTotal = upcomingDays.reduce((a, d) => a + d.list.length, 0);
  const lastSync = items.reduce((m, i) => (i.syncedAt && i.syncedAt > m ? i.syncedAt : m), '');
  const stale = lastSync && Date.now() - new Date(lastSync).getTime() > 20 * 60000;

  // TV paging
  const pages = Math.max(1, Math.ceil(filteredPeople.length / PER_PAGE));
  useEffect(() => {
    if (!tv) return undefined;
    const t = setInterval(() => setPage((p) => (p + 1) % pages), ROTATE_MS);
    return () => clearInterval(t);
  }, [tv, pages]);
  const shown = tv ? filteredPeople.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE) : filteredPeople;

  // fullscreen
  const enterTv = () => { setTv(true); setPage(0); try { document.documentElement.requestFullscreen?.(); } catch (e) { /* ignore */ } };
  const exitTv = () => { setTv(false); try { if (document.fullscreenElement) document.exitFullscreen?.(); } catch (e) { /* ignore */ } };
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setTv(false); };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const kpi = (label, value, color) => (
    <div style={{ ...card, minWidth: tv ? 170 : 130, textAlign: 'center' }}>
      <div style={{ fontSize: tv ? 36 : 26, fontWeight: 800, color }}>{value}</div>
      <div style={{ fontSize: tv ? 13 : 11, color: '#94a3b8', textTransform: 'uppercase' }}>{label}</div>
    </div>
  );

  const listPanel = (title, color, list) => (
    <div style={{ ...card, flex: 1, minWidth: 260 }}>
      <div style={{ color, fontWeight: 700, fontSize: tv ? 15 : 13, marginBottom: 6 }}>{title} ({list.length})</div>
      {!list.length && <div style={{ color: '#64748b', fontSize: 12 }}>None 🎉</div>}
      {list.slice(0, tv ? 5 : 8).map((i) => (
        <div key={i.key} style={{ fontSize: tv ? 14 : 12, color: '#e2e8f0', padding: '2px 0', display: 'flex', gap: 8, justifyContent: 'space-between' }}>
          <span><strong>{i.coid}</strong> · {i.item}</span>
          <span style={{ color: '#fef08a' }}>{cleanNames(i.craftsman).join(', ') || <em style={{ color: '#94a3b8' }}>{i.status}</em>}</span>
        </div>
      ))}
      {list.length > (tv ? 5 : 8) && <div style={{ fontSize: 11, color: '#94a3b8' }}>+{list.length - (tv ? 5 : 8)} more</div>}
    </div>
  );

  const body = (
    <div style={{ padding: tv ? 18 : 16, ...(tv ? { height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' } : {}) }}>
      {/* header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
        <h2 style={{ margin: 0, color: gold, fontSize: tv ? 30 : 22 }}>🛠 Workshop Board</h2>
        <span style={{ color: stale ? '#fbbf24' : '#86efac', fontSize: 13 }}>{stale ? '⚠ ' : '● '}synced {ago(lastSync)}</span>
        {error && <span style={{ color: '#fca5a5', fontSize: 12 }}>{error}</span>}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
          {!tv && <input style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 4, color: '#f1f5f9', padding: '6px 10px', fontSize: 12 }} placeholder="Search craftsman / order..." value={q} onChange={(e) => { setQ(e.target.value); }} />}
          <span style={{ color: '#e2e8f0', fontSize: tv ? 22 : 14, fontVariantNumeric: 'tabular-nums' }}>{clock.toLocaleDateString('en-GB')} {clock.toLocaleTimeString('en-GB')}</span>
          <button onClick={tv ? exitTv : enterTv} style={{ padding: '6px 12px', borderRadius: 14, border: '1px solid #d4af37', background: 'rgba(212,175,55,0.2)', color: gold, cursor: 'pointer', fontSize: 12 }}>
            {tv ? '✕ Exit TV' : '📺 TV mode'}
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        {kpi('Overdue items', overdueItems.length, overdueItems.length ? '#f87171' : '#4ade80')}
        {kpi('Due today', dueTodayItems.length, '#fbbf24')}
        {kpi('Next 5 days', upcomingTotal, '#2dd4bf')}
        {kpi('Ordered today', orderedToday.length, '#38bdf8')}
        {kpi('On benches', people.reduce((a, p) => a + p.pieces, 0) + ' pcs', gold)}
        {kpi('Craftsmen working', people.length, '#4ade80')}
        {kpi('Waiting to assign', notAssigned.length, '#a78bfa')}
        {noDue > 0 && kpi('Due date loading', noDue, '#64748b')}
      </div>

      {/* time window */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ fontSize: 12, color: '#94a3b8' }}>Show work due since:</span>
        {WINDOWS.map(([n, l]) => (
          <button key={n} onClick={() => changeWin(n)} style={{
            padding: '4px 10px', borderRadius: 14, fontSize: 12, cursor: 'pointer',
            border: `1px solid ${win === n ? '#d4af37' : 'rgba(255,255,255,0.15)'}`,
            background: win === n ? 'rgba(212,175,55,0.2)' : 'rgba(255,255,255,0.04)', color: win === n ? gold : '#cbd5e1'
          }}>{n ? `last ${l}` : l}</button>
        ))}
        <span style={{ margin: '0 6px', color: '#475569' }}>|</span>
        <span style={{ fontSize: 12, color: '#94a3b8' }}>Queue order:</span>
        {[['due', 'Due date'], ['arrival', 'Arrival (oldest first)']].map(([m, l]) => (
          <button key={m} onClick={() => changeSort(m)} style={{
            padding: '4px 10px', borderRadius: 14, fontSize: 12, cursor: 'pointer',
            border: `1px solid ${sortMode === m ? '#d4af37' : 'rgba(255,255,255,0.15)'}`,
            background: sortMode === m ? 'rgba(212,175,55,0.2)' : 'rgba(255,255,255,0.04)', color: sortMode === m ? gold : '#cbd5e1'
          }}>{l}</button>
        ))}
        {win > 0 && <span style={{ fontSize: 12, color: '#64748b' }}>({cutoff} onward · {hiddenOld} older open items hidden)</span>}
      </div>

      {/* overdue / today lists */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        {listPanel('⏰ OVERDUE', '#f87171', overdueItems)}
        {listPanel('📅 DUE TODAY', '#fbbf24', dueTodayItems)}
        {listPanel('⏳ WAITING TO ASSIGN', '#a78bfa', notAssigned.slice().sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')))}
      </div>


      {/* next 5 days */}
      <div style={{ ...card, marginBottom: 10 }}>
        <div style={{ color: '#2dd4bf', fontWeight: 700, fontSize: tv ? 15 : 13, marginBottom: 8 }}>📆 DUE IN THE NEXT 5 DAYS ({upcomingTotal})</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
          {upcomingDays.map((d) => {
            const dt = new Date(d.iso + 'T00:00:00');
            const label = d.n === 1 ? 'Tomorrow' : dt.toLocaleDateString('en-GB', { weekday: 'short' });
            const max = tv ? 4 : 8;
            return (
              <div key={d.iso} style={{ background: 'rgba(0,0,0,0.22)', borderRadius: 6, padding: 8, border: '1px solid rgba(45,212,191,0.2)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ color: '#e2e8f0', fontWeight: 700, fontSize: tv ? 15 : 13 }}>{label} <span style={{ color: '#94a3b8', fontWeight: 400, fontSize: 11 }}>{d.iso.slice(5)}</span></span>
                  <span style={{ color: '#2dd4bf', fontWeight: 800, fontSize: tv ? 20 : 16 }}>{d.list.length}</span>
                </div>
                {!d.list.length && <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>nothing due</div>}
                {d.list.slice(0, max).map((i) => (
                  <div key={i.key} style={{ fontSize: tv ? 13 : 11, color: '#cbd5e1', marginTop: 4, lineHeight: 1.25 }}>
                    <strong style={{ color: '#f1f5f9' }}>{i.coid}</strong> · {i.item}
                    <div style={{ color: i.status === 'Assigned' ? '#fef08a' : '#a78bfa', fontSize: tv ? 12 : 10 }}>
                      {i.status === 'Assigned' ? (cleanNames(i.craftsman).join(', ') || 'assigned') : `not assigned (${i.status})`}
                    </div>
                  </div>
                ))}
                {d.list.length > max && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>+{d.list.length - max} more</div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* craftsman cards */}
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
        <div style={{ color: '#94a3b8', fontSize: 12 }}>CRAFTSMAN QUEUES · NOW = first due · NEXT = after that</div>
        {tv && pages > 1 && <div style={{ marginLeft: 'auto', color: '#94a3b8', fontSize: 12 }}>page {page + 1} / {pages}</div>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${tv ? 300 : 250}px, 1fr))`, gap: 10, ...(tv ? { flex: 1, overflow: 'hidden', alignContent: 'start' } : {}) }}>
        {!loaded && <div style={{ color: '#94a3b8' }}>Loading...</div>}
        {loaded && !shown.length && <div style={{ color: '#94a3b8' }}>No assigned work found. (sync.js run wenawada balanna.)</div>}
        {shown.map((p) => (
          <div key={p.name} onClick={() => { if (!tv) toggleOpen(p.name); }} style={{ ...card, cursor: tv ? 'default' : 'pointer', borderColor: p.overdue ? 'rgba(248,113,113,0.7)' : card.border }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <div style={{ color: gold, fontWeight: 800, fontSize: tv ? 20 : 16 }}>{p.name}</div>
              <div style={{ marginLeft: 'auto', fontSize: 12, color: '#cbd5e1' }}>{p.queue.length} jobs · {p.pieces} pcs</div>
            </div>
            {p.overdue > 0 && <div style={{ fontSize: 11, color: '#f87171' }}>⏰ {p.overdue} overdue</div>}
            <Job it={p.queue[0]} label="NOW" color="#4ade80" today={today} big={tv} />
            <Job it={p.queue[1]} label="NEXT" color="#38bdf8" today={today} big={tv} />
            {p.queue.length > 2 && !open[p.name] && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 6 }}>+{p.queue.length - 2} more in queue{tv ? '' : ' (click to view all)'}</div>}
            {open[p.name] && !tv && (
              <div style={{ marginTop: 8, borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: 6, maxHeight: 340, overflowY: 'auto' }}>
                <div style={{ fontSize: 10, color: '#94a3b8', letterSpacing: 1, marginBottom: 4 }}>FULL QUEUE ({sortMode === 'arrival' ? 'arrival order' : 'due date order'}) · click to close</div>
                {p.queue.map((it, idx) => (
                  <div key={it.key} style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '3px 0', borderBottom: '1px dashed rgba(255,255,255,0.06)' }}>
                    <span style={{ width: 18, fontSize: 11, color: idx === 0 ? '#4ade80' : idx === 1 ? '#38bdf8' : '#64748b', textAlign: 'right' }}>{idx + 1}</span>
                    <span style={{ flex: 1, fontSize: 12, color: '#e2e8f0' }}><strong>{it.coid}</strong> · {it.item}</span>
                    <DueBadge due={it.dueDate} today={today} />
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  if (tv) {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'radial-gradient(circle at top, #0f172a, #020617)', color: '#e2e8f0', overflow: 'hidden' }}>
        {body}
      </div>
    );
  }
  return body;
}
