import VoiceBar from './VoiceBar.jsx';
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  FolderSearch,
  Layers,
  Loader2,
  Puzzle,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { renderSafeMarkdown } from '../lib/markdown.js';
import DiffViewer from './DiffViewer.jsx';
import MandalaMark from './MandalaMark.jsx';

export const SLASH_COMMANDS = [
  { cmd: '/new', desc: 'Start a fresh conversation' },
  { cmd: '/undo', desc: 'Undo the latest file edit checkpoint' },
  { cmd: '/agents', desc: 'Connect OpenCode, Gemini CLI, Cline & Kilo Code' },
  { cmd: '/plugins', desc: 'Open Plugins & Extension Installer' },
  { cmd: '/skills', desc: 'Open Skills (SKILL.md) manager' },
  { cmd: '/rules', desc: 'Open Rules & Hooks manager' },
  { cmd: '/mcp', desc: 'Open MCP Servers manager' },
  { cmd: '/brand', desc: 'Rename & rebrand your agent studio' },
];

function ToolCallCard({ tc, onApprove }) {
  const hasDiff = Boolean(tc.result && typeof tc.result === 'object' && tc.result.diff);
  const previewDiff = tc.previewDiff?.diff || null;
  const [open, setOpen] = useState(
    tc.status === 'awaiting_approval' || tc.status === 'error' || hasDiff
  );

  useEffect(() => {
    if (tc.status === 'awaiting_approval' || hasDiff) setOpen(true);
  }, [tc.status, hasDiff]);

  const statusIcon =
    tc.status === 'running' ? (
      <Loader2 size={13} className="spin" />
    ) : tc.status === 'done' ? (
      <CheckCircle2 size={13} color="var(--success)" />
    ) : tc.status === 'awaiting_approval' ? (
      <ShieldAlert size={13} color="var(--warning)" />
    ) : (
      <AlertCircle size={13} color="var(--danger)" />
    );

  const added = tc.result?.added || 0;
  const removed = tc.result?.removed || 0;

  return (
    <div className="collapse-card">
      <button className="collapse-head" type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {statusIcon}
        <span className="collapse-title">{tc.name}</span>
        {tc.args?.path && (
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {tc.args.path}
          </span>
        )}
        <span className="collapse-meta">
          {hasDiff && (
            <>
              {added > 0 && <span style={{ color: 'var(--success)' }}>+{added}</span>}
              {removed > 0 && <span style={{ color: 'var(--danger)' }}>-{removed}</span>}
            </>
          )}
          {tc.status === 'awaiting_approval'
            ? 'Needs approval'
            : tc.durationMs !== undefined
              ? `${tc.durationMs}ms`
              : tc.status}
        </span>
      </button>

      {tc.status === 'awaiting_approval' && tc.approvalId && (
        <div className="approval-bar">
          <span>
            Allow <strong>{tc.name}</strong> to run in your workspace?
            {previewDiff && <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>This change will be made:</div>}
          </span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onApprove(tc.approvalId, false)}
          >
            <X size={13} /> Reject
          </button>
          <button
            type="button"
            className="btn-primary auto"
            onClick={() => onApprove(tc.approvalId, true)}
          >
            <Check size={13} /> Approve
          </button>
        </div>
      )}

      {tc.status === 'awaiting_approval' && previewDiff && (
        <div className="collapse-body" style={{ borderTop: 'none', paddingTop: 0 }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 2 }}>Preview — exact change:</div>
          <DiffViewer diff={previewDiff} />
        </div>
      )}

      {open && (
        <div className="collapse-body">
          {hasDiff ? (
            <DiffViewer diff={tc.result.diff} />
          ) : (
            <>
              <div style={{ marginBottom: 6, color: 'var(--text-muted)' }}>Args:</div>
              <div>{JSON.stringify(tc.args || {}, null, 2)}</div>
              {tc.result !== undefined && (
                <>
                  <div style={{ margin: '10px 0 6px', color: 'var(--text-muted)' }}>Result:</div>
                  <div>
                    {typeof tc.result === 'string'
                      ? tc.result
                      : JSON.stringify(tc.result, null, 2)}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ThinkingBlock({ thinking }) {
  const [open, setOpen] = useState(false);
  if (!thinking) return null;
  return (
    <div className="collapse-card">
      <button className="collapse-head" type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <Sparkles size={13} color="var(--accent)" />
        <span style={{ fontSize: 12 }}>Reasoning</span>
      </button>
      {open && <div className="collapse-body thinking-body">{thinking}</div>}
    </div>
  );
}

export default function ChatView({
  voiceReport,
  cloudRuntime,
  pluginTools = [],
  brand,
  settings,
  modes = [],
  onModeChange,
  conversation,
  isRunning,
  onSend,
  onContinue,
  onStop,
  onApprove,
  onSlashNavigate,
  onOpenSettings,
  runStatus,
  skills,
}) {
  const [input, setInput] = useState('');
  const [showSlash, setShowSlash] = useState(false);
  const [mentionQuery, setMentionQuery] = useState(null);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation?.messages?.length, isRunning]);

  const messages = conversation?.messages || [];

  const handleSubmit = (e) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('/') && SLASH_COMMANDS.some((c) => c.cmd === trimmed.split(' ')[0])) {
      onSlashNavigate(trimmed.split(' ')[0]);
      setInput('');
      setShowSlash(false);
      setMentionQuery(null);
      return;
    }
    if (isRunning) return;
    // A synchronous local navigation/run guard rejection must retain the draft.
    if (onSend(trimmed) === false) return;
    setInput('');
    setShowSlash(false);
    setMentionQuery(null);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    } else if (e.key === 'Escape') {
      setShowSlash(false);
      setMentionQuery(null);
    }
  };

  const handleChange = (e) => {
    const val = e.target.value;
    setInput(val);
    setShowSlash(val.startsWith('/') && !val.includes(' '));
    const m = val.match(/(?:^|\s)@([a-z0-9_-]*)$/i);
    setMentionQuery(m ? m[1].toLowerCase() : null);
  };

  const insertSkillMention = (skillName) => {
    setInput((prev) => prev.replace(/@[a-z0-9_-]*$/i, `@${skillName} `));
    setMentionQuery(null);
    inputRef.current?.focus();
  };

  const filteredSlash = SLASH_COMMANDS.filter((c) =>
    c.cmd.startsWith(input.trim().toLowerCase() || '/')
  );
  const matchingSkills =
    mentionQuery === null
      ? []
      : skills.filter(
          (s) => s.enabled && s.name.toLowerCase().includes(mentionQuery)
        );

  const starterPrompts = [
    { icon: <Layers size={14}/>, mode: 'plan', title: 'Plan a feature', sub: 'Map dependencies and acceptance criteria',
      prompt: 'Inspect the project, trace affected files and propose a plan with tests. Do not edit yet. Feature: ' },
    { icon: <Cpu size={14}/>, mode: 'code', title: 'Implement a change', sub: 'Edit, test and report the diff',
      prompt: 'Inspect the relevant code, implement a focused change, run targeted tests and report changes and outstanding checks. Task: ' },
    { icon: <FolderSearch size={14}/>, mode: 'debug', title: 'Fix a bug', sub: 'Reproduce, isolate and add a regression test',
      prompt: 'Reproduce this failure, identify the cause, make a minimal fix and add a regression test. Failure: ' },
    { icon: <Sparkles size={14}/>, mode: 'review', title: 'Review changes', sub: 'Read-only review with file references',
      prompt: 'Review the current diff for regressions and missing tests. Rank findings with file and line references. Do not edit.' },
  ];

  const activeAgentLabel =
    settings.activeAgent && settings.activeAgent !== 'builtin'
      ? `CLI: ${settings.activeAgent}`
      : settings.provider === 'demo'
        ? 'Local Demo Agent'
        : `${settings.provider}: ${settings.model}`;

  return (
    <div className="chat-column">
      <div className="chat-stream">
        <div className="chat-inner">
          {messages.length === 0 ? (
            <div className="welcome-state">
              <MandalaMark size={340} opacity={0.1} className="mandala-backdrop" />
              <div className="welcome-mark">{brand.logoMark || 'N'}</div>
              <div className="welcome-kicker">Your agent workspace</div>
              <h1>{brand.welcomeHeadline}</h1>
              <p>{brand.welcomeSubtitle}</p>
              <div className="devanagari-accent" style={{ fontSize: 12, marginTop: 2 }} aria-hidden="true">
                ॥ नास्वेन ॥
              </div>
              {settings.provider === 'demo' && (
                <div style={{ marginTop: 8 }}>
                  <span className="pill warning">Local Demo Agent — connect a model in Settings for real AI</span>
                </div>
              )}
              <div className="onboarding-card" aria-label="Getting started">
                <div className="onboarding-row">
                  <span className="onboarding-num">1</span>
                  <span>
                    Workspace: <code className="mono">{settings.resolvedWorkspaceDir || settings.workspaceDir || './sample-workspace'}</code> — press{' '}
                    <span className="kbd">Ctrl+O</span> in the desktop app to change it
                  </span>
                </div>
                <div className="onboarding-row">
                  <span className="onboarding-num">2</span>
                  <span>
                    Model: <strong style={{ color: 'var(--text-primary)' }}>{activeAgentLabel}</strong>
                    {onOpenSettings && (
                      <>
                        {' '}·{' '}
                        <button type="button" className="pill pill-btn accent" onClick={onOpenSettings}>
                          Open Settings
                        </button>
                      </>
                    )}
                  </span>
                </div>
                <div className="onboarding-row">
                  <span className="onboarding-num">3</span>
                  <span>
                    Try a prompt below, use <span className="kbd">Ctrl+K</span> for commands, <code className="mono">@skill</code> for
                    skills, <code className="mono">@path/file.js</code> to attach a file
                  </span>
                </div>
              </div>
              <div className="prompt-grid">
                {starterPrompts.map((p) => (
                  <button
                    key={p.title}
                    type="button"
                    className="prompt-card" disabled={isRunning || !modes.some(m => m.id === p.mode)}
                    onClick={() => { if (!input.trim()) setInput(p.prompt); onModeChange?.(p.mode); setShowSlash(false); setMentionQuery(null); inputRef.current?.focus(); }}
                  >
                    <strong>
                      {p.icon} {p.title}
                    </strong>
                    <span>{p.sub}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="msg-user">
                  {m.content}
                </div>
              ) : (
                <div key={m.id} className="msg-assistant">
                  <div className="msg-header">
                    <span className="msg-avatar">{brand.logoMark || 'N'}</span>
                    <strong style={{ color: 'var(--text-primary)' }}>{brand.shortName || brand.appName}</strong>
                    {m.model && <span className="mono message-model" title={(m.provider ? m.provider + ' · ' : '') + m.model}>{m.provider ? m.provider + ' · ' : ''}{m.model}</span>}
                    {m.mode && <span className="pill" style={{ padding: '1px 7px', fontSize: 10.5 }}>{m.mode}</span>}
                  </div>
                  <ThinkingBlock thinking={m.thinking} />
                  {(m.toolCalls || []).map((tc) => (
                    <ToolCallCard key={tc.id} tc={tc} onApprove={onApprove} />
                  ))}
                  {m.content && (
                    <div
                      className="prose"
                      dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(m.content) }}
                    />
                  )}
                  {m.id === messages.at(-1)?.id && m.statusNote && m.continuation?.allowed === true && !isRunning && (settings.activeAgent || 'builtin') === 'builtin' && (
                    <div className="row-gap">
                      <button type="button" className="btn-secondary" onClick={() => onContinue?.(m.id)}>Continue task</button>
                      <small>Review prior tool results; continues with a new bounded turn.</small>
                    </div>
                  )}
                </div>
              )
            )
          )}

          {isRunning && (
            <div className="msg-header" style={{ padding: '4px 0' }} role="status" aria-live="polite">
              <Loader2 size={14} className="spin" color="var(--accent)" />
              <span>{runStatus || `${brand.shortName || brand.appName} is working...`}</span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="composer-wrap">
        <div className="composer-inner">
          {showSlash && filteredSlash.length > 0 && (
            <div className="slash-menu">
              {filteredSlash.map((item) => (
                <button
                  key={item.cmd}
                  type="button"
                  className="slash-item"
                  onClick={() => {
                    onSlashNavigate(item.cmd);
                    setInput('');
                    setShowSlash(false);
                  }}
                >
                  <code>{item.cmd}</code>
                  <span>{item.desc}</span>
                </button>
              ))}
            </div>
          )}

          {mentionQuery !== null && matchingSkills.length > 0 && (
            <div className="slash-menu">
              {matchingSkills.map((sk) => (
                <button
                  key={sk.name}
                  type="button"
                  className="slash-item"
                  onClick={() => insertSkillMention(sk.name)}
                >
                  <code>@{sk.name}</code>
                  <span>{sk.description}</span>
                </button>
              ))}
            </div>
          )}

          <form className="composer-box" onSubmit={handleSubmit}>
            <div className="task-context">
              <span>{cloudRuntime ? 'Private cloud' : 'Workspace'}</span>
              <span>{activeAgentLabel}</span>
              {(!settings.activeAgent || settings.activeAgent === 'builtin') && <details>
                <summary><Puzzle size={12}/> {pluginTools.length} plugin tools</summary>
                <div className="plugin-tools">
                  {pluginTools.map(id => <button key={id} type="button" className="pill pill-btn"
                    disabled={isRunning} onClick={() => { setInput(old => old + ' Use plugin_' + id + (id === 'impact_scan' ? ': ' : ' ')); inputRef.current?.focus(); }}>
                    {id.replaceAll('_',' ')}
                  </button>)}
                  <button type="button" className="pill pill-btn" onClick={() => onSlashNavigate('/plugins')}>Manage plugins</button>
                </div>
              </details>}
            </div>
            <VoiceBar key={JSON.stringify([conversation?.id, settings.activeAgent, settings.activeMode])}
              agent={settings.activeAgent || 'builtin'} busy={isRunning || !conversation}
              input={input} setInput={setInput} submit={onSend} report={voiceReport} skills={skills} />
            <textarea
              ref={inputRef}
              id="chat-composer-input"
              className="composer-input"
              aria-label={`Message ${brand.appName}`}
              placeholder={`Ask ${brand.appName} to inspect, plan or build…`}
              value={input}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              rows={2}
            />
            <div className="composer-bar">
              <div className="composer-hints">
                {modes.length > 0 && (
                  <select
                    aria-label="Agent mode"
                    className="pill pill-btn"
                    style={{ background: 'var(--bg-elevated)', padding: '3px 8px' }}
                    value={settings.activeMode || 'code'}
                    onChange={(e) => onModeChange?.(e.target.value)}
                  >
                    {modes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.badge})
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" className="pill pill-btn model-control" title={`Open model settings, current agent: ${activeAgentLabel}`} aria-label={`Open model settings, current agent: ${activeAgentLabel}`} onClick={onOpenSettings}>
                  <Bot size={11} /><span>{activeAgentLabel}</span>
                </button>
                <span className="pill">
                  {skills.filter((s) => s.enabled).length} skills
                </span>
              </div>
              {isRunning ? (
                <button type="button" className="btn-danger" onClick={onStop}>
                  <Square size={12} fill="currentColor" /> Stop
                </button>
              ) : (
                <button
                  id="chat-send-btn"
                  type="submit"
                  className="btn-primary auto"
                  disabled={!input.trim()}
                >
                  <Send size={13} /> Send
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
