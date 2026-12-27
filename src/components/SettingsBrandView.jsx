import React, { useEffect, useState } from 'react';
import { Eye, Moon, Palette, Save, Server, Sun } from 'lucide-react';
import { apiJson } from '../lib/api.js';

const ACCENT_SWATCHES = ['#2ea08f', '#2f81f7', '#0ea5e9', '#10b981', '#d97706', '#e11d48'];

const PROVIDER_MODELS = {
  demo: ['demo-smart-agent'],
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'o4-mini'],
  anthropic: ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest'],
  ollama: ['llama3.1', 'qwen2.5-coder', 'deepseek-r1'],
  custom: ['custom-model'],
};

export default function SettingsBrandView({ brand, settings, onBrandSaved, onSettingsSaved, onToast }) {
  const [brandForm, setBrandForm] = useState(brand);
  const [cfg, setCfg] = useState(settings);
  const [keyInputs, setKeyInputs] = useState({ gemini: '', openai: '', anthropic: '', custom: '' });
  const [promptPreview, setPromptPreview] = useState('');
  const [showPrompt, setShowPrompt] = useState(false);

  useEffect(() => setBrandForm(brand), [brand]);
  useEffect(() => setCfg(settings), [settings]);

  const handleSaveBrand = async (e) => {
    e.preventDefault();
    try {
      const updated = await apiJson('/api/brand', {
        method: 'PUT',
        body: JSON.stringify(brandForm),
      });
      onBrandSaved(updated);
      onToast?.(`Rebranded live to "${updated.appName}"!`);
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        provider: cfg.provider,
        model: cfg.model,
        baseUrl: cfg.baseUrl,
        ollamaUrl: cfg.ollamaUrl,
        temperature: Number(cfg.temperature),
        maxSteps: Number(cfg.maxSteps),
        permissionMode: cfg.permissionMode,
        workspaceDir: cfg.workspaceDir,
        enableHooks: Boolean(cfg.enableHooks),
        enableSubagents: Boolean(cfg.enableSubagents),
        apiKeys: keyInputs,
      };
      const updated = await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      onSettingsSaved(updated);
      setKeyInputs({ gemini: '', openai: '', anthropic: '', custom: '' });
      onToast?.('Engine settings saved!');
    } catch (err) {
      onToast?.(err.message);
    }
  };

  const loadPromptPreview = async () => {
    const res = await apiJson('/api/system-prompt-preview');
    setPromptPreview(res.systemPrompt || '');
    setShowPrompt(true);
  };

  const activeKeyName =
    cfg.provider === 'gemini'
      ? 'gemini'
      : cfg.provider === 'openai'
        ? 'openai'
        : cfg.provider === 'anthropic'
          ? 'anthropic'
          : cfg.provider === 'custom'
            ? 'custom'
            : null;

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-head">
          <div>
            <h1>Settings & Brand</h1>
            <p>
              Give this studio your own name, logo, accent color, config directory, and LLM provider.
              Changes apply live and persist in <code className="mono">config/brand.json</code>.
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={loadPromptPreview}>
            <Eye size={14} /> Preview System Prompt
          </button>
        </div>

        <form className="panel-card" onSubmit={handleSaveBrand}>
          <div className="panel-card-head">
            <div className="row-gap">
              <Palette size={16} color="var(--accent)" />
              <h3>White-Label Branding</h3>
            </div>
            <button type="submit" className="btn-primary auto">
              <Save size={13} /> Save Brand
            </button>
          </div>

          <div className="form-grid">
            <div className="field">
              <label>App Name</label>
              <input
                id="brand-app-name"
                className="input"
                value={brandForm.appName || ''}
                onChange={(e) => setBrandForm({ ...brandForm, appName: e.target.value })}
                placeholder="e.g. Bharat Agent Studio"
              />
            </div>
            <div className="field">
              <label>Short Name (used in chat)</label>
              <input
                className="input"
                value={brandForm.shortName || ''}
                onChange={(e) => setBrandForm({ ...brandForm, shortName: e.target.value })}
                placeholder="e.g. BharatAI"
              />
            </div>
            <div className="field">
              <label>Logo Monogram / Symbol (1-2 chars)</label>
              <input
                className="input mono"
                maxLength={3}
                value={brandForm.logoMark || ''}
                onChange={(e) => setBrandForm({ ...brandForm, logoMark: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Workspace Config Folder Name</label>
              <input
                className="input mono"
                value={brandForm.configDirName || '.myagent'}
                onChange={(e) => setBrandForm({ ...brandForm, configDirName: e.target.value })}
              />
            </div>
            <div className="field full">
              <label>Tagline</label>
              <input
                className="input"
                value={brandForm.tagline || ''}
                onChange={(e) => setBrandForm({ ...brandForm, tagline: e.target.value })}
              />
            </div>
            <div className="field full">
              <label>Welcome Headline</label>
              <input
                className="input"
                value={brandForm.welcomeHeadline || ''}
                onChange={(e) => setBrandForm({ ...brandForm, welcomeHeadline: e.target.value })}
              />
            </div>
            <div className="field full">
              <label>Welcome Subtitle</label>
              <input
                className="input"
                value={brandForm.welcomeSubtitle || ''}
                onChange={(e) => setBrandForm({ ...brandForm, welcomeSubtitle: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Accent Color</label>
              <div className="swatch-row">
                {ACCENT_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`swatch ${brandForm.accentColor === hex ? 'active' : ''}`}
                    style={{ background: hex }}
                    onClick={() => setBrandForm({ ...brandForm, accentColor: hex })}
                    title={hex}
                  />
                ))}
                <input
                  type="color"
                  value={brandForm.accentColor || '#2ea08f'}
                  onChange={(e) => setBrandForm({ ...brandForm, accentColor: e.target.value })}
                  style={{ width: 32, height: 26, border: 'none', background: 'transparent', cursor: 'pointer' }}
                />
              </div>
            </div>
            <div className="field">
              <label>Theme Mode</label>
              <div className="row-gap">
                <button
                  type="button"
                  className={`btn-secondary ${brandForm.theme === 'dark' ? 'pill accent' : ''}`}
                  onClick={() => setBrandForm({ ...brandForm, theme: 'dark' })}
                >
                  <Moon size={13} /> Dark
                </button>
                <button
                  type="button"
                  className={`btn-secondary ${brandForm.theme === 'light' ? 'pill accent' : ''}`}
                  onClick={() => setBrandForm({ ...brandForm, theme: 'light' })}
                >
                  <Sun size={13} /> Light
                </button>
              </div>
            </div>
            <div className="field full">
              <label>Agent Persona (use <code className="mono">{'{appName}'}</code> placeholder)</label>
              <textarea
                className="textarea"
                style={{ minHeight: 80 }}
                value={brandForm.assistantPersona || ''}
                onChange={(e) => setBrandForm({ ...brandForm, assistantPersona: e.target.value })}
              />
            </div>
          </div>
        </form>

        <form className="panel-card" onSubmit={handleSaveSettings}>
          <div className="panel-card-head">
            <div className="row-gap">
              <Server size={16} color="var(--accent)" />
              <h3>AI Provider & Runtime</h3>
            </div>
            <button type="submit" className="btn-primary auto">
              <Save size={13} /> Save Settings
            </button>
          </div>

          <div className="form-grid">
            <div className="field">
              <label>LLM Provider</label>
              <select
                className="select"
                value={cfg.provider || 'demo'}
                onChange={(e) => {
                  const nextProv = e.target.value;
                  setCfg({
                    ...cfg,
                    provider: nextProv,
                    model: PROVIDER_MODELS[nextProv]?.[0] || cfg.model,
                  });
                }}
              >
                <option value="demo">Local Demo Mode (No API key needed)</option>
                <option value="gemini">Google Gemini API</option>
                <option value="openai">OpenAI API</option>
                <option value="anthropic">Anthropic Claude API</option>
                <option value="ollama">Ollama (Local Models)</option>
                <option value="custom">Custom OpenAI-Compatible (Groq / OpenRouter / vLLM)</option>
              </select>
            </div>
            <div className="field">
              <label>Model Name</label>
              <input
                className="input mono"
                list="model-suggestions"
                value={cfg.model || ''}
                onChange={(e) => setCfg({ ...cfg, model: e.target.value })}
              />
              <datalist id="model-suggestions">
                {(PROVIDER_MODELS[cfg.provider] || []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            {activeKeyName && (
              <div className="field full">
                <label>
                  {activeKeyName.toUpperCase()} API Key{' '}
                  {settings.apiKeyStatus?.[activeKeyName]?.hasKey && (
                    <span className="pill success" style={{ marginLeft: 6 }}>
                      Saved (•••{settings.apiKeyStatus[activeKeyName].last4})
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  className="input mono"
                  placeholder="Enter new key to save locally in config/settings.json (never exposed to frontend)"
                  value={keyInputs[activeKeyName] || ''}
                  onChange={(e) => setKeyInputs({ ...keyInputs, [activeKeyName]: e.target.value })}
                />
              </div>
            )}

            {cfg.provider === 'custom' && (
              <div className="field full">
                <label>Custom Base URL</label>
                <input
                  className="input mono"
                  placeholder="https://openrouter.ai/api/v1"
                  value={cfg.baseUrl || ''}
                  onChange={(e) => setCfg({ ...cfg, baseUrl: e.target.value })}
                />
              </div>
            )}

            {cfg.provider === 'ollama' && (
              <div className="field full">
                <label>Ollama Server URL</label>
                <input
                  className="input mono"
                  value={cfg.ollamaUrl || 'http://localhost:11434'}
                  onChange={(e) => setCfg({ ...cfg, ollamaUrl: e.target.value })}
                />
              </div>
            )}

            <div className="field">
              <label>Workspace Folder Path</label>
              <div className="row-gap" style={{ flexWrap: 'nowrap' }}>
                <input
                  className="input mono"
                  value={cfg.workspaceDir || './sample-workspace'}
                  onChange={(e) => setCfg({ ...cfg, workspaceDir: e.target.value })}
                />
                {window.desktopAPI?.selectFolder && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ whiteSpace: 'nowrap' }}
                    onClick={async () => {
                      const picked = await window.desktopAPI.selectFolder();
                      if (picked) {
                        setCfg((prev) => ({ ...prev, workspaceDir: picked }));
                      }
                    }}
                  >
                    Browse…
                  </button>
                )}
              </div>
            </div>
            <div className="field">
              <label>Permission Mode</label>
              <select
                className="select"
                value={cfg.permissionMode || 'ask'}
                onChange={(e) => setCfg({ ...cfg, permissionMode: e.target.value })}
              >
                <option value="ask">Ask before write / command (Recommended)</option>
                <option value="auto">Full Auto (execute immediately)</option>
              </select>
            </div>
            <div className="field">
              <label>Max Agent Steps per Turn</label>
              <input
                type="number"
                min={1}
                max={20}
                className="input"
                value={cfg.maxSteps ?? 12}
                onChange={(e) => setCfg({ ...cfg, maxSteps: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Features</label>
              <div className="row-gap" style={{ paddingTop: 6 }}>
                <label className="row-gap" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={cfg.enableHooks !== false}
                    onChange={(e) => setCfg({ ...cfg, enableHooks: e.target.checked })}
                  />
                  Lifecycle Hooks
                </label>
                <label className="row-gap" style={{ fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={cfg.enableSubagents !== false}
                    onChange={(e) => setCfg({ ...cfg, enableSubagents: e.target.checked })}
                  />
                  Subagents
                </label>
              </div>
            </div>
          </div>
        </form>

        {showPrompt && (
          <div className="panel-card">
            <div className="panel-card-head">
              <h3>Live Compiled System Prompt</h3>
              <button type="button" className="btn-secondary" onClick={() => setShowPrompt(false)}>
                Close
              </button>
            </div>
            <div className="collapse-body" style={{ maxHeight: 340 }}>
              {promptPreview}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
