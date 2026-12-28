import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  CheckCircle2,
  Circle,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Folder,
  GitCompare,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  ChevronRight,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Square,
  Terminal,
  XCircle,
  X,
} from 'lucide-react';
import { apiJson } from '../lib/api.js';
import { renderSafeMarkdown } from '../lib/markdown.js';
import DiffViewer from './DiffViewer.jsx';
import { summarizeWorkspace } from '../lib/workspace-view.js';
import { isDraftDirty } from '../lib/editor-session.js';

export default function AuxPane({ conversation, editorSession, editorBlocked = false, activeTab, setActiveTab, onToast, mobileOpen, expanded = false, onToggleExpanded, onClose, activityLog = [], runStatus = '' }) {
  const [selectedArtId, setSelectedArtId] = useState(null);
  const [wsFiles, setWsFiles] = useState({ workspace: '', files: [] });
  const [diffInfo, setDiffInfo] = useState({ isGitRepo: false, status: [], diff: '' });
  const [checkpoints, setCheckpoints] = useState([]);

  // Quick Code Viewer / Editor
  const draft = useSyncExternalStore(editorSession.subscribe, editorSession.getSnapshot);
  const { path: openFilePath, content: openFileContent, saving: savingFile, loading: loadingFile, locked: lockedFile } = draft;
  const gutterRef = React.useRef(null);
  const editorRef = React.useRef(null);
  const isDirty = isDraftDirty(draft);
  const editorLocked = editorBlocked || lockedFile;
  const confirmDiscard = () => window.confirm('Discard unsaved changes to this file?');

  // Persistent Shell + History
  const [shellCwd, setShellCwd] = useState('');
  const [cmdInput, setCmdInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [termLogs, setTermLogs] = useState([]);
  const [termBusy, setTermBusy] = useState(false);

  // Background Tasks
  const [bgTasks, setBgTasks] = useState([]);
  const [bgCmd, setBgCmd] = useState('');

  const artifacts = conversation?.artifacts || [];
  const subagents = conversation?.subagents || [];
  const steps = conversation?.steps || [];
  const summary = summarizeWorkspace(conversation, activityLog);
  const tabsRef = React.useRef(null);
  const openOverviewTab = (tab) => {
    // Focus a persistent tab before the overview shortcut is unmounted.
    tabsRef.current?.querySelector(`#workspace-tab-${tab}`)?.focus();
    setActiveTab(tab);
  };

  useEffect(() => {
    if (artifacts.length > 0 && !artifacts.some((a) => a.id === selectedArtId)) {
      setSelectedArtId(artifacts[0].id);
    }
  }, [artifacts, selectedArtId]);

  const loadFiles = async () => {
    try {
      const reqs = [apiJson('/api/workspace/files'), apiJson('/api/workspace/diff')];
      if (conversation?.id) reqs.push(apiJson(`/api/conversations/${conversation.id}/checkpoints`));
      const [f, d, cp] = await Promise.all(reqs);
      setWsFiles(f);
      setDiffInfo(d);
      if (cp) setCheckpoints(cp.checkpoints || []);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const loadShellState = async () => {
    try {
      const st = await apiJson('/api/workspace/terminal/state');
      setShellCwd(st.cwd || st.workspace || '');
    } catch {
      // ignore
    }
  };

  const loadBgTasks = async () => {
    try {
      const data = await apiJson('/api/tasks');
      setBgTasks(data.tasks || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (activeTab === 'files') loadFiles();
    else if (activeTab === 'terminal') loadShellState();
    else if (activeTab === 'tasks') loadBgTasks();
  }, [activeTab, conversation?.id]);

  // Poll background tasks gently while Tasks tab is open & something is running
  useEffect(() => {
    if (activeTab !== 'tasks' || !bgTasks.some((t) => t.status === 'running')) return undefined;
    const id = setInterval(loadBgTasks, 2000);
    return () => clearInterval(id);
  }, [activeTab, bgTasks]);

  const openFile = async (relPath) => {
    if (editorBlocked || editorSession.getSnapshot().locked || editorSession.getSnapshot().saving) { onToast?.('Wait for the current editor operation.'); return; }
    const ticket = editorSession.beginOpen(relPath, confirmDiscard);
    if (ticket === null) return;
    try {
      const res = await apiJson(`/api/workspace/file?path=${encodeURIComponent(relPath)}`);
      editorSession.finishOpen(ticket, res);
    } catch (err) {
      if (editorSession.failOpen(ticket)) onToast?.(err.message);
    }
  };

  const closeFile = () => {
    if (editorBlocked || editorSession.getSnapshot().locked || editorSession.getSnapshot().saving) { onToast?.('Wait for the current editor operation.'); return; }
    editorSession.close(confirmDiscard);
  };

  const saveFile = async () => {
    const current = editorSession.getSnapshot();
    if (editorBlocked || current.locked || current.loading || current.saving) {
      onToast?.('Wait for the current editor operation.');
      return;
    }
    const ticket = editorSession.beginSave();
    if (!ticket) return;
    try {
      const res = await apiJson('/api/workspace/file', {
        method: 'PUT',
        body: JSON.stringify({ path: ticket.path, content: ticket.content, conversationId: conversation?.id }),
      });
      editorSession.finishSave(ticket, true);
      onToast?.(`Saved ${ticket.path} (+${res.added || 0}/-${res.removed || 0})`);
      loadFiles();
    } catch (err) {
      editorSession.finishSave(ticket, false);
      onToast?.(err.message);
    }
  };

  const handleEditorKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveFile();
    } else if (e.key === 'Tab' && !editorLocked && !loadingFile && !savingFile) {
      e.preventDefault();
      const ta = editorRef.current;
      if (!ta) return;
      const { selectionStart: s, selectionEnd: en } = ta;
      const next = openFileContent.slice(0, s) + '  ' + openFileContent.slice(en);
      if (!editorSession.edit(next)) return;
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = s + 2;
      });
    }
  };

  const lineNumbers = openFileContent.split('\n').map((_, i) => i + 1).join('\n');

  const handleRestoreCheckpoint = async (cpId) => {
    if (!conversation?.id || editorBlocked) return;
    const current = editorSession.getSnapshot();
    if (current.loading || current.saving || current.locked) { onToast?.('Wait for the current file request.'); return; }
    const checkpoint = checkpoints.find(cp => cp.id === cpId);
    if (!checkpoint) return;
    const isOpenFile = checkpoint.path === current.path;
    const editorLease = editorSession.beginExclusive({ requireClean: isOpenFile, confirmDiscard });
    if (!editorLease) return;
    try {
      const res = await apiJson(`/api/conversations/${conversation.id}/checkpoints/${cpId}/restore`, {
        method: 'POST',
      });
      onToast?.(`Undo: ${res.path} (${res.action})`);
      loadFiles();
      if (isOpenFile) {
        try {
          const file = await apiJson(`/api/workspace/file?path=${encodeURIComponent(res.path)}`);
          editorSession.finishExclusive(editorLease, { file });
        } catch {
          // Undo may have removed a newly created file. Do not keep stale contents.
          editorSession.finishExclusive(editorLease, { clear: true });
        }
      }
    } catch (err) {
      onToast?.(err.message);
    } finally { editorSession.finishExclusive(editorLease); }
  };

  const runTerminal = async (e, overrideCmd) => {
    e?.preventDefault();
    const cmd = (overrideCmd ?? cmdInput).trim();
    if (!cmd || termBusy) return;
    setTermBusy(true);
    setCmdHistory((prev) => [cmd, ...prev.filter((c) => c !== cmd)].slice(0, 40));
    setHistoryIdx(-1);
    try {
      const res = await apiJson('/api/workspace/terminal', {
        method: 'POST',
        body: JSON.stringify({ command: cmd }),
      });
      if (res.cwd) setShellCwd(res.cwd);
      setTermLogs((prev) => [res, ...prev].slice(0, 25));
      if (!overrideCmd) setCmdInput('');
    } catch (err) {
      setTermLogs((prev) => [{ command: cmd, stderr: err.message, exitCode: 1 }, ...prev]);
    } finally {
      setTermBusy(false);
    }
  };

  const handleShellKeyDown = (e) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const next = Math.min(cmdHistory.length - 1, historyIdx + 1);
      setHistoryIdx(next);
      setCmdInput(cmdHistory[next] || '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.max(-1, historyIdx - 1);
      setHistoryIdx(next);
      setCmdInput(next === -1 ? '' : cmdHistory[next] || '');
    }
  };

  const handleStartBgTask = async (e) => {
    e.preventDefault();
    if (!bgCmd.trim()) return;
    try {
      await apiJson('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({ command: bgCmd.trim() }),
      });
      setBgCmd('');
      await loadBgTasks();
      onToast?.('Background task started');
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleKillBgTask = async (id) => {
    try {
      await apiJson(`/api/tasks/${id}/kill`, { method: 'POST' });
      await loadBgTasks();
      onToast?.(`Stopped task ${id}`);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const activeArt = artifacts.find((a) => a.id === selectedArtId) || artifacts[0];

  const downloadArtifact = (art) => {
    const blob = new Blob([art.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = art.filename || 'artifact.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside id="workspace-inspector" aria-label="Workspace inspector" className={`aux-pane ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="aux-heading">
        <div className="inspector-heading"><span>Workspace</span><small>Inspect &amp; review</small></div>
        <div className="inspector-actions">
          <button type="button" className="icon-btn inspector-expand" aria-pressed={expanded}
            aria-label={expanded ? 'Restore compact inspector' : 'Expand inspector'}
            title={expanded ? 'Restore compact inspector' : 'Expand inspector'} onClick={onToggleExpanded}>
            {expanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
          </button>
          <button type="button" className="icon-btn inspector-close" aria-label="Close inspector" title="Close inspector" onClick={onClose}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="aux-tabs" ref={tabsRef} role="tablist" aria-label="Workspace panels" onKeyDown={(event) => {
        const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
        const current = tabs.indexOf(event.target);
        if (current < 0) return;
        let next;
        if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault();
        tabs[next].focus();
        tabs[next].click();
      }}>
        {[
          ['overview', LayoutGrid, 'Overview'],
          ['artifacts', Layers, `Artifacts${artifacts.length ? ` (${artifacts.length})` : ''}`],
          ['files', GitCompare, 'Review & files'],
          ['activity', Activity, `Activity${activityLog.length ? ` (${activityLog.length})` : ''}`],
          ['subagents', Cpu, `Subagents${subagents.length ? ` (${subagents.length})` : ''}`],
          ['tasks', ListChecks, 'Mission'],
          ['terminal', Terminal, 'Terminal'],
        ].map(([tab, Icon, label]) => (
          <button key={tab} type="button" id={`workspace-tab-${tab}`} role="tab" aria-selected={activeTab === tab}
            aria-controls="workspace-panel" tabIndex={activeTab === tab ? 0 : -1}
            className={`aux-tab ${activeTab === tab ? 'active' : ''}`} onClick={() => setActiveTab(tab)}>
            <Icon size={13} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      <div className="aux-content" id="workspace-panel" role="tabpanel" aria-labelledby={`workspace-tab-${activeTab}`} tabIndex={0}>
        {activeTab === 'overview' && (
          <div className="studio-overview">
            <section className="overview-card" aria-label="Mission overview">
              <div className="overview-card-header"><ListChecks size={17} /><h3>Mission progress</h3><span>{summary.done}/{summary.total}</span></div>
              {summary.total > 0 && (
                <div className="mission-progress" role="progressbar" aria-label="Mission steps completed" aria-valuenow={summary.done} aria-valuemax={summary.total}>
                  <div style={{ width: `${Math.round(summary.done / summary.total * 100)}%` }} />
                </div>
              )}
              <p>{summary.total ? `${summary.total - summary.done} checklist items remaining` : 'A checklist appears when the agent records a plan.'}</p>
              <button type="button" className="overview-link" onClick={() => openOverviewTab('tasks')}>View mission <ChevronRight size={15} /></button>
            </section>
            <section className="overview-card" aria-label="Workspace tools">
              <div className="overview-card-header"><LayoutGrid size={17} /><h3>Workspace tools</h3></div>
              {[
                ['files', GitCompare, 'Review & files', 'Inspect changes and workspace files'],
                ['terminal', Terminal, 'Terminal', 'Open the workspace shell'],
                ['activity', Activity, 'Activity', `${summary.active} active entries`],
                ['artifacts', Layers, 'Artifacts', `${summary.artifacts} created`],
                ['subagents', Cpu, 'Subagents', `${summary.subagents} in this conversation`],
              ].map(([tab, Icon, label, detail]) => (
                <button key={tab} type="button" className="overview-tool" onClick={() => openOverviewTab(tab)}>
                  <Icon size={17} aria-hidden="true" /><span><strong>{label}</strong><small>{detail}</small></span><ChevronRight size={15} aria-hidden="true" />
                </button>
              ))}
            </section>
            <section className="overview-card" aria-label="Recent activity">
              <div className="overview-card-header"><Activity size={17} /><h3>Recent activity</h3></div>
              {summary.recent.length ? summary.recent.map(entry => <div key={entry.id} className="overview-activity"><span>{entry.label}</span><span className={`overview-status ${entry.status}`}>{entry.status}</span></div>) : <p>No activity in this session yet.</p>}
              <button type="button" className="overview-link" onClick={() => openOverviewTab('activity')}>Open activity timeline <ChevronRight size={15} /></button>
            </section>
          </div>
        )}
        {activeTab === 'artifacts' && (
          <>
            {artifacts.length === 0 ? (
              <div className="empty-mini">
                No artifacts yet. Ask the agent to create a report or HTML preview artifact.
              </div>
            ) : (
              <>
                <div className="row-gap">
                  {artifacts.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      className={`pill pill-btn ${activeArt?.id === art.id ? 'accent' : ''}`}
                      onClick={() => setSelectedArtId(art.id)}
                    >
                      {art.title}
                    </button>
                  ))}
                </div>
                {activeArt && (
                  <div className="panel-card" style={{ padding: 12 }}>
                    <div className="panel-card-head">
                      <h3 style={{ fontSize: 13 }}>{activeArt.title}</h3>
                      <div className="row-gap" style={{ gap: 4 }}>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Copy content"
                          onClick={() => {
                            navigator.clipboard.writeText(activeArt.content);
                            onToast?.('Artifact copied');
                          }}
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Download"
                          onClick={() => downloadArtifact(activeArt)}
                        >
                          <Download size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {activeArt.filename}
                    </div>
                    {activeArt.type === 'html' ? (
                      <iframe
                        title={activeArt.title}
                        className="artifact-frame"
                        sandbox="allow-scripts"
                        srcDoc={activeArt.content}
                      />
                    ) : (
                      <div
                        className="prose"
                        style={{ fontSize: 12.5, maxHeight: 420, overflowY: 'auto' }}
                        dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(activeArt.content) }}
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {activeTab === 'files' && (
          <>
            <div className="panel-card-head">
              <span
                className="mono"
                style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}
                title={wsFiles.workspace}
              >
                {wsFiles.workspace || 'Workspace'}
              </span>
              <button type="button" className="icon-btn" onClick={loadFiles} title="Refresh">
                <RefreshCw size={13} />
              </button>
            </div>

            {checkpoints.length > 0 && (
              <div className="panel-card" style={{ padding: 10 }}>
                <strong style={{ fontSize: 12 }}>Checkpoints &amp; Undo</strong>
                {checkpoints.slice(0, 6).map((cp) => (
                  <div key={cp.id} className="file-row" style={{ justifyContent: 'space-between' }}>
                    <span className="mono" style={{ fontSize: 11, opacity: cp.restored ? 0.55 : 1 }}>
                      {cp.path} ({cp.action})
                    </span>
                    {cp.restored ? (
                      <span className="pill" style={{ fontSize: 10 }}>Reverted</span>
                    ) : (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 7px', fontSize: 11 }}
                        disabled={editorLocked || loadingFile || savingFile}
                        onClick={() => handleRestoreCheckpoint(cp.id)}
                      >
                        Undo
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {openFilePath && (
              <div className="panel-card" style={{ padding: 10, gap: 6 }} aria-busy={loadingFile || savingFile || editorLocked}>
                <div className="panel-card-head">
                  <span className="mono" style={{ fontSize: 11.5, fontWeight: 600 }} title={isDirty ? 'Unsaved draft retained in this workspace until saved or discarded (Ctrl+S to save)' : 'Saved'}>
                    {openFilePath}
                    {isDirty && <span className="pill warning" style={{ marginLeft: 5 }}>Unsaved draft</span>}
                  </span>
                  <div className="row-gap" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="btn-primary auto"
                      style={{ padding: '3px 8px', fontSize: 11.5 }}
                      disabled={editorLocked || savingFile || loadingFile || !isDirty}
                      onClick={saveFile}
                    >
                      <Save size={11} /> Save
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '3px 8px', fontSize: 11.5 }}
                      disabled={editorLocked || savingFile}
                      onClick={closeFile}
                    >
                      Close
                    </button>
                  </div>
                </div>
                <div className="editor-wrap">
                  <div className="editor-gutter" ref={gutterRef} aria-hidden="true">
                    {lineNumbers}
                  </div>
                  <textarea
                    ref={editorRef}
                    className="editor-box"
                    value={openFileContent}
                    aria-label={`Editing ${openFilePath}`}
                    readOnly={editorLocked || loadingFile || savingFile}
                    onChange={(e) => { if (!editorBlocked) editorSession.edit(e.target.value); }}
                    onKeyDown={handleEditorKeyDown}
                    onScroll={(e) => {
                      if (gutterRef.current) gutterRef.current.scrollTop = e.target.scrollTop;
                    }}
                    spellCheck={false}
                  />
                </div>
              </div>
            )}

            <div className="panel-card" style={{ padding: 6, gap: 2 }}>
              {wsFiles.files.length === 0 ? (
                <div className="empty-mini">Workspace is empty</div>
              ) : (
                wsFiles.files.map((f) =>
                  f.type === 'dir' ? (
                    <div key={f.path} className="file-row">
                      <Folder size={13} color="var(--accent)" />
                      <span>{f.path}</span>
                    </div>
                  ) : (
                    <button
                      key={f.path}
                      type="button"
                      className={`file-row file-row-btn ${openFilePath === f.path ? 'active' : ''}`}
                      disabled={editorLocked || savingFile}
                      onClick={() => openFile(f.path)}
                    >
                      <FileCode2 size={13} color="var(--text-muted)" />
                      <span>{f.path}</span>
                    </button>
                  )
                )
              )}
            </div>

            {diffInfo.isGitRepo && diffInfo.status.length > 0 && (
              <div className="panel-card" style={{ padding: 10 }}>
                <strong style={{ fontSize: 12 }}>Git Status</strong>
                {diffInfo.status.map((s) => (
                  <div key={s.path} className="file-row">
                    <span className="pill warning">{s.code}</span>
                    <span>{s.path}</span>
                  </div>
                ))}
              </div>
            )}

            {diffInfo.diff && <DiffViewer diff={diffInfo.diff} />}
          </>
        )}

        {activeTab === 'activity' && (
          <>
            <strong style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Agent Activity {runStatus && <span style={{ color: 'var(--accent)' }}>· {runStatus}</span>}
            </strong>
            {activityLog.length === 0 ? (
              <div className="empty-mini" style={{ padding: '16px 10px' }}>
                Live agent activity (thinking steps, tools, hooks, checkpoints, artifacts) appears here during a run.
              </div>
            ) : (
              <div className="timeline">
                {[...activityLog].reverse().map((a) => (
                  <div key={a.id} className="timeline-row">
                    {a.status === 'running' || a.status === 'awaiting' ? (
                      <Loader2 size={13} className="spin" color="var(--accent)" style={{ marginTop: 2, flexShrink: 0 }} />
                    ) : a.status === 'error' ? (
                      <XCircle size={13} color="var(--danger)" style={{ marginTop: 2, flexShrink: 0 }} />
                    ) : a.status === 'done' ? (
                      <CheckCircle2 size={13} color="var(--success)" style={{ marginTop: 2, flexShrink: 0 }} />
                    ) : (
                      <Circle size={13} color="var(--accent-gold)" style={{ marginTop: 2, flexShrink: 0 }} />
                    )}
                    <span>
                      <span className="timeline-label">{a.label}</span>
                      {a.kind !== 'step' && a.kind !== 'status' && (a.status === 'stopped' || a.status === 'incomplete') ? (
                        <span className="timeline-detail" style={{ color: 'var(--warning)' }}> · {a.status}</span>
                      ) : null}
                      {a.detail && <div className="timeline-detail mono">{a.detail}</div>}
                    </span>
                    <span className="timeline-time">{new Date(a.ts).toLocaleTimeString([], { hour12: false })}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'subagents' && (
          <>
            {subagents.length === 0 ? (
              <div className="empty-mini">
                No subagents spawned in this conversation yet. Ask the agent to delegate a research or audit subtask.
              </div>
            ) : (
              subagents.map((s) => (
                <div key={s.id} className="panel-card" style={{ padding: 12 }}>
                  <div className="panel-card-head">
                    <h3 style={{ fontSize: 13 }}>{s.role}</h3>
                    <span className={`pill ${s.status === 'completed' ? 'success' : 'accent'}`}>
                      {s.status}
                    </span>
                  </div>
                  <p style={{ fontSize: 12 }}>{s.task}</p>
                  {s.summary && (
                    <div className="collapse-body" style={{ fontFamily: 'var(--font-sans)', fontSize: 12 }}>
                      {s.summary}
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'tasks' && (
          <>
            <strong style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Mission Control — Agent Checklist</strong>
            {steps.length > 0 && (
              <div>
                <div className="mission-progress" role="progressbar" aria-valuenow={steps.filter((s) => s.status === 'done').length} aria-valuemax={steps.length}>
                  <div style={{ width: `${Math.round((steps.filter((s) => s.status === 'done').length / steps.length) * 100)}%` }} />
                </div>
                <div className="timeline-detail" style={{ marginTop: 4 }}>
                  {steps.filter((s) => s.status === 'done').length}/{steps.length} steps done
                  {artifacts.length > 0 && ` · ${artifacts.length} artifact${artifacts.length > 1 ? 's' : ''}`}
                </div>
              </div>
            )}
            {steps.length === 0 ? (
              <div className="empty-mini" style={{ padding: '16px 10px' }}>
                Task steps appear here during multi-step runs.
              </div>
            ) : (
              steps.map((st, idx) => (
                <div key={`${st.title}-${idx}`} className="step-row">
                  {st.status === 'done' ? (
                    <CheckCircle2 size={15} color="var(--success)" />
                  ) : st.status === 'in_progress' ? (
                    <Loader2 size={15} className="spin" color="var(--accent)" />
                  ) : st.status === 'failed' ? (
                    <XCircle size={15} color="var(--danger)" />
                  ) : (
                    <Circle size={15} color="var(--text-muted)" />
                  )}
                  <span style={{ opacity: st.status === 'done' ? 0.7 : 1 }}>{st.title}</span>
                </div>
              ))
            )}

            <div className="panel-card-head" style={{ marginTop: 8 }}>
              <strong style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Background Processes ({bgTasks.length})
              </strong>
              <button type="button" className="icon-btn" onClick={loadBgTasks} title="Refresh">
                <RefreshCw size={12} />
              </button>
            </div>
            <form onSubmit={handleStartBgTask} className="row-gap" style={{ flexWrap: 'nowrap' }}>
              <input
                className="input mono"
                style={{ fontSize: 11.5 }}
                placeholder="npm run dev, node server.js..."
                value={bgCmd}
                onChange={(e) => setBgCmd(e.target.value)}
              />
              <button type="submit" className="btn-primary auto" style={{ padding: '6px 9px' }}>
                <Play size={12} />
              </button>
            </form>
            {bgTasks.map((t) => (
              <div key={t.id} className="task-card">
                <div className="panel-card-head">
                  <span className="mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                    {t.label}
                  </span>
                  <div className="row-gap" style={{ gap: 4 }}>
                    <span className={`pill ${t.status === 'running' ? 'accent' : t.status === 'completed' ? 'success' : 'danger'}`}>
                      {t.status}
                    </span>
                    {t.status === 'running' && (
                      <button
                        type="button"
                        className="btn-danger"
                        style={{ padding: '2px 6px', fontSize: 11 }}
                        onClick={() => handleKillBgTask(t.id)}
                      >
                        <Square size={10} fill="currentColor" /> Stop
                      </button>
                    )}
                  </div>
                </div>
                {t.output && <div className="task-log">{t.output}</div>}
              </div>
            ))}
          </>
        )}

        {activeTab === 'terminal' && (
          <>
            <div className="panel-card-head">
              <span
                className="mono"
                style={{ fontSize: 11, color: 'var(--accent)', overflow: 'hidden', textOverflow: 'ellipsis' }}
                title={shellCwd}
              >
                {shellCwd || 'Workspace Shell'}
              </span>
              {termLogs.length > 0 && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '2px 7px', fontSize: 11 }}
                  onClick={() => setTermLogs([])}
                >
                  Clear
                </button>
              )}
            </div>

            <div className="row-gap" style={{ gap: 4 }}>
              {['ls', 'node -v', 'git status'].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  className="pill pill-btn mono"
                  style={{ fontSize: 11 }}
                  onClick={() => runTerminal(null, quick)}
                >
                  {quick}
                </button>
              ))}
            </div>

            <form onSubmit={runTerminal} className="row-gap" style={{ flexWrap: 'nowrap' }}>
              <input
                className="input mono"
                style={{ fontSize: 12 }}
                placeholder="cd src, ls, node -v, npm test... (↑/↓ history)"
                value={cmdInput}
                onChange={(e) => setCmdInput(e.target.value)}
                onKeyDown={handleShellKeyDown}
              />
              <button type="submit" className="btn-primary auto" disabled={termBusy}>
                Run
              </button>
            </form>
            <div className="terminal-out">
              {termLogs.length === 0 ? (
                <span style={{ color: 'var(--text-muted)' }}>
                  Persistent workspace shell — supports cd tracking and ↑/↓ command history.
                </span>
              ) : (
                termLogs.map((log, i) => (
                  <div
                    key={i}
                    style={{
                      marginBottom: 14,
                      borderBottom: '1px solid var(--border-subtle)',
                      paddingBottom: 10,
                    }}
                  >
                    <div style={{ color: 'var(--accent)', marginBottom: 4 }}>
                      $ {log.command}{' '}
                      <span style={{ color: log.exitCode === 0 ? 'var(--success)' : 'var(--danger)' }}>
                        (exit {log.exitCode} · {log.durationMs || 0}ms)
                      </span>
                    </div>
                    {log.stdout && <div>{log.stdout}</div>}
                    {log.stderr && <div style={{ color: 'var(--danger)' }}>{log.stderr}</div>}
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
