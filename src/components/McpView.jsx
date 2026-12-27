import React, { useEffect, useState } from 'react';
import { Play, Plug, Save, Unplug } from 'lucide-react';
import { apiJson } from '../lib/api.js';

export default function McpView({ customizations, onRefresh, onToast }) {
  const statuses = customizations?.mcpStatuses || [];
  const [configText, setConfigText] = useState(
    JSON.stringify(customizations?.editableMcp || { mcpServers: {} }, null, 2)
  );
  const [busy, setBusy] = useState('');
  const [testResult, setTestResult] = useState(null);

  useEffect(() => {
    setConfigText(JSON.stringify(customizations?.editableMcp || { mcpServers: {} }, null, 2));
  }, [customizations?.editableMcp]);

  const handleSaveConfig = async () => {
    try {
      const parsed = JSON.parse(configText);
      await apiJson('/api/mcp', { method: 'PUT', body: JSON.stringify(parsed) });
      await onRefresh();
      onToast?.('mcp_config.json saved!');
    } catch (err) {
      onToast?.(`Invalid JSON: ${err.message}`);
    }
  };

  const handleConnect = async (name) => {
    setBusy(name);
    try {
      await apiJson(`/api/mcp/${encodeURIComponent(name)}/connect`, { method: 'POST' });
      await onRefresh();
      onToast?.(`Connected to MCP server "${name}"`);
    } catch (err) {
      onToast?.(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleDisconnect = async (name) => {
    setBusy(name);
    try {
      await apiJson(`/api/mcp/${encodeURIComponent(name)}/disconnect`, { method: 'POST' });
      await onRefresh();
      onToast?.(`Disconnected "${name}"`);
    } finally {
      setBusy('');
    }
  };

  const handleTestTool = async (serverName, toolName) => {
    try {
      const args = toolName === 'word_count' ? { text: 'Hello from your custom MCP client!' } : {};
      const res = await apiJson(`/api/mcp/${encodeURIComponent(serverName)}/call`, {
        method: 'POST',
        body: JSON.stringify({ tool: toolName, args }),
      });
      setTestResult({ serverName, toolName, result: res.result });
      onToast?.(`Called ${serverName}:${toolName}`);
    } catch (err) {
      setTestResult({ serverName, toolName, error: err.message });
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-head">
          <div>
            <h1>MCP Servers</h1>
            <p>
              Real Model Context Protocol (JSON-RPC 2.0) client for stdio and HTTP tool servers.
              Connected tools are automatically exposed to the agent as{' '}
              <code className="mono">mcp__server__tool</code>.
            </p>
          </div>
        </div>

        <div className="card-grid">
          {statuses.map((srv) => (
            <div key={srv.name} className="panel-card">
              <div className="panel-card-head">
                <div className="row-gap">
                  <Plug size={15} color="var(--accent)" />
                  <h3 className="mono">{srv.name}</h3>
                </div>
                <span className={`pill ${srv.status === 'connected' ? 'success' : ''}`}>
                  {srv.status}
                </span>
              </div>
              <p>
                {srv.description ||
                  (srv.url ? srv.url : `${srv.command} ${(srv.args || []).join(' ')}`)}
              </p>
              <div className="row-gap">
                {srv.status === 'connected' ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy === srv.name}
                    onClick={() => handleDisconnect(srv.name)}
                  >
                    <Unplug size={13} /> Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary auto"
                    disabled={busy === srv.name}
                    onClick={() => handleConnect(srv.name)}
                  >
                    <Plug size={13} /> {busy === srv.name ? 'Connecting...' : 'Connect'}
                  </button>
                )}
              </div>

              {srv.tools?.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Discovered Tools ({srv.tools.length}):
                  </span>
                  {srv.tools.map((t) => (
                    <div key={t.name} className="step-row" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <div className="mono" style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                          {t.name}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {t.description}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => handleTestTool(srv.name, t.name)}
                      >
                        <Play size={11} /> Test
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {testResult && (
          <div className="panel-card">
            <div className="panel-card-head">
              <h3>
                MCP Tool Result: <code className="mono">{testResult.serverName}.{testResult.toolName}</code>
              </h3>
              <button type="button" className="btn-secondary" onClick={() => setTestResult(null)}>
                Dismiss
              </button>
            </div>
            <div className="collapse-body">
              {JSON.stringify(testResult.result || testResult.error, null, 2)}
            </div>
          </div>
        )}

        <div className="panel-card">
          <div className="panel-card-head">
            <h3>Configuration (<code className="mono">extensions/mcp_config.json</code>)</h3>
            <button type="button" className="btn-primary auto" onClick={handleSaveConfig}>
              <Save size={13} /> Save mcp_config.json
            </button>
          </div>
          <textarea
            className="textarea"
            style={{ minHeight: 200 }}
            value={configText}
            onChange={(e) => setConfigText(e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
