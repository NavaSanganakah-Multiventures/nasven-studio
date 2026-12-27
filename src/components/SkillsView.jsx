import React, { useState } from 'react';
import { BookOpen, Play, Plus, Save, Trash2 } from 'lucide-react';
import { apiJson } from '../lib/api.js';

export default function SkillsView({ customizations, onRefresh, onRunSkill, onToast }) {
  const skills = customizations?.skills || [];
  const [selected, setSelected] = useState(null);
  const [editorText, setEditorText] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', instructions: '', scope: 'builtin' });

  const openSkill = (sk) => {
    setSelected(sk);
    setEditorText(sk.raw || '');
  };

  const handleSaveEdit = async () => {
    if (!selected) return;
    try {
      await apiJson('/api/skills/file', {
        method: 'PUT',
        body: JSON.stringify({ path: selected.path, raw: editorText }),
      });
      await onRefresh();
      onToast?.(`Saved ${selected.name}/SKILL.md`);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await apiJson('/api/skills', { method: 'POST', body: JSON.stringify(form) });
      setForm({ name: '', description: '', instructions: '', scope: 'builtin' });
      setShowCreate(false);
      await onRefresh();
      onToast?.('Skill created!');
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleToggle = async (sk) => {
    await apiJson(`/api/skills/${encodeURIComponent(sk.name)}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ enabled: !sk.enabled }),
    });
    await onRefresh();
  };

  const handleDelete = async (sk) => {
    try {
      await apiJson('/api/skills/file', {
        method: 'DELETE',
        body: JSON.stringify({ path: sk.path }),
      });
      if (selected?.path === sk.path) setSelected(null);
      await onRefresh();
      onToast?.(`Deleted skill ${sk.name}`);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-head">
          <div>
            <h1>Skills</h1>
            <p>
              Progressive disclosure workflows (<code className="mono">SKILL.md</code>) — only name
              & description load into context until the agent calls <code className="mono">lookup_skill</code>.
            </p>
          </div>
          <button type="button" className="btn-primary auto" onClick={() => setShowCreate((v) => !v)}>
            <Plus size={14} /> {showCreate ? 'Close' : 'New Skill'}
          </button>
        </div>

        {showCreate && (
          <form className="panel-card" onSubmit={handleCreate}>
            <h3>Create Custom Skill</h3>
            <div className="form-grid">
              <div className="field">
                <label>Skill Name</label>
                <input
                  className="input mono"
                  placeholder="api-scaffold"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Scope</label>
                <select
                  className="select"
                  value={form.scope}
                  onChange={(e) => setForm({ ...form, scope: e.target.value })}
                >
                  <option value="builtin">Global Extensions</option>
                  <option value="workspace">Active Workspace</option>
                </select>
              </div>
              <div className="field full">
                <label>Description (always visible to agent)</label>
                <input
                  className="input"
                  placeholder="When should the agent activate this skill?"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  required
                />
              </div>
              <div className="field full">
                <label>Instructions (loaded on demand)</label>
                <textarea
                  className="textarea"
                  placeholder="# Workflow Steps..."
                  value={form.instructions}
                  onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                />
              </div>
            </div>
            <div className="row-gap">
              <button type="submit" className="btn-primary auto">
                Create Skill
              </button>
            </div>
          </form>
        )}

        <div className="card-grid">
          {skills.map((sk) => (
            <div key={sk.path} className="panel-card">
              <div className="panel-card-head">
                <div className="row-gap">
                  <BookOpen size={15} color="var(--accent)" />
                  <h3 className="mono" style={{ fontSize: 13.5 }}>{sk.name}</h3>
                </div>
                <label className="switch">
                  <input type="checkbox" checked={sk.enabled} onChange={() => handleToggle(sk)} />
                  <span className="slider" />
                </label>
              </div>
              <p>{sk.description}</p>
              <div className="row-gap">
                {sk.plugin && <span className="pill accent">plugin: {sk.plugin}</span>}
                <span className="pill">{sk.source}</span>
              </div>
              <div className="row-gap" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <div className="row-gap" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn-primary auto"
                    style={{ padding: '5px 10px', fontSize: 12 }}
                    disabled={!sk.enabled}
                    onClick={() => onRunSkill?.(sk.name)}
                  >
                    <Play size={11} /> Run
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => openSkill(sk)}>
                    Edit SKILL.md
                  </button>
                </div>
                <button type="button" className="btn-danger" onClick={() => handleDelete(sk)}>
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>

        {selected && (
          <div className="panel-card">
            <div className="panel-card-head">
              <h3>Editing: <code className="mono">{selected.name}/SKILL.md</code></h3>
              <div className="row-gap">
                <button type="button" className="btn-primary auto" onClick={handleSaveEdit}>
                  <Save size={13} /> Save SKILL.md
                </button>
                <button type="button" className="btn-secondary" onClick={() => setSelected(null)}>
                  Close
                </button>
              </div>
            </div>
            <textarea
              className="textarea"
              style={{ minHeight: 260 }}
              value={editorText}
              onChange={(e) => setEditorText(e.target.value)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
