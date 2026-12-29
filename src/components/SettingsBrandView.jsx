import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, Moon, Palette, PlugZap, RefreshCw, Save, Server, Sparkles, Sun } from 'lucide-react';
import { apiJson } from '../lib/api.js';
import { createRequestEpoch } from '../lib/request-epoch.js';

const ACCENT_SWATCHES = ['#d97706', '#c9a227', '#f0b429', '#b45309', '#2ea08f', '#7c3aed', '#0ea5e9'];

export default function SettingsBrandView({ brand, settings, onBrandSaved, onSettingsSaved, onManageWorkspaces, onToast }) {
  const [brandForm, setBrandForm] = useState(brand);
  const [cfg, setCfg] = useState(settings);
  const [presets, setPresets] = useState([]);
  const [fallbackText, setFallbackText] = useState('');
  const [fallbackError, setFallbackError] = useState('');
  const [keyInputs, setKeyInputs] = useState({});
  const [liveModels, setLiveModels] = useState([]);
  const [testMsg, setTestMsg] = useState(null);
  const [testing, setTesting] = useState(false);
  const testEpoch = useRef(null);
  if (testEpoch.current === null) testEpoch.current = createRequestEpoch();
  const [promptPreview, setPromptPreview] = useState('');
  const [showPrompt, setShowPrompt] = useState(false);

  useEffect(() => setBrandForm(brand), [brand]);
  useEffect(() => {
    testEpoch.current.invalidate();
    setTesting(false);
    setTestMsg(null);
    setLiveModels([]);
    setCfg(settings);
    setFallbackError(settings.fallbackRoutesInvalid ? 'Stored fallback configuration is invalid and was disabled. Re-enter routes to enable it.' : '');
    setFallbackText((settings.fallbackRoutes || []).map(r => r.provider + ':' + r.model).join('\n'));
  }, [settings]);
  useEffect(() => () => testEpoch.current.invalidate(), []);

  useEffect(() => {
    apiJson('/api/providers')
      .then((d) => setPresets(d.presets || []))
      .catch(() => {});
  }, []);

  const activePreset = presets.find((p) => p.id === cfg.provider) || {
    id: cfg.provider || 'demo',
    label: cfg.provider || 'Local Demo Mode',
    protocol: 'demo',
    suggestedModels: ['demo-smart-agent'],
    defaultBaseUrl: '',
  };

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
    setFallbackError('');
    const routingEnabled = cfg.provider !== 'demo' && cfg.fallbackEnabled === true;
    let fallbackRoutes;
    try {
      if (routingEnabled) {
      const lines = fallbackText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      if (lines.length > 5) throw new Error('Specify at most five fallback routes.');
      fallbackRoutes = lines.map(line => {
        const separator = line.indexOf(':');
        const provider = line.slice(0, separator).trim();
        const model = line.slice(separator + 1).trim();
        if (separator < 1 || !presets.some(p => p.id === provider && p.id !== 'demo') || !model || model.length > 200) {
          throw new Error('Each fallback requires a supported non-demo provider and model ID (provider:model).');
        }
        return { provider, model };
      });
      }
    } catch (err) {
      setFallbackError(err.message);
      return;
    }
    try {
      const payload = {
        provider: cfg.provider,
        model: cfg.model,
        baseUrl: cfg.baseUrl,
        providerBaseUrls: cfg.providerBaseUrls || {},
        fallbackEnabled: routingEnabled,
        ...(routingEnabled ? { fallbackRoutes } : {}),
        ollamaUrl: cfg.ollamaUrl,
        temperature: Number(cfg.temperature),
        maxSteps: Number(cfg.maxSteps),
        permissionMode: cfg.permissionMode,
        enableHooks: Boolean(cfg.enableHooks),
        enableSubagents: Boolean(cfg.enableSubagents),
        apiKeys: keyInputs,
      };
      const updated = await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      onSettingsSaved(updated);
      setKeyInputs({});
      onToast?.('Engine settings saved!');
    } catch (err) {
      if (/fallback/i.test(err.message)) setFallbackError(err.message);
      else onToast?.(err.message);
    }
  };

  const invalidateProviderTest = ({ clearModels = true } = {}) => {
    testEpoch.current.invalidate();
    setTesting(false);
    setTestMsg(null);
    if (clearModels) setLiveModels([]);
  };

  const handleTestProvider = async () => {
    const request = testEpoch.current.begin();
    setTesting(true);
    setTestMsg(null);
    try {
      const slot = activePreset.keySlot;
      const customBase = cfg.providerBaseUrls?.[cfg.provider] || (cfg.provider === 'custom' ? cfg.baseUrl : '');
      const res = await apiJson(`/api/providers/${encodeURIComponent(cfg.provider)}/test`, {
        method: 'POST',
        body: JSON.stringify({
          model: cfg.model,
          baseUrl: customBase,
          ollamaUrl: cfg.ollamaUrl,
          apiKey: slot ? keyInputs[slot] || '' : '',
        }),
      });
      if (!testEpoch.current.isCurrent(request)) return;
      setTestMsg(res);
      setLiveModels(Array.isArray(res.models) ? res.models : []);
      onToast?.(res.ok ? res.message || 'Connected!' : `Test failed: ${res.message}`);
    } catch (err) {
      if (testEpoch.current.isCurrent(request)) {
        setTestMsg({ ok: false, message: err.message });
        setLiveModels([]);
      }
    } finally {
      if (testEpoch.current.isCurrent(request)) setTesting(false);
    }
  };

  const loadPromptPreview = async () => {
    const res = await apiJson('/api/system-prompt-preview');
    setPromptPreview(res.systemPrompt || '');
    setShowPrompt(true);
  };

  const keySlot = activePreset.keySlot || null;
  const modelSuggestions = liveModels.length > 0 ? liveModels : activePreset.suggestedModels || [];
  const showBaseUrlField = activePreset.protocol === 'openai' && cfg.provider !== 'openai';

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-head">
          <div>
            <h1>Settings &amp; Brand</h1>
            <p>
              Rebrand live (<code className="mono">config/brand.json</code>) and connect{' '}
              <strong>Gemini</strong>, <strong>Kilo AI Gateway</strong>, <strong>OpenCode</strong>,{' '}
              <strong>OpenRouter</strong>, <strong>Groq</strong>, <strong>OpenAI</strong>,{' '}
              <strong>Anthropic</strong>, or local <strong>Ollama / LM Studio</strong>.
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={loadPromptPreview}>
            <Eye size={14} /> Preview System Prompt
          </button>
        </div>

        {/* White-Label Branding */}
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
              />
            </div>
            <div className="field">
              <label>Short Name (used in chat)</label>
              <input
                className="input"
                value={brandForm.shortName || ''}
                onChange={(e) => setBrandForm({ ...brandForm, shortName: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Logo Monogram / Symbol</label>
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
                value={brandForm.configDirName || '.nasven'}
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
                  />
                ))}
                <input
                  type="color"
                  value={brandForm.accentColor || '#d97706'}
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
                <button
                  type="button"
                  className={`btn-secondary ${brandForm.theme === 'vedic' ? 'pill accent' : ''}`}
                  onClick={() => setBrandForm({ ...brandForm, theme: 'vedic', accentColor: brandForm.accentColor || '#d97706' })}
                >
                  <Sparkles size={13} /> Vedic
                </button>
              </div>
            </div>
            <div className="field full">
              <label>Agent Persona (<code className="mono">{'{appName}'}</code> placeholder supported)</label>
              <textarea
                className="textarea"
                style={{ minHeight: 74 }}
                value={brandForm.assistantPersona || ''}
                onChange={(e) => setBrandForm({ ...brandForm, assistantPersona: e.target.value })}
              />
            </div>
          </div>
        </form>

        {/* AI Provider & Runtime */}
        <form className="panel-card" onSubmit={handleSaveSettings}>
          <div className="panel-card-head">
            <div className="row-gap">
              <Server size={16} color="var(--accent)" />
              <h3>AI Provider &amp; Gateway Presets</h3>
            </div>
            <div className="row-gap">
              <button type="button" className="btn-secondary" onClick={handleTestProvider} disabled={testing}>
                {testing ? <RefreshCw size={13} className="spin" /> : <PlugZap size={13} />}
                {cfg.provider === 'gemini' ? 'Test Model & Tools' : 'Test & Fetch Models'}
              </button>
              <button type="submit" className="btn-primary auto">
                <Save size={13} /> Save Settings
              </button>
            </div>
          </div>

          {activePreset.note && (
            <p style={{ fontSize: 12.5 }}>
              {activePreset.note}{' '}
              {activePreset.docsUrl && (
                <a href={activePreset.docsUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>
                  Get Key / Docs ↗
                </a>
              )}
            </p>
          )}

          {testMsg && (
            <div className={`pill ${testMsg.ok ? 'success' : 'danger'}`} style={{ width: 'fit-content' }}>
              {testMsg.ok && <CheckCircle2 size={12} />}
              {testMsg.message}
              {testMsg.latencyMs !== undefined && ` (${testMsg.latencyMs}ms)`}
            </div>
          )}

          <div className="form-grid">
            <div className="field">
              <label>Provider Preset</label>
              <select
                className="select"
                value={cfg.provider || 'demo'}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const found = presets.find((p) => p.id === nextId);
                  invalidateProviderTest();
                  setCfg({
                    ...cfg,
                    provider: nextId,
                    model: found?.defaultModel ?? cfg.model,
                  });
                }}
              >
                {presets.length > 0 ? (
                  presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))
                ) : (
                  <option value="demo">Local Demo Mode</option>
                )}
              </select>
            </div>
            <div className="field">
              <label>Model ID ({modelSuggestions.length} suggestions)</label>
              <input
                className="input mono"
                list="model-suggestions"
                value={cfg.model || ''}
                onChange={(e) => { invalidateProviderTest({ clearModels: false }); setCfg({ ...cfg, model: e.target.value }); }}
              />
              <datalist id="model-suggestions">
                {modelSuggestions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            {keySlot && (
              <div className="field full">
                <label>
                  {activePreset.label} API Key{' '}
                  {settings.apiKeyStatus?.[keySlot]?.hasKey && (
                    <span className="pill success" style={{ marginLeft: 6 }}>
                      Saved (•••{settings.apiKeyStatus[keySlot].last4})
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  className="input mono"
                  placeholder="Stored locally on server only (never returned to browser)"
                  value={keyInputs[keySlot] || ''}
                  onChange={(e) => { invalidateProviderTest(); setKeyInputs({ ...keyInputs, [keySlot]: e.target.value }); }}
                />
              </div>
            )}

            {showBaseUrlField && (
              <div className="field full">
                <label>Base URL (OpenAI-Compatible Endpoint)</label>
                <input
                  className="input mono"
                  placeholder={cfg.provider === 'cloudflare' ? 'https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/compat' : activePreset.defaultBaseUrl || 'https://api.example.com/v1'}
                  value={cfg.providerBaseUrls?.[cfg.provider] ?? (cfg.provider === 'custom' ? cfg.baseUrl || '' : activePreset.defaultBaseUrl || '')}
                  onChange={(e) => {
                    invalidateProviderTest();
                    setCfg({
                      ...cfg,
                      providerBaseUrls: {
                        ...(cfg.providerBaseUrls || {}),
                        [cfg.provider]: e.target.value,
                      },
                      ...(cfg.provider === 'custom' ? { baseUrl: e.target.value } : {}),
                    });
                  }}
                />
              </div>
            )}

            {cfg.provider === 'ollama' && (
              <div className="field full">
                <label>Ollama Server URL</label>
                <input
                  className="input mono"
                  value={cfg.ollamaUrl || 'http://localhost:11434'}
                  onChange={(e) => { invalidateProviderTest(); setCfg({ ...cfg, ollamaUrl: e.target.value }); }}
                />
              </div>
            )}

            <div className="field full">
              <label htmlFor="enable-fallback">
                <input id="enable-fallback" type="checkbox" checked={cfg.provider !== 'demo' && cfg.fallbackEnabled === true} disabled={cfg.provider === 'demo'}
                  onChange={e => { setCfg({ ...cfg, fallbackEnabled: e.target.checked }); if (!e.target.checked) setFallbackError(''); }} />
                {' '}Automatic model fallback (built-in agent)
              </label>
              {cfg.provider === 'demo' && <small>Local Demo Mode never calls another provider. Choose a real provider to enable fallback.</small>}
              <p id="fallback-consent" className="routing-help">Opt in to send conversation and workspace context to your listed providers if the current model is unavailable or rate-limited. Configure only providers you trust and models whose billing you have checked.</p>
              <label htmlFor="fallback-routes">Fallback order (one provider:model per line; up to 5)</label>
              <textarea id="fallback-routes" className="textarea mono" rows={5} disabled={cfg.provider === 'demo' || !cfg.fallbackEnabled}
                aria-invalid={Boolean(fallbackError)} aria-describedby={fallbackError ? "fallback-consent fallback-help fallback-error" : "fallback-consent fallback-help"}
                value={fallbackText} onChange={e => { setFallbackText(e.target.value); setFallbackError(''); }}
                placeholder={'kilo:kilo-auto/free\ncloudflare:dynamic/my-route\nollama:qwen2.5-coder'} />
              <small id="fallback-help">Configure each provider's key and endpoint before enabling fallback. A gateway's own routing can incur charges; set Cloudflare budget limits. Authentication, billing and invalid-request errors stop rather than switch.</small>
              {fallbackError && <span id="fallback-error" className="routing-error" role="alert">{fallbackError}</span>}
            </div>

            <div className="field">
              <label htmlFor="current-workspace-path">Workspace Folder Path</label>
              <input id="current-workspace-path" className="input mono"
                value={settings.resolvedWorkspaceDir || settings.workspaceDir || './sample-workspace'} readOnly />
              <button type="button" className="btn-secondary" onClick={onManageWorkspaces}>Manage workspaces in sidebar</button>
              <small>Use the workspace selector to open or create a project folder.</small>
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
              <label>Runtime Features</label>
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
