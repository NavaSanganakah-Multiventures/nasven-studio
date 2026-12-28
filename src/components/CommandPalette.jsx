import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';

/**
 * Ctrl+K command palette — fuzzy-filtered actions across pages,
 * conversations, and slash commands. Vanilla implementation, no new deps.
 * items: [{ id, title, group, hint, run }]
 */
export default function CommandPalette({ open, items = [], onClose }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelected(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q
      ? items.filter(
          (it) =>
            it.title.toLowerCase().includes(q) ||
            (it.hint || '').toLowerCase().includes(q) ||
            (it.group || '').toLowerCase().includes(q)
        )
      : items;
    return base.slice(0, 40);
  }, [items, query]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  if (!open) return null;

  const runItem = (item) => {
    if (!item) return;
    onClose();
    item.run?.();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected((s) => Math.min(filtered.length - 1, s + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected((s) => Math.max(0, s - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(filtered[selected]);
    }
  };

  let lastGroup = null;

  return (
    <div className="palette-overlay" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="palette-panel" onMouseDown={(e) => e.stopPropagation()} onKeyDown={handleKeyDown}>
        <div className="palette-input-row">
          <Search size={16} />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="Type a command, page, or conversation…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search commands"
          />
          <CornerDownLeft size={14} style={{ color: 'var(--text-muted)' }} />
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {filtered.length === 0 && (
            <div className="empty-mini">No matching commands</div>
          )}
          {filtered.map((item, idx) => {
            const showGroup = item.group && item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <React.Fragment key={item.id}>
                {showGroup && <div className="palette-group">{item.group}</div>}
                <button
                  type="button"
                  role="option"
                  aria-selected={idx === selected}
                  className={`palette-item ${idx === selected ? 'selected' : ''}`}
                  onMouseEnter={() => setSelected(idx)}
                  onClick={() => runItem(item)}
                >
                  <span>{item.title}</span>
                  {item.hint && <span className="hint">{item.hint}</span>}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
