import React from 'react';

const rowLight = (r) => {
  if (r.lateCount > 0) return { dot: '🔴', color: '#f87171', text: 'something will be late' };
  if (r.tightCount > 0) return { dot: '🟡', color: '#fbbf24', text: 'on time, no buffer' };
  return { dot: '🟢', color: '#4ade80', text: 'all on time' };
};

/** props: reco (from recommendCraftsmen), selectedId, onUse(craftsmanId), onClose() */
export default function CraftsmanRecommendPanel({ reco, selectedId, onUse, onClose }) {
  return (
    <div style={{ marginTop: 8, background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(212,175,55,0.35)', borderRadius: 8, padding: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <strong style={{ color: '#fef08a', fontSize: 12 }}>
          Recommended craftsmen ({reco.examined} checked · {reco.totalOk} keep everything on time)
        </strong>
        <button type="button" onClick={onClose} style={{ background: 'transparent', border: 0, color: '#94a3b8', cursor: 'pointer' }}>✕</button>
      </div>

      {(reco.skippedTier > 0 || reco.skippedLeave > 0) && (
        <div style={{ fontSize: 11, color: '#64748b', marginBottom: 6 }}>
          Skipped: {reco.skippedTier} below the design's skill tier · {reco.skippedLeave} on leave that day
        </div>
      )}

      {reco.results.length === 0 && (
        <div style={{ fontSize: 12, color: '#f87171' }}>No eligible craftsman found for this design and date.</div>
      )}

      {reco.results.map((r, i) => {
        const l = rowLight(r);
        return (
          <div key={r.craftsmanId} style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap',
            padding: '6px 8px', marginTop: 4, borderRadius: 6,
            background: r.craftsmanId === selectedId ? 'rgba(212,175,55,0.18)' : 'rgba(255,255,255,0.04)'
          }}>
            <div style={{ fontSize: 12, color: '#cbd5e1' }}>
              <strong style={{ color: '#d4af37' }}>{i === 0 ? '★ ' : ''}{r.craftsmanId}</strong>{' '}
              {r.craftsmanName} <span style={{ color: '#94a3b8' }}>({r.skillTier})</span>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                {r.openOrders === 0 ? 'Bench is empty' : `${r.openOrders} open · ${r.label}`}
                {' · ETA '}{r.eta}
                {r.bufferDays !== null && ` · ${r.bufferDays >= 0 ? r.bufferDays + 'd buffer' : Math.abs(r.bufferDays) + 'd late'}`}
                {r.shiftedCount > 0 && ` · pushes ${r.shiftedCount} order(s) back`}
              </div>
              <div style={{ fontSize: 11, color: l.color }}>{l.dot} {l.text}</div>
            </div>
            <button
              type="button"
              onClick={() => onUse(r.craftsmanId)}
              style={{ background: '#d4af37', color: '#1a1a1a', border: 0, borderRadius: 4, padding: '4px 10px', fontWeight: 700, cursor: 'pointer' }}
            >
              Use
            </button>
          </div>
        );
      })}
    </div>
  );
}
