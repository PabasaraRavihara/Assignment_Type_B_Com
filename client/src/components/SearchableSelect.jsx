import React, { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Dropdown you can open and pick from, OR type into to search.
 * options: [{ value, label, search? }]
 */
export default function SearchableSelect({ options = [], value, onChange, placeholder = 'Search...', emptyText = 'No match found' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef(null);
  const listRef = useRef(null);

  const selected = options.find(o => String(o.value) === String(value));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(o => `${o.label} ${o.search || ''}`.toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    const onDocDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  useEffect(() => { setHighlight(0); }, [query, open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.children[highlight];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [highlight, open]);

  const choose = (opt) => {
    if (!opt) return;
    onChange(opt.value);
    setOpen(false);
    setQuery('');
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setHighlight(h => Math.min(h + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight(h => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        choose(filtered[highlight]);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    } else if (e.key === 'Tab') {
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <input
        type="text"
        value={open ? query : (selected ? selected.label : '')}
        placeholder={open ? (selected ? selected.label : placeholder) : placeholder}
        onChange={(e) => { setQuery(e.target.value); if (!open) setOpen(true); }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        autoComplete="off"
        style={{ width: '100%', paddingRight: '28px', textOverflow: 'ellipsis' }}
      />
      <span
        onMouseDown={(e) => { e.preventDefault(); setOpen(o => !o); }}
        style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', fontSize: '11px', color: '#94a3b8', cursor: 'pointer', userSelect: 'none' }}
      >
        ▾
      </span>

      {open && (
        <div
          ref={listRef}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 'calc(100% + 4px)',
            zIndex: 60,
            maxHeight: '260px',
            overflowY: 'auto',
            background: '#0f172a',
            border: '1px solid rgba(212, 175, 55, 0.55)',
            borderRadius: '8px',
            boxShadow: '0 12px 30px rgba(0, 0, 0, 0.6)'
          }}
        >
          {filtered.length === 0 && (
            <div style={{ padding: '10px 12px', fontSize: '12.5px', color: '#94a3b8' }}>{emptyText}</div>
          )}
          {filtered.map((o, i) => {
            const isSelected = String(o.value) === String(value);
            return (
              <div
                key={o.value}
                onMouseDown={(e) => { e.preventDefault(); choose(o); }}
                onMouseEnter={() => setHighlight(i)}
                style={{
                  padding: '8px 12px',
                  fontSize: '13px',
                  cursor: 'pointer',
                  color: isSelected ? '#fef08a' : '#e2e8f0',
                  fontWeight: isSelected ? 800 : 500,
                  background: i === highlight ? 'rgba(212, 175, 55, 0.18)' : 'transparent'
                }}
              >
                {o.label}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
