import React, { useState } from 'react';
import { BookOpen, Plus, Puzzle, ScrollText, Trash2, Webhook } from 'lucide-react';
import { apiJson } from '../lib/api.js';

export default function PluginsView({ customizations, onRefresh, onToast }) {
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    name: '',
    description: '',
    author: '',
    skillName: '',
    skillDescription: '',
    skillInstructions: '',
    ruleContent: '',
  });

  const plugins = customizations?.plugins || [];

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
        ruleContent: '',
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
            <h1>Plugins</h1>
            <p>
              Modular bundles packaging Skills, Rules, Hooks, and MCP servers via{' '}
              <code className="mono">plugin.json</code>.
            </p>
          </div>
          <button type="button" className="btn-primary auto" onClick={() => setShowCreate((v) => !v)}>
            <Plus size={14} /> {showCreate ? 'Close' : 'New Plugin'}
          </button>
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
              <div className="row-gap">
                <span className="pill">
                  <BookOpen size={11} /> {p.skills.length} skills
                </span>
                <span className="pill">
                  <ScrollText size={11} /> {p.rules.length} rules
                </span>
                {p.hooksCount > 0 && (
                  <span className="pill">
                    <Webhook size={11} /> {p.hooksCount} hooks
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
