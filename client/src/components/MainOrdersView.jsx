import React, { useEffect, useMemo, useState, useCallback } from 'react';
import api from '../api';

// "Main Orders" tab: live view of orders synced from the main (cloudbuzz) system.
// Data: GET /main-orders/summary and GET /main-orders?status=active (refreshed every 30 s)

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

export default function MainOrdersView() {
  const [summary, setSummary] = useState(null);
  const [orders, setOrders] = useState([]);
  const [dept, setDept] = useState('ALL');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [s, o] = await Promise.all([
        api.get('/main-orders/summary'),
        api.get('/main-orders', { params: { status: 'active' } })
      ]);
      setSummary(s.data);
      setOrders(Array.isArray(o.data) ? o.data : []);
      setError('');
    } catch (e) {
      setError('Main orders data load wenne nehe (server / database / route check karanna).');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const today = todayIso();
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return orders.filter((o) => {
      if (dept !== 'ALL' && !(o.items || []).some((i) => (i.currentDept || '(unassigned)').trim() === dept)) return false;
      if (!needle) return true;
      return [o.orderNo, o.customerOrderId, o.customer, o.itemsText].some((v) => String(v || '').toLowerCase().includes(needle));
    });
  }, [orders, dept, q]);

  const stale = summary?.lastSyncedAt && Date.now() - new Date(summary.lastSyncedAt).getTime() > 15 * 60000;

  return (
    <div style={{ padding: 16 }}>
      <h2 style={{ marginTop: 0, color: '#fef08a' }}>🔄 Main Orders (Live from Main System)</h2>

      {error && <div style={{ ...panel, marginBottom: 12, color: '#fca5a5', borderColor: 'rgba(248,113,113,0.5)' }}>{error}</div>}

      <div style={{ ...panel, marginBottom: 12, display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ color: '#e2e8f0', fontSize: 13 }}><strong>{summary?.totalOrders ?? '–'}</strong> active orders</span>
        <span style={{ color: '#f87171', fontSize: 13 }}>⏰ {summary?.overdueOrders ?? 0} overdue</span>
        <span style={{ color: stale ? '#fbbf24' : '#86efac', fontSize: 13 }}>
          {stale ? '⚠ ' : '● '}Last sync: {ago(summary?.lastSyncedAt)}
        </span>
        <button style={{ ...chip(false), marginLeft: 'auto' }} onClick={load}>↻ Refresh</button>
      </div>

      {/* Department cards */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ ...panel, minWidth: 130, cursor: 'pointer', borderColor: dept === 'ALL' ? '#d4af37' : undefined }} onClick={() => setDept('ALL')}>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>ALL DEPARTMENTS</div>
          <div style={{ fontSize: 22, color: '#fef08a', fontWeight: 700 }}>{summary?.totalOrders ?? 0}</div>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>orders</div>
        </div>
        {(summary?.departments || []).map((d) => (
          <div key={d.department} style={{ ...panel, minWidth: 130, cursor: 'pointer', borderColor: dept === d.department ? '#d4af37' : undefined }} onClick={() => setDept(d.department)}>
            <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase' }}>{d.department}</div>
            <div style={{ fontSize: 22, color: '#fef08a', fontWeight: 700 }}>{d.pieces} <span style={{ fontSize: 12, color: '#cbd5e1' }}>pcs</span></div>
            <div style={{ fontSize: 11, color: '#cbd5e1' }}>{d.orders} orders · {fmtG(d.grams)}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input style={{ ...inp, minWidth: 240 }} placeholder="Search order no / customer / item..." value={q} onChange={(e) => setQ(e.target.value)} />
        {dept !== 'ALL' && <button style={chip(true)} onClick={() => setDept('ALL')}>{dept} ✕</button>}
        <span style={{ fontSize: 12, color: '#94a3b8' }}>{filtered.length} shown</span>
      </div>

      <div style={{ ...panel, padding: 0, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
          <thead>
            <tr>
              <th style={th}>Order</th><th style={th}>Customer</th><th style={th}>Items</th>
              <th style={th}>Now at</th><th style={th}>Due</th><th style={th}>Last move</th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td style={td} colSpan={6}>Loading...</td></tr>}
            {!loading && !filtered.length && <tr><td style={td} colSpan={6}>No orders.</td></tr>}
            {filtered.map((o) => {
              const overdue = o.dueDate && o.dueDate < today;
              const open = openId === o.id;
              return (
                <React.Fragment key={o.id}>
                  <tr style={{ cursor: 'pointer', background: open ? 'rgba(212,175,55,0.08)' : 'transparent' }} onClick={() => setOpenId(open ? null : o.id)}>
                    <td style={td}><strong>{o.customerOrderId || o.orderNo}</strong><div style={{ fontSize: 11, color: '#94a3b8' }}>{o.orderNo}</div></td>
                    <td style={td}>{o.customer}</td>
                    <td style={td}>
                      {(o.items || []).map((i) => (
                        <div key={i.orderItemId}>{i.name} ×{i.qty}{i.weightG ? <span style={{ color: '#94a3b8' }}> · {fmtG(i.weightG)}</span> : null}{i.complexity ? <span style={{ color: '#94a3b8' }}> · {i.complexity}</span> : null}</div>
                      ))}
                    </td>
                    <td style={td}>
                      {(o.items || []).map((i) => (
                        <div key={i.orderItemId} style={{ color: '#fef08a' }}>{i.currentDept || '—'}</div>
                      ))}
                    </td>
                    <td style={{ ...td, color: overdue ? '#f87171' : '#e2e8f0', whiteSpace: 'nowrap' }}>{o.dueDate || '—'}{overdue ? ' ⏰' : ''}</td>
                    <td style={{ ...td, color: '#94a3b8', whiteSpace: 'nowrap' }}>{o.lastMovementAt ? o.lastMovementAt.slice(5, 16) : '—'}</td>
                  </tr>
                  {open && (
                    <tr>
                      <td style={{ ...td, background: 'rgba(0,0,0,0.25)' }} colSpan={6}>
                        <div style={{ fontSize: 12, color: '#fef08a', marginBottom: 6 }}>Journey</div>
                        {(o.timeline || []).filter((t) => t.type !== 'pending').map((t, idx) => (
                          <div key={idx} style={{ fontSize: 12, color: '#cbd5e1', padding: '2px 0' }}>
                            <span style={{ color: '#94a3b8' }}>{String(t.time || '').slice(5, 16)}</span>
                            {'  '}<strong>{t.dept}</strong> — {t.stage}{t.item ? ` (${t.item})` : ''}
                            {t.receivedWeightG != null ? ` · ${fmtG(t.receivedWeightG)}` : ''}
                          </div>
                        ))}
                      </td>
                    </tr>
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
