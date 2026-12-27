import React, { useEffect, useState } from 'react';
import { Plus, Save, ScrollText, Trash2, Webhook } from 'lucide-react';
import { apiJson } from '../lib/api.js';

export default function RulesHooksView({ customizations, onRefresh, onToast }) {
  const rules = customizations?.rules || [];
  const hookEvents = customizations?.hookEvents || [];
  const [hooksJson, setHooksJson] = useState(
    JSON.stringify(customizations?.editableHooks || { hooks: [] }, null, 2)
  );
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    name: '',
    trigger: 'always_on',
    description: '',
    body: '',
    scope: 'builtin',
  });

  useEffect(() => {
    setHooksJson(JSON.stringify(customizations?.editableHooks || { hooks: [] }, null, 2));
  }, [customizations?.editableHooks]);

  const handleSaveRule = async (e) => {
    e.preventDefault();
    try {
      await apiJson('/api/rules', { method: 'POST', body: JSON.stringify(ruleForm) });
      setRuleForm({ name: '', trigger: 'always_on', description: '', body: '', scope: 'builtin' });
      setShowRuleForm(false);
      await onRefresh();
      onToast?.('Rule saved!');
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleDeleteRule = async (filePath) => {
    try {
      await apiJson('/api/rules/file', { method: 'DELETE', body: JSON.stringify({ path: filePath }) });
      await onRefresh();
      onToast?.('Rule deleted');
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleSaveHooks = async () => {
    try {
      const parsed = JSON.parse(hooksJson);
      await apiJson('/api/hooks', { method: 'PUT', body: JSON.stringify(parsed) });
      await onRefresh();
      onToast?.('hooks.json saved!');
    } catch (err) {
      onToast?.(`Invalid hooks.json: ${err.message}`);
    }
  };

  const handleClearEvents = async () => {
    await apiJson('/api/hooks/events', { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-head">
          <div>
            <h1>Rules & Lifecycle Hooks</h1>
            <p>
              Contextual guidelines (<code className="mono">AGENTS.md</code>,{' '}
              <code className="mono">rules/*.md</code>) and event scripts (
              <code className="mono">hooks.json</code>).
            </p>
          </div>
          <button
            type="button"
            className="btn-primary auto"
            onClick={() => setShowRuleForm((v) => !v)}
          >
            <Plus size={14} /> {showRuleForm ? 'Close' : 'New Rule'}
          </button>
        </div>

        {showRuleForm && (
          <form className="panel-card" onSubmit={handleSaveRule}>
            <h3>Create Rule</h3>
            <div className="form-grid">
              <div className="field">
                <label>Rule Name</label>
                <input
                  className="input mono"
                  placeholder="coding-style"
                  value={ruleForm.name}
                  onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Trigger Mode</label>
                <select
                  className="select"
                  value={ruleForm.trigger}
                  onChange={(e) => setRuleForm({ ...ruleForm, trigger: e.target.value })}
                >
                  <option value="always_on">always_on</option>
                  <option value="model_decision">model_decision</option>
                </select>
              </div>
              <div className="field">
                <label>Description</label>
                <input
                  className="input"
                  placeholder="When should this rule apply?"
                  value={ruleForm.description}
                  onChange={(e) => setRuleForm({ ...ruleForm, description: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Scope</label>
                <select
                  className="select"
                  value={ruleForm.scope}
                  onChange={(e) => setRuleForm({ ...ruleForm, scope: e.target.value })}
                >
                  <option value="builtin">Global Extensions</option>
                  <option value="workspace">Active Workspace</option>
                </select>
              </div>
              <div className="field full">
                <label>Rule Body (Markdown)</label>
                <textarea
                  className="textarea"
                  placeholder="Enforce specific architecture, style, or safety guidelines..."
                  value={ruleForm.body}
                  onChange={(e) => setRuleForm({ ...ruleForm, body: e.target.value })}
                  required
                />
              </div>
            </div>
            <button type="submit" className="btn-primary auto">
              Save Rule
            </button>
          </form>
        )}

        <div className="card-grid">
          {rules.map((r) => (
            <div key={r.path} className="panel-card">
              <div className="panel-card-head">
                <div className="row-gap">
                  <ScrollText size={15} color="var(--accent)" />
                  <h3 className="mono" style={{ fontSize: 13 }}>{r.name}</h3>
                </div>
                <span className={`pill ${r.trigger === 'always_on' ? 'accent' : ''}`}>
                  {r.trigger}
                </span>
              </div>
              <p style={{ fontSize: 12.5 }}>{r.body?.slice(0, 180)}</p>
              <div className="row-gap" style={{ justifyContent: 'space-between' }}>
                <span className="pill">{r.source}</span>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => handleDeleteRule(r.path)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="panel-card">
          <div className="panel-card-head">
            <div className="row-gap">
              <Webhook size={16} color="var(--accent)" />
              <h3>Lifecycle Hooks (<code className="mono">extensions/hooks.json</code>)</h3>
            </div>
            <button type="button" className="btn-primary auto" onClick={handleSaveHooks}>
              <Save size={13} /> Save hooks.json
            </button>
          </div>
          <p>
            Supported events: <code className="mono">on_user_message</code>,{' '}
            <code className="mono">pre_tool_use</code>,{' '}
            <code className="mono">post_tool_use</code>. Commands receive event JSON on stdin.
          </p>
          <textarea
            className="textarea"
            style={{ minHeight: 190 }}
            value={hooksJson}
            onChange={(e) => setHooksJson(e.target.value)}
          />
        </div>

        <div className="panel-card">
          <div className="panel-card-head">
            <h3>Recent Hook Events ({hookEvents.length})</h3>
            {hookEvents.length > 0 && (
              <button type="button" className="btn-secondary" onClick={handleClearEvents}>
                Clear Log
              </button>
            )}
          </div>
          {hookEvents.length === 0 ? (
            <div className="empty-mini">
              No hook executions logged yet. Run a tool in Chat to see live lifecycle hooks fire!
            </div>
          ) : (
            <div className="collapse-body" style={{ maxHeight: 220 }}>
              {hookEvents.slice(0, 20).map((evt) => (
                <div key={evt.id} style={{ marginBottom: 6 }}>
                  <span style={{ color: 'var(--accent)' }}>[{evt.event}]</span>{' '}
                  <strong>{evt.hookName}</strong> — exit {evt.exitCode} ({evt.durationMs}ms){' '}
                  {evt.stdout?.trim()}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
