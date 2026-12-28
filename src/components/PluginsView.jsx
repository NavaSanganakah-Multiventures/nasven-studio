import React, { useState } from 'react';
import { BookOpen, DownloadCloud, FolderOpen, Plus, Puzzle, ScrollText, Trash2, Webhook } from 'lucide-react';
import { apiJson } from '../lib/api.js';

export default function PluginsView({ customizations, onRefresh, onToast }) {
  const [showCreate, setShowCreate] = useState(false);
  const [installUrl, setInstallUrl] = useState('');
  const [localPath, setLocalPath] = useState('');
  const [installing, setInstalling] = useState(false);
  const [form, setForm] = useState({
    name: '',
    description: '',
    author: '',
    skillName: '',
    skillDescription: '',
    skillInstructions: '',
    ruleContent: '', tools: [],
  });

  const plugins = customizations?.plugins || [];

  const handleInstallGitHub = async (e) => {
    e.preventDefault();
    if (!installUrl.trim() || installing) return;
    setInstalling(true);
    try {
      const res = await apiJson('/api/extensions/install-github', {
        method: 'POST',
        body: JSON.stringify({ url: installUrl.trim() }),
      });
      setInstallUrl('');
      await onRefresh();
      onToast?.(`Installed ${res.installedType}: ${res.name}`);
    } catch (err) {
      onToast?.(err.message);
    } finally {
      setInstalling(false);
    }
  };

  const handleInstallLocal = async (folder) => {
    const target = folder || localPath.trim();
    if (!target || installing) return;
    setInstalling(true);
    try {
      const res = await apiJson('/api/extensions/install-local', {
        method: 'POST',
        body: JSON.stringify({ folderPath: target }),
      });
      setLocalPath('');
      await onRefresh();
      onToast?.(`Installed ${res.installedType}: ${res.name}`);
    } catch (err) {
      onToast?.(err.message);
    } finally {
      setInstalling(false);
    }
  };

  const handleToggle = async (plugin) => {
    try {
      await apiJson(`/api/plugins/${encodeURIComponent(plugin.name)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled: !plugin.enabled }),
      });
      await onRefresh();
      onToast?.(`${plugin.name} ${!plugin.enabled ? 'enabled' : 'disabled'}`);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await apiJson('/api/plugins', { method: 'POST', body: JSON.stringify(form) });
      setForm({
        name: '',
        description: '',
        author: '',
        skillName: '',
        skillDescription: '',
        skillInstructions: '',
        ruleContent: '', tools: [],
      });
      setShowCreate(false);
      await onRefresh();
      onToast?.('Plugin created and discovered!');
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleDelete = async (name) => {
    try {
      await apiJson(`/api/plugins/${encodeURIComponent(name)}`, { method: 'DELETE' });
      await onRefresh();
      onToast?.(`Deleted plugin ${name}`);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-head">
          <div>
            <h1>Plugins &amp; Extensions</h1>
            <p>
              Install <code className="mono">plugin.json</code>, Gemini CLI{' '}
              <code className="mono">gemini-extension.json</code>, or shared{' '}
              <code className="mono">SKILL.md</code> repositories via GitHub URL (ZIP — no git needed on Windows).
            </p>
          </div>
          <button type="button" className="btn-primary auto" onClick={() => setShowCreate((v) => !v)}>
            <Plus size={14} /> {showCreate ? 'Close' : 'New Plugin'}
          </button>
        </div>

        {/* Universal Extension Installer */}
        <div className="panel-card">
          <h3>Install External Plugin / Extension / Skill</h3>
          <form className="row-gap" style={{ flexWrap: 'nowrap' }} onSubmit={handleInstallGitHub}>
            <input
              className="input mono"
              placeholder="https://github.com/owner/plugin-or-extension-repo"
              value={installUrl}
              onChange={(e) => setInstallUrl(e.target.value)}
            />
            <button type="submit" className="btn-primary auto" disabled={installing || !installUrl.trim()}>
              <DownloadCloud size={14} /> {installing ? 'Installing…' : 'Install from GitHub'}
            </button>
          </form>
          <div className="row-gap" style={{ flexWrap: 'nowrap' }}>
            <input
              className="input mono"
              placeholder="Or paste local folder path (C:\plugins\my-ext)"
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
            />
            {window.desktopAPI?.selectFolder && (
              <button
                type="button"
                className="btn-secondary"
                onClick={async () => {
                  const picked = await window.desktopAPI.selectFolder();
                  if (picked) handleInstallLocal(picked);
                }}
              >
                <FolderOpen size={14} /> Browse…
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              disabled={installing || !localPath.trim()}
              onClick={() => handleInstallLocal()}
            >
              Install Folder
            </button>
          </div>
        </div>

        {showCreate && (
          <form className="panel-card" onSubmit={handleCreate}>
            <h3>Create Custom Plugin Bundle</h3>
            <div className="form-grid">
              <div className="field">
                <label>Plugin Name (slug)</label>
                <input
                  className="input mono"
                  placeholder="my-workflow-pack"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Author</label>
                <input
                  className="input"
                  placeholder="Your Name / Team"
                  value={form.author}
                  onChange={(e) => setForm({ ...form, author: e.target.value })}
                />
              </div>
              <div className="field full">
                <label>Description</label>
                <input
                  className="input"
                  placeholder="What does this plugin bundle provide?"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Bundled Skill Name (optional)</label>
                <input
                  className="input mono"
                  placeholder="deploy-checklist"
                  value={form.skillName}
                  onChange={(e) => setForm({ ...form, skillName: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Skill Description</label>
                <input
                  className="input"
                  placeholder="Short trigger description for progressive disclosure"
                  value={form.skillDescription}
                  onChange={(e) => setForm({ ...form, skillDescription: e.target.value })}
                />
              </div>
              <div className="field full">
                <label>Skill Instructions (Markdown)</label>
                <textarea
                  className="textarea"
                  placeholder="# Steps..."
                  value={form.skillInstructions}
                  onChange={(e) => setForm({ ...form, skillInstructions: e.target.value })}
                />
              </div>
              <div className="field full">
                <strong>Agent tools · read only</strong>
                {(customizations.toolCatalog || []).map(t => (
                  <label key={t.id} className="tool-choice">
                    <input type="checkbox" checked={form.tools.includes(t.id)}
                      onChange={e => setForm({ ...form, tools: e.target.checked
                        ? [...form.tools, t.id] : form.tools.filter(id => id !== t.id) })} />
                    <span><code>{t.name}</code> · {t.description}</span>
                  </label>
                ))}
              </div>
              <div className="field full">
                <label>Bundled Rule (optional Markdown)</label>
                <textarea
                  className="textarea"
                  placeholder={'---\ntrigger: always_on\n---\n\nAlways follow...'}
                  value={form.ruleContent}
                  onChange={(e) => setForm({ ...form, ruleContent: e.target.value })}
                />
              </div>
            </div>
            <div className="row-gap">
              <button type="submit" className="btn-primary auto">
                Create Plugin
              </button>
              <button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="card-grid">
          {plugins.map((p) => (
            <div key={p.name} className="panel-card">
              <div className="panel-card-head">
                <div className="row-gap">
                  <Puzzle size={16} color="var(--accent)" />
                  <h3>{p.name}</h3>
                  <span className="pill">v{p.version}</span>
                </div>
                <label className="switch" title={p.enabled ? 'Disable plugin' : 'Enable plugin'}>
                  <input type="checkbox" checked={p.enabled} onChange={() => handleToggle(p)} />
                  <span className="slider" />
                </label>
              </div>
              <p>{p.description || 'Custom plugin bundle'}</p>
              {!!p.tools?.length && <div className="plugin-tools">{p.tools.map(id =>
                <code className="pill" key={id}>plugin_{id}</code>)}</div>}
              <div className="row-gap">
                <span className="pill">
                  <BookOpen size={11} /> {p.skills.length} skills
                </span>
                <span className="pill">
                  <ScrollText size={11} /> {p.rules.length} rules
                </span>
                {p.hooksCount > 0 && (
                  <span className="pill warning" title="Runs local hook commands during agent lifecycle">
                    <Webhook size={11} /> {p.hooksCount} hooks
                  </span>
                )}
                {p.mcpServers?.length > 0 && (
                  <span className="pill warning" title="Bundles MCP tool server commands">
                    MCP: {p.mcpServers.length}
                  </span>
                )}
                <span className="pill" style={{ marginLeft: 'auto' }}>
                  {p.source}
                </span>
              </div>
              <div className="row-gap" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>By {p.author}</span>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => handleDelete(p.name)}
                >
                  <Trash2 size={12} /> Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
