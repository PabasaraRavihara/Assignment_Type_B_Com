import React, { useState } from 'react';

const overlay = {
  position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 10000,
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16
};
const panel = {
  background: '#0f172a', border: '1px solid rgba(212,175,55,0.4)', borderRadius: 12,
  width: '100%', maxWidth: 720, maxHeight: 'calc(100vh - 60px)', overflowY: 'auto', padding: 20, color: '#e2e8f0'
};
const btn = (primary) => ({
  background: primary ? '#d4af37' : 'transparent', color: primary ? '#1a1a1a' : '#cbd5e1',
  border: primary ? 0 : '1px solid #475569', borderRadius: 6, padding: '8px 16px', fontWeight: 700, cursor: 'pointer'
});

const light = (r) => {
  if (!r.dueDate) return { dot: '⚪', color: '#94a3b8', text: 'no due date' };
  if (r.lateDays > 0) return { dot: '🔴', color: '#f87171', text: `${r.lateDays}d late` };
  if (r.eta === r.dueDate) return { dot: '🟡', color: '#fbbf24', text: 'on due date (no buffer)' };
  return { dot: '🟢', color: '#4ade80', text: 'on time' };
};

/**
 * What-if preview for Smart Insert.
 * props: preview (from previewSmartInsert), workOrder, onConfirm(option), onFifo(), onCancel()
 */
export default function SmartInsertModal({ preview, workOrder, onConfirm, onFifo, onCancel }) {
  const rec = preview.recommended;
  const [selected, setSelected] = useState(rec ? rec.position : preview.options[0]?.position);
  const option = preview.options.find(o => o.position === selected) || preview.options[0];

  return (
    <div style={overlay} onClick={onCancel}>
      <div style={panel} onClick={e => e.stopPropagation()}>
        <h3 style={{ marginTop: 0, color: '#fef08a' }}>Smart Insert · {workOrder}</h3>
        <p style={{ fontSize: 13, color: '#94a3b8', marginTop: 0 }}>
          Pick where this order goes in the bench queue. The running order is never interrupted.
        </p>

        {!preview.anyFeasible && (
          <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid #ef4444', borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 }}>
            ⚠️ No position on this bench keeps every order on time. Consider another craftsman
            (see the Bench Radar for benches with a free window), or continue knowing something will be late.
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          {preview.options.map(o => (
            <button
              key={o.position}
              onClick={() => setSelected(o.position)}
              style={{
                ...btn(o.position === selected),
                fontSize: 12,
                borderColor: o.ok ? '#22c55e' : '#ef4444'
              }}
            >
              {o.ok ? '🟢' : '🔴'} {o.label}{rec && o.position === rec.position ? ' ★' : ''}
            </button>
          ))}
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ color: '#94a3b8', textAlign: 'left' }}>
              <th style={{ padding: '4px 6px' }}>#</th>
              <th style={{ padding: '4px 6px' }}>Order</th>
              <th style={{ padding: '4px 6px' }}>ETA</th>
              <th style={{ padding: '4px 6px' }}>Due</th>
              <th style={{ padding: '4px 6px' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {option.rows.map((r, i) => {
              const l = light(r);
              return (
                <tr key={r.id} style={{ background: r.isNew ? 'rgba(212,175,55,0.15)' : 'transparent', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                  <td style={{ padding: '6px' }}>{i + 1}</td>
                  <td style={{ padding: '6px', fontWeight: r.isNew ? 700 : 400, color: r.isNew ? '#fef08a' : '#e2e8f0' }}>
                    {r.workOrder}{r.isNew ? ' (new)' : ''}
                  </td>
                  <td style={{ padding: '6px' }}>
                    {r.eta}
                    {r.moved && <span style={{ color: '#fbbf24', fontSize: 11 }}> (was {r.etaBefore})</span>}
                  </td>
                  <td style={{ padding: '6px' }}>{r.dueDate || '—'}</td>
                  <td style={{ padding: '6px', color: l.color }}>{l.dot} {l.text}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 18 }}>
          <button style={btn(false)} onClick={onCancel}>Cancel</button>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button style={btn(false)} onClick={onFifo}>Add normally (FIFO)</button>
            <button style={btn(true)} onClick={() => onConfirm(option)}>Confirm this position</button>
          </div>
        </div>
      </div>
    </div>
  );
}
