import React, { useEffect, useMemo, useState, useCallback } from 'react';
import api from '../api';

// "Main Orders" tab: live view of data synced from the main (cloudbuzz) system.
//  - Orders view:      /main-orders/summary + /main-orders?status=active
//  - Departments view: /main-orders/dept-items?days=N   (Workshop, Casting, CAD ...)
// Auto refresh every 30 s.

const panel = { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(212,175,55,0.22)', borderRadius: 8, padding: 12 };
const chip = (active) => ({
  padding: '5px 10px', borderRadius: 14, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
  border: `1px solid ${active ? '#d4af37' : 'rgba(255,255,255,0.15)'}`,
  background: active ? 'rgba(212,175,55,0.2)' : 'rgba(255,255,255,0.04)',
  color: active ? '#fef08a' : '#cbd5e1'
});
const inp = { background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 4, color: '#f1f5f9', padding: '6px 10px', fontSize: 12 };
const th = { textAlign: 'left', padding: '8px 10px', fontSize: 11, color: '#fef08a', textTransform: 'uppercase', letterSpacing: 0.5, borderBottom: '1px solid rgba(212,175,55,0.25)' };
const td = { padding: '8px 10px', fontSize: 13, color: '#e2e8f0', borderBottom: '1px solid rgba(255,255,255,0.06)', verticalAlign: 'top' };

const ACTIVE_ST = ['Pending', 'Approved', 'Assigned'];
const ST_COLOR = { Pending: '#fbbf24', Approved: '#4ade80', Assigned: '#38bdf8', Completed: '#94a3b8', Rejected: '#f87171' };
const WORKSHOP_NAME = 'workshop';

const todayIso = () => new Date().toISOString().slice(0, 10);
const fmtG = (n) => (Number(n) || 0).toFixed(3).replace(/\.?0+$/, '') + ' g';
const ago = (iso) => {
  if (!iso) return 'never';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.floor(mins / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
};
const qtyOf = (txt) => { const m = String(txt || '').match(/\(x(\d+)\)/i); return m ? parseInt(m[1], 10) : 1; };

export default function MainOrdersView() {
  const [view, setView] = useState('depts');           // 'depts' | 'orders'
  const [summary, setSummary] = useState(null);
  const [orders, setOrders] = useState([]);
  const [deptItems, setDeptItems] = useState([]);
  const [days, setDays] = useState(14);
  const [deptId, setDeptId] = useState('ALL');
  const [stFilter, setStFilter] = useState('ACTIVE');  // ACTIVE | Pending | Approved | Assigned | Completed | Rejected | ALL
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [s, o, d] = await Promise.all([
        api.get('/main-orders/summary'),
        api.get('/main-orders', { params: { status: 'active' } }),
        api.get('/main-orders/dept-items', { params: { days } })
      ]);
      setSummary(s.data);
      setOrders(Array.isArray(o.data) ? o.data : []);
      setDeptItems(Array.isArray(d.data) ? d.data : []);
      setError('');
    } catch (e) {
      setError('Main system data load wenne nehe (server / database / route check karanna).');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const today = todayIso();
  const stale = summary?.lastSyncedAt && Date.now() - new Date(summary.lastSyncedAt).getTime() > 15 * 60000;

  // ---- departments ----
  const depts = useMemo(() => {
    const m = {};
    deptItems.forEach((i) => {
      const d = (m[i.deptId] = m[i.deptId] || { id: i.deptId, name: (i.deptName || i.deptId).trim(), Pending: 0, Approved: 0, Assigned: 0, Completed: 0, Rejected: 0 });
      d[i.status] = (d[i.status] || 0) + 1;
    });
    const list = Object.values(m);
    list.sort((a, b) => (a.name.toLowerCase() === WORKSHOP_NAME ? -1 : b.name.toLowerCase() === WORKSHOP_NAME ? 1 : a.name.localeCompare(b.name)));
    return list;
  }, [deptItems]);

  const matchesSt = (s) => stFilter === 'ALL' ? true : stFilter === 'ACTIVE' ? ACTIVE_ST.includes(s) : s === stFilter;

  const shownItems = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return deptItems.filter((i) => {
      if (deptId !== 'ALL' && i.deptId !== deptId) return false;
      if (!matchesSt(i.status)) return false;
      if (!needle) return true;
      return [i.coid, i.customer, i.item, i.craftsman].some((v) => String(v || '').toLowerCase().includes(needle));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deptItems, deptId, stFilter, q]);

  const craftsmanLoad = useMemo(() => {
    const m = {};
    deptItems.filter((i) => (deptId === 'ALL' || i.deptId === deptId) && i.status === 'Assigned' && i.craftsman && i.craftsman !== '-')
      .forEach((i) => { m[i.craftsman] = (m[i.craftsman] || 0) + qtyOf(i.item); });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [deptItems, deptId]);

  // ---- orders: where is each order now (from active department items) ----
  const nowAt = useMemo(() => {
    const m = {};
    deptItems.filter((i) => ACTIVE_ST.includes(i.status)).forEach((i) => { (m[i.orderId] = m[i.orderId] || []).push(i); });
    return m;
  }, [deptItems]);

  const shownOrders = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return orders.filter((o) => {
      if (deptId !== 'ALL' && !(nowAt[o.id] || []).some((i) => i.deptId === deptId)) return false;
      if (!needle) return true;
      return [o.orderNo, o.customerOrderId, o.customer, o.itemsText].some((v) => String(v || '').toLowerCase().includes(needle));
    });
  }, [orders, deptId, q, nowAt]);

  const header = (
    <>
      <h2 style={{ marginTop: 0, color: '#fef08a' }}>🔄 Main System (Live)</h2>
      {error && <div style={{ ...panel, marginBottom: 12, color: '#fca5a5', borderColor: 'rgba(248,113,113,0.5)' }}>{error}</div>}
      <div style={{ ...panel, marginBottom: 12, display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ color: '#e2e8f0', fontSize: 13 }}><strong>{summary?.totalOrders ?? '–'}</strong> active orders</span>
        <span style={{ color: '#f87171', fontSize: 13 }}>⏰ {summary?.overdueOrders ?? 0} overdue</span>
        <span style={{ color: stale ? '#fbbf24' : '#86efac', fontSize: 13 }}>{stale ? '⚠ ' : '● '}Last sync: {ago(summary?.lastSyncedAt)}</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button style={chip(view === 'depts')} onClick={() => setView('depts')}>Departments</button>
          <button style={chip(view === 'orders')} onClick={() => setView('orders')}>Orders</button>
          <button style={chip(false)} onClick={load}>↻</button>
        </div>
      </div>

      {/* Department cards */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ ...panel, minWidth: 120, cursor: 'pointer', borderColor: deptId === 'ALL' ? '#d4af37' : undefined }} onClick={() => setDeptId('ALL')}>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>ALL</div>
          <div style={{ fontSize: 22, color: '#fef08a', fontWeight: 700 }}>{depts.reduce((a, d) => a + d.Pending + d.Approved + d.Assigned, 0)}</div>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>active items</div>
        </div>
        {depts.map((d) => (
          <div key={d.id} style={{ ...panel, minWidth: 150, cursor: 'pointer', borderColor: deptId === d.id ? '#d4af37' : undefined }} onClick={() => setDeptId(d.id)}>
            <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase' }}>{d.name}</div>
            <div style={{ fontSize: 22, color: '#fef08a', fontWeight: 700 }}>{d.Pending + d.Approved + d.Assigned}</div>
            <div style={{ fontSize: 11, color: '#cbd5e1' }}>
              <span style={{ color: ST_COLOR.Pending }}>{d.Pending} pend</span> · <span style={{ color: ST_COLOR.Approved }}>{d.Approved} appr</span> · <span style={{ color: ST_COLOR.Assigned }}>{d.Assigned} assg</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );

  if (view === 'orders') {
    return (
      <div style={{ padding: 16 }}>
        {header}
        <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <input style={{ ...inp, minWidth: 240 }} placeholder="Search order no / customer / item..." value={q} onChange={(e) => setQ(e.target.value)} />
          {deptId !== 'ALL' && <button style={chip(true)} onClick={() => setDeptId('ALL')}>{depts.find((d) => d.id === deptId)?.name} ✕</button>}
          <span style={{ fontSize: 12, color: '#94a3b8' }}>{shownOrders.length} shown</span>
        </div>
        <div style={{ ...panel, padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
            <thead><tr><th style={th}>Order</th><th style={th}>Customer</th><th style={th}>Items</th><th style={th}>Now at</th><th style={th}>Due</th></tr></thead>
            <tbody>
              {loading && <tr><td style={td} colSpan={5}>Loading...</td></tr>}
              {!loading && !shownOrders.length && <tr><td style={td} colSpan={5}>No orders.</td></tr>}
              {shownOrders.map((o) => {
                const overdue = o.dueDate && o.dueDate < today;
                const open = openId === o.id;
                const here = nowAt[o.id] || [];
                return (
                  <React.Fragment key={o.id}>
                    <tr style={{ cursor: 'pointer', background: open ? 'rgba(212,175,55,0.08)' : 'transparent' }} onClick={() => setOpenId(open ? null : o.id)}>
                      <td style={td}><strong>{o.customerOrderId || o.orderNo}</strong><div style={{ fontSize: 11, color: '#94a3b8' }}>{o.orderNo}</div></td>
                      <td style={td}>{o.customer}</td>
                      <td style={td}>{(o.items || []).map((i) => (<div key={i.orderItemId}>{i.name} ×{i.qty}{i.weightG ? <span style={{ color: '#94a3b8' }}> · {fmtG(i.weightG)}</span> : null}</div>))}</td>
                      <td style={td}>
                        {!here.length && <span style={{ color: '#64748b' }}>— not in a department yet</span>}
                        {here.map((i) => (
                          <div key={i.key}><span style={{ color: '#fef08a' }}>{i.deptName}</span>{i.craftsman && i.craftsman !== '-' ? ` · ${i.craftsman}` : ''} <span style={{ color: ST_COLOR[i.status] || '#cbd5e1', fontSize: 11 }}>({i.status})</span></div>
                        ))}
                      </td>
                      <td style={{ ...td, color: overdue ? '#f87171' : '#e2e8f0', whiteSpace: 'nowrap' }}>{o.dueDate || '—'}{overdue ? ' ⏰' : ''}</td>
                    </tr>
                    {open && (
                      <tr><td style={{ ...td, background: 'rgba(0,0,0,0.25)' }} colSpan={5}>
                        <div style={{ fontSize: 12, color: '#fef08a', marginBottom: 6 }}>Journey</div>
                        {(o.timeline || []).filter((t) => t.type !== 'pending').map((t, idx) => (
                          <div key={idx} style={{ fontSize: 12, color: '#cbd5e1', padding: '2px 0' }}>
                            <span style={{ color: '#94a3b8' }}>{String(t.time || '').slice(5, 16)}</span>{'  '}<strong>{t.dept}</strong> — {t.stage}{t.item ? ` (${t.item})` : ''}
                          </div>
                        ))}
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ---- departments view ----
  const stOptions = [['ACTIVE', 'Active'], ['Pending', 'Pending'], ['Approved', 'Approved'], ['Assigned', 'Assigned'], ['Completed', 'Completed'], ['Rejected', 'Rejected'], ['ALL', 'All']];
  return (
    <div style={{ padding: 16 }}>
      {header}
      <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {stOptions.map(([v, l]) => <button key={v} style={chip(stFilter === v)} onClick={() => setStFilter(v)}>{l}</button>)}
        <span style={{ margin: '0 6px', color: '#475569' }}>|</span>
        {[7, 14, 30, 60].map((n) => <button key={n} style={chip(days === n)} onClick={() => setDays(n)}>{n} days</button>)}
        <input style={{ ...inp, minWidth: 220, marginLeft: 'auto' }} placeholder="Search order / customer / item / craftsman..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {craftsmanLoad.length > 0 && (
        <div style={{ ...panel, marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>ASSIGNED PIECES BY CRAFTSMAN {deptId !== 'ALL' ? `(${depts.find((d) => d.id === deptId)?.name})` : ''}</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {craftsmanLoad.map(([n, c]) => (
              <span key={n} style={{ ...chip(false), cursor: 'pointer' }} onClick={() => setQ(n)}>{n} <strong style={{ color: '#fef08a' }}>{c}</strong></span>
            ))}
          </div>
        </div>
      )}

      <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>{shownItems.length} items (last {days} days)</div>
      <div style={{ ...panel, padding: 0, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
          <thead><tr><th style={th}>Order</th><th style={th}>Date</th><th style={th}>Customer</th><th style={th}>Item</th><th style={th}>Department</th><th style={th}>Craftsman</th><th style={th}>Status</th></tr></thead>
          <tbody>
            {loading && <tr><td style={td} colSpan={7}>Loading...</td></tr>}
            {!loading && !shownItems.length && <tr><td style={td} colSpan={7}>No items. (Worker eka run karala data push karanna ona.)</td></tr>}
            {shownItems.slice(0, 300).map((i) => (
              <tr key={i.key}>
                <td style={td}><strong>{i.coid}</strong></td>
                <td style={{ ...td, whiteSpace: 'nowrap', color: '#94a3b8' }}>{i.orderDate}</td>
                <td style={td}>{i.customer}<div style={{ fontSize: 11, color: '#94a3b8' }}>{i.type}</div></td>
                <td style={td}>{i.item}</td>
                <td style={{ ...td, color: '#fef08a' }}>{i.deptName}</td>
                <td style={td}>{i.craftsman}</td>
                <td style={{ ...td, color: ST_COLOR[i.status] || '#cbd5e1' }}>{i.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shownItems.length > 300 && <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 6 }}>First 300 shown. Use search / filters to narrow.</div>}
    </div>
  );
}
