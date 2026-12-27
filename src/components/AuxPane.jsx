import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Folder,
  GitCompare,
  Layers,
  ListChecks,
  Loader2,
  RefreshCw,
  Terminal,
  XCircle,
} from 'lucide-react';
import { apiJson } from '../lib/api.js';
import { renderSafeMarkdown } from '../lib/markdown.js';

export default function AuxPane({ conversation, activeTab, setActiveTab, onToast, mobileOpen }) {
  const [selectedArtId, setSelectedArtId] = useState(null);
  const [wsFiles, setWsFiles] = useState({ workspace: '', files: [] });
  const [diffInfo, setDiffInfo] = useState({ isGitRepo: false, status: [], diff: '' });
  const [checkpoints, setCheckpoints] = useState([]);
  const [cmdInput, setCmdInput] = useState('');
  const [termLogs, setTermLogs] = useState([]);
  const [termBusy, setTermBusy] = useState(false);

  const artifacts = conversation?.artifacts || [];
  const subagents = conversation?.subagents || [];
  const steps = conversation?.steps || [];

  useEffect(() => {
    if (artifacts.length > 0 && !artifacts.some((a) => a.id === selectedArtId)) {
      setSelectedArtId(artifacts[0].id);
    }
  }, [artifacts, selectedArtId]);

  const loadFiles = async () => {
    try {
      const reqs = [
        apiJson('/api/workspace/files'),
        apiJson('/api/workspace/diff'),
      ];
      if (conversation?.id) reqs.push(apiJson(`/api/conversations/${conversation.id}/checkpoints`));
      const [f, d, cp] = await Promise.all(reqs);
      setWsFiles(f);
      setDiffInfo(d);
      if (cp) setCheckpoints(cp.checkpoints || []);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleRestoreCheckpoint = async (cpId) => {
    if (!conversation?.id) return;
    try {
      const res = await apiJson(`/api/conversations/${conversation.id}/checkpoints/${cpId}/restore`, {
        method: 'POST',
      });
      onToast?.(`Undo: ${res.path} (${res.action})`);
      loadFiles();
    } catch (err) {
      onToast?.(err.message);
    }
  };

  useEffect(() => {
    if (activeTab === 'files') loadFiles();
  }, [activeTab, conversation?.id]);

  const runTerminal = async (e) => {
    e.preventDefault();
    const cmd = cmdInput.trim();
    if (!cmd || termBusy) return;
    setTermBusy(true);
    try {
      const res = await apiJson('/api/workspace/terminal', {
        method: 'POST',
        body: JSON.stringify({ command: cmd }),
      });
      setTermLogs((prev) => [res, ...prev].slice(0, 20));
      setCmdInput('');
    } catch (err) {
      setTermLogs((prev) => [{ command: cmd, stderr: err.message, exitCode: 1 }, ...prev]);
    } finally {
      setTermBusy(false);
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
    <aside className={`aux-pane ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="aux-tabs">
        <button
          type="button"
          className={`aux-tab ${activeTab === 'artifacts' ? 'active' : ''}`}
          onClick={() => setActiveTab('artifacts')}
        >
          <Layers size={13} /> Artifacts {artifacts.length > 0 && `(${artifacts.length})`}
        </button>
        <button
          type="button"
          className={`aux-tab ${activeTab === 'files' ? 'active' : ''}`}
          onClick={() => setActiveTab('files')}
        >
          <GitCompare size={13} /> Files
        </button>
        <button
          type="button"
          className={`aux-tab ${activeTab === 'subagents' ? 'active' : ''}`}
          onClick={() => setActiveTab('subagents')}
        >
          <Cpu size={13} /> Subagents {subagents.length > 0 && `(${subagents.length})`}
        </button>
        <button
          type="button"
          className={`aux-tab ${activeTab === 'tasks' ? 'active' : ''}`}
          onClick={() => setActiveTab('tasks')}
        >
          <ListChecks size={13} /> Tasks
        </button>
        <button
          type="button"
          className={`aux-tab ${activeTab === 'terminal' ? 'active' : ''}`}
          onClick={() => setActiveTab('terminal')}
        >
          <Terminal size={13} /> Shell
        </button>
      </div>

      <div className="aux-content">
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
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {wsFiles.workspace || 'Workspace'}
              </span>
              <button type="button" className="icon-btn" onClick={loadFiles} title="Refresh">
                <RefreshCw size={13} />
              </button>
            </div>
            {checkpoints.length > 0 && (
              <div className="panel-card" style={{ padding: 10 }}>
                <strong style={{ fontSize: 12 }}>Checkpoints &amp; Undo</strong>
                {checkpoints.slice(0, 8).map((cp) => (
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
                        onClick={() => handleRestoreCheckpoint(cp.id)}
                      >
                        Undo
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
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
            <div className="panel-card" style={{ padding: 8, gap: 2 }}>
              {wsFiles.files.length === 0 ? (
                <div className="empty-mini">Workspace is empty</div>
              ) : (
                wsFiles.files.map((f) => (
                  <div key={f.path} className="file-row">
                    {f.type === 'dir' ? (
                      <Folder size={13} color="var(--accent)" />
                    ) : (
                      <FileCode2 size={13} color="var(--text-muted)" />
                    )}
                    <span>{f.path}</span>
                  </div>
                ))
              )}
            </div>
            {diffInfo.diff && (
              <div className="collapse-body" style={{ maxHeight: 260 }}>
                {diffInfo.diff}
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
            {steps.length === 0 ? (
              <div className="empty-mini">
                Task progress steps will appear here automatically during multi-step runs.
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
          </>
        )}

        {activeTab === 'terminal' && (
          <>
            <form onSubmit={runTerminal} className="row-gap" style={{ flexWrap: 'nowrap' }}>
              <input
                className="input mono"
                style={{ fontSize: 12 }}
                placeholder="ls -la, node -v, npm test..."
                value={cmdInput}
                onChange={(e) => setCmdInput(e.target.value)}
              />
              <button type="submit" className="btn-primary auto" disabled={termBusy}>
                Run
              </button>
            </form>
            <div className="terminal-out">
              {termLogs.length === 0 ? (
                <span style={{ color: 'var(--text-muted)' }}>
                  Run commands directly inside your active workspace.
                </span>
              ) : (
                termLogs.map((log, i) => (
                  <div key={i} style={{ marginBottom: 14, borderBottom: '1px solid var(--border-subtle)', paddingBottom: 10 }}>
                    <div style={{ color: 'var(--accent)', marginBottom: 4 }}>
                      $ {log.command}{' '}
                      <span style={{ color: log.exitCode === 0 ? 'var(--success)' : 'var(--danger)' }}>
                        (exit {log.exitCode})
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
