import React from 'react';
import { Bot, FolderGit2, Loader2, PanelLeft, PanelRight, Search, ShieldCheck } from 'lucide-react';

/**
 * VS Code-style bottom status bar (v1.4.0): model · mode · permission ·
 * workspace · live run state — always visible, one click to switch.
 */
export default function StatusBar({
  settings,
  workspaceDir,
  isRunning,
  runStatus,
  sidebarOpen,
  auxOpen,
  onToggleSidebar,
  onToggleAux,
  onTogglePermission,
  onCycleMode,
  onOpenPalette,
}) {
  const wsName = String(workspaceDir || './sample-workspace').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || workspaceDir;
  const agentLabel =
    settings.activeAgent && settings.activeAgent !== 'builtin'
      ? `CLI: ${settings.activeAgent}`
      : settings.provider === 'demo'
        ? 'Local Demo'
        : `${settings.provider} · ${settings.model}`;

  return (
    <footer className="status-bar" aria-label="Status bar">
      <button type="button" className="status-item" onClick={onToggleSidebar} title="Toggle explorer (Ctrl+B)">
        <PanelLeft size={12} /> {sidebarOpen ? 'Projects' : 'Show projects'}
      </button>
      <span className="status-item" title={agentLabel}>
        <Bot size={12} /> {agentLabel}
      </span>
      <button type="button" className="status-item" onClick={onCycleMode} title="Cycle agent mode (Code/Plan/Debug/Review/Ask)">
        Mode: <strong>{settings.activeMode || 'code'}</strong>
      </button>
      <button
        type="button"
        className="status-item"
        onClick={onTogglePermission}
        title="Toggle permission mode (Ask / Full Auto)"
      >
        <ShieldCheck size={12} /> {settings.permissionMode === 'ask' ? 'Ask before writes' : 'Full Auto'}
      </button>
      <span className="status-item mono" title={workspaceDir} style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>
        <FolderGit2 size={12} /> {wsName}
      </span>
      {isRunning ? (
        <span className="status-item accent">
          <Loader2 size={12} className="spin" /> {runStatus || 'Working…'}
        </span>
      ) : (
        <span className="status-item">
          <span className="status-dot-live" style={{ background: 'var(--success)', boxShadow: 'none' }} /> Ready
        </span>
      )}
      <div className="status-spacer" />
      <button type="button" className="status-item" onClick={onToggleAux} title="Toggle auxiliary pane (Ctrl+J)">
        <PanelRight size={12} /> {auxOpen ? 'Inspector' : 'Show inspector'}
      </button>
      <button type="button" className="status-item" onClick={onOpenPalette} title="Command palette (Ctrl+K)">
        <Search size={12} /> <span className="kbd">Ctrl+K</span>
      </button>
    </footer>
  );
}
