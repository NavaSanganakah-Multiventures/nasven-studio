import React from 'react';
import { Keyboard, X } from 'lucide-react';

const SHORTCUTS = [
  ['Ctrl+K', 'Command palette — pages, conversations, commands'],
  ['Ctrl+B', 'Toggle explorer sidebar'],
  ['Ctrl+J', 'Toggle auxiliary pane (Artifacts / Files / Activity)'],
  ['Ctrl+N', 'New conversation'],
  ['Ctrl+O', 'Choose workspace folder (desktop app)'],
  ['?', 'This shortcut help'],
  ['Enter', 'Send message (Shift+Enter for newline)'],
  ['Esc', 'Close menus / palette'],
  ['/', 'Slash commands: /new /undo /agents /plugins /skills /rules /mcp /brand'],
  ['@skill', 'Invoke an installed skill, e.g. @bug-hunter'],
  ['@file/path.js', 'Attach a workspace file’s excerpt to the prompt'],
  ['/undo', 'Revert the latest agent file edit (checkpoint)'],
]

export default function ShortcutHelp({ open, onClose }) {
  if (!open) return null;
  return (
    <div className="palette-overlay" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <div className="palette-panel" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div className="palette-input-row">
          <Keyboard size={16} />
          <strong style={{ color: 'var(--text-primary)', flex: 1 }}>Keyboard shortcuts</strong>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close shortcuts">
            <X size={15} />
          </button>
        </div>
        <div className="palette-list">
          {SHORTCUTS.map(([keys, desc]) => (
            <div key={keys} className="palette-item" style={{ cursor: 'default' }}>
              <span className="kbd">{keys}</span>
              <span className="hint" style={{ maxWidth: '70%', color: 'var(--text-secondary)' }}>{desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
