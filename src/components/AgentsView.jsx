import React, { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Copy,
  DownloadCloud,
  ExternalLink,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { apiJson } from '../lib/api.js';

export default function AgentsView({ settings, onSettingsSaved, onRefreshCustomizations, onToast }) {
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [importResult, setImportResult] = useState(null);

  const loadAgents = async () => {
    setLoading(true);
    try {
      const data = await apiJson('/api/agents');
      setAgents(data.agents || []);
    } catch (err) {
      onToast?.(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAgents();
  }, []);

  const selectMainAgent = async (agentId) => {
    try {
      const updated = await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ activeAgent: agentId }),
      });
      onSettingsSaved(updated);
      onToast?.(
        agentId === 'builtin'
          ? 'Switched to Built-in Nasven Agent engine'
          : `Active chat engine switched to ${agentId}`
      );
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const toggleDiscovery = async (key) => {
    const cur = settings.externalDiscovery || {};
    const next = { ...cur, [key]: cur[key] === false };
    try {
      const updated = await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ externalDiscovery: next }),
      });
      onSettingsSaved(updated);
      await onRefreshCustomizations();
      onToast?.(`${key} auto-discovery ${next[key] ? 'enabled' : 'disabled'}`);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleImportMcp = async () => {
    try {
      const res = await apiJson('/api/extensions/import-mcp', { method: 'POST' });
      setImportResult(res);
      await onRefreshCustomizations();
      onToast?.(
        res.imported?.length
          ? `Imported ${res.imported.length} MCP server(s)!`
          : 'No new MCP servers found in local tool configs.'
      );
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const activeAgent = settings.activeAgent || 'builtin';
  const extDisc = settings.externalDiscovery || {};

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-head">
          <div>
            <h1>External Agents (ACP / CLI Bridge)</h1>
            <p>
              Connect <strong>OpenCode</strong>, <strong>Gemini CLI</strong>, <strong>Cline</strong>,
              and <strong>Kilo Code</strong> as your primary chat engine or delegate subtasks to them.
            </p>
          </div>
          <div className="row-gap">
            <button type="button" className="btn-secondary" onClick={handleImportMcp}>
              <DownloadCloud size={14} /> Import Local MCPs
            </button>
            <button type="button" className="btn-secondary" onClick={loadAgents} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} /> Re-scan CLIs
            </button>
          </div>
        </div>

        {/* Built-in Nasven Engine Card */}
        <div className="panel-card" style={{ borderColor: activeAgent === 'builtin' ? 'var(--accent-border)' : undefined }}>
          <div className="panel-card-head">
            <div className="row-gap">
              <Bot size={16} color="var(--accent)" />
              <h3>Built-in Nasven Engine</h3>
              <span className="pill success">Always Ready</span>
            </div>
            {activeAgent === 'builtin' ? (
              <span className="pill accent">
                <CheckCircle2 size={12} /> Active Engine
              </span>
            ) : (
              <button type="button" className="btn-primary auto" onClick={() => selectMainAgent('builtin')}>
                Use as Engine
              </button>
            )}
          </div>
          <p>
            Supports Gemini API, Kilo AI Gateway, OpenCode API, OpenRouter, Groq, OpenAI, Anthropic,
            Ollama, LM Studio, plus built-in Modes, Skills, Rules, Hooks, MCP, Artifacts &amp; /undo checkpoints.
          </p>
        </div>

        {/* External Agents Grid */}
        <div className="card-grid">
          {agents.map((a) => {
            const isActive = activeAgent === a.id;
            return (
              <div
                key={a.id}
                className="panel-card"
                style={{ borderColor: isActive ? 'var(--accent-border)' : undefined }}
              >
                <div className="panel-card-head">
                  <div className="row-gap">
                    <Terminal size={15} color="var(--accent)" />
                    <h3>{a.name}</h3>
                  </div>
                  <span className={`pill ${a.installed ? 'success' : 'warning'}`}>
                    {a.installed ? `Installed` : 'Not found'}
                  </span>
                </div>
                <p>{a.description}</p>
                <div className="row-gap">
                  <span className="pill mono">{a.protocol}</span>
                  {a.version && <span className="pill mono">{a.version}</span>}
                </div>

                {!a.installed && (
                  <div className="collapse-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px' }}>
                    <code className="mono">{a.installCmd}</code>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Copy install command"
                      onClick={() => {
                        navigator.clipboard.writeText(a.installCmd);
                        onToast?.('Copied install command');
                      }}
                    >
                      <Copy size={12} />
                    </button>
                  </div>
                )}

                <div className="row-gap" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                  <a
                    href={a.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="pill"
                    style={{ textDecoration: 'none' }}
                  >
                    Docs <ExternalLink size={11} />
                  </a>
                  {isActive ? (
                    <span className="pill accent">
                      <CheckCircle2 size={12} /> Active Engine
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={a.installed ? 'btn-primary auto' : 'btn-secondary'}
                      onClick={() => selectMainAgent(a.id)}
                      disabled={!a.installed}
                      title={a.installed ? 'Route chat through this agent' : `Install with: ${a.installCmd}`}
                    >
                      Use as Engine
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Cross-Tool Auto-Discovery Toggles */}
        <div className="panel-card">
          <h3>Cross-Tool Skills &amp; Rules Discovery</h3>
          <p>
            Share existing <code>SKILL.md</code> workflows and rules from your other coding agents automatically:
          </p>
          <div className="card-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))' }}>
            {[
              { key: 'opencode', label: 'OpenCode', path: '.opencode/ · ~/.config/opencode/' },
              { key: 'gemini', label: 'Gemini CLI', path: '.gemini/ · GEMINI.md' },
              { key: 'kilocode', label: 'Kilo Code', path: '.kilocode/ · .kilo/' },
              { key: 'cline', label: 'Cline', path: '.cline/ · .clinerules' },
            ].map((item) => (
              <div key={item.key} className="step-row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>{item.label}</div>
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    {item.path}
                  </div>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={extDisc[item.key] !== false}
                    onChange={() => toggleDiscovery(item.key)}
                  />
                  <span className="slider" />
                </label>
              </div>
            ))}
          </div>
        </div>

        {importResult && (
          <div className="panel-card">
            <div className="panel-card-head">
              <h3>MCP Import Scan Summary</h3>
              <button type="button" className="btn-secondary" onClick={() => setImportResult(null)}>
                Dismiss
              </button>
            </div>
            <div className="collapse-body">{JSON.stringify(importResult, null, 2)}</div>
          </div>
        )}
      </div>
    </div>
  );
}
