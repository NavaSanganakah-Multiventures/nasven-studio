import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  FolderGit2,
  ChevronRight,
  Menu,
  MessageSquare,
  Palette,
  PanelRight,
  Plug,
  Plus,
  Puzzle,
  ScrollText,
  Search,
  PanelLeftClose,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiJson, streamChat } from './lib/api.js';
import { filterConversations } from './lib/workspace-view.js';
import { editorSessionFor, hasUnsavedEditorWork } from './lib/editor-session.js';
import { beginNavigation, beginTurn, canStartWorkspaceAction, updateRunConversation } from './lib/run-state.js';
import { startStep, finishStep, closePendingActivity, settleCompletedTurn, hookActivity } from './lib/activity.js';
import ChatView, { SLASH_COMMANDS } from './components/ChatView.jsx';
import AuxPane from './components/AuxPane.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import StatusBar from './components/StatusBar.jsx';
import ShortcutHelp from './components/ShortcutHelp.jsx';
import AgentsView from './components/AgentsView.jsx';
import PluginsView from './components/PluginsView.jsx';
import SkillsView from './components/SkillsView.jsx';
import RulesHooksView from './components/RulesHooksView.jsx';
import McpView from './components/McpView.jsx';
import SettingsBrandView from './components/SettingsBrandView.jsx';

export default function App() {
  const [brand, setBrand] = useState({
    appName: 'Nasven Studio',
    shortName: 'Nasven',
    tagline: 'Your Own Modular AI Agent Workspace',
    logoMark: 'N',
    accentColor: '#d97706',
    theme: 'dark',
    motifEnabled: true,
    configDirName: '.nasven',
    welcomeHeadline: 'What would you like to build today?',
    welcomeSubtitle: 'Modular plugins, progressive skills, lifecycle hooks, MCP servers, and live artifacts.',
  });
  const [settings, setSettings] = useState({
    provider: 'demo',
    model: 'demo-smart-agent',
    permissionMode: 'ask',
    activeMode: 'code',
    activeAgent: 'builtin',
    workspaceDir: './sample-workspace',
  });
  const [modes, setModes] = useState([]);
  const [customizations, setCustomizations] = useState({
    plugins: [],
    skills: [],
    rules: [],
    hooks: [],
    hookEvents: [],
    mcpStatuses: [],
  });
  const [convList, setConvList] = useState([]);
  const [activeConv, setActiveConv] = useState(null);
  const [workspaceDraft, setWorkspaceDraft] = useState('');
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const workspaceSwitchingRef = useRef(false);
  const workspaceSelectRef = useRef(null);
  const editorSessions = useRef(new Map());
  const [page, setPage] = useState('workspace');
  const [auxTab, setAuxTab] = useState('overview');
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 720);
  const [auxOpen, setAuxOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 1080);
  const [reviewExpanded, setReviewExpanded] = useState(false);
  const [conversationQuery, setConversationQuery] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [toast, setToast] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const [activityLog, setActivityLog] = useState([]);
  const [runStatus, setRunStatus] = useState('');
  const runRef = useRef(null);
  const navigationRef = useRef(true); // initial load owns conversation selection
  const sidebarToggleRef = useRef(null);
  const auxToggleRef = useRef(null);
  const sidebarCloseRef = useRef(null);
  const conversationSearchRef = useRef(null);
  const previousSidebarOpen = useRef(sidebarOpen);

  useEffect(() => {
    if (previousSidebarOpen.current === sidebarOpen) return;
    previousSidebarOpen.current = sidebarOpen;
    if (!window.matchMedia('(max-width: 720px)').matches) return;
    const target = sidebarOpen ? sidebarCloseRef.current : sidebarToggleRef.current;
    target?.focus();
  }, [sidebarOpen]);

  const pushActivity = useCallback((entry) => {
    setActivityLog((prev) => [...prev.slice(-199), { id: crypto.randomUUID(), ts: Date.now(), ...entry }]);
  }, []);

  const updateActivityForTool = useCallback((toolCall, status, detail) => {
    setActivityLog((prev) => {
      const idx = prev.findIndex((a) => a.toolCallId === toolCall?.id);
      const next = { ...prev[idx], status, detail: detail ?? prev[idx]?.detail };
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...next, label: toolCall.name || next.label };
        return copy;
      }
      return [
        ...prev.slice(-199),
        { id: crypto.randomUUID(), ts: Date.now(), kind: 'tool', toolCallId: toolCall?.id, label: toolCall?.name || 'tool', status, detail: detail || '' },
      ];
    });
  }, []);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 3000);
  }, []);

  // Browser/Electron reload or exit is the only transition that can actually
  // destroy our in-memory drafts. Let the host show its native unsaved warning.
  useEffect(() => {
    const warn = event => {
      if (!hasUnsavedEditorWork(editorSessions.current)) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // Apply live white-label branding to DOM
  useEffect(() => {
    document.title = `${brand.appName} — ${brand.tagline || 'AI Agent Workspace'}`;
    document.documentElement.setAttribute('data-theme', brand.theme || 'dark');
    document.documentElement.setAttribute('data-motif', brand.motifEnabled === false ? 'off' : 'on');
    if (brand.accentColor) {
      document.documentElement.style.setProperty('--accent', brand.accentColor);
    }
  }, [brand]);

  const refreshCustomizations = useCallback(async () => {
    const data = await apiJson('/api/customizations');
    setCustomizations(data);
  }, []);

  const refreshConvList = useCallback(async () => {
    const list = await apiJson('/api/conversations');
    setConvList(list);
    return list;
  }, []);

  const loadConversation = useCallback(async (id) => {
    const conv = await apiJson(`/api/conversations/${id}`);
    setActiveConv(conv);
    setPage('workspace');
    setActivityLog([]);
    setRunStatus('');
  }, []);

  // Initial load
  useEffect(() => {
    (async () => {
      try {
        const [b, s, cust, list, m] = await Promise.all([
          apiJson('/api/brand'),
          apiJson('/api/settings'),
          apiJson('/api/customizations'),
          apiJson('/api/conversations'),
          apiJson('/api/modes'),
        ]);
        setBrand(b);
        setSettings(s);
        setCustomizations(cust);
        setConvList(list);
        setModes(m.modes || []);
        if (list.length > 0) {
          const full = await apiJson(`/api/conversations/${list[0].id}`);
          setActiveConv(full);
        } else {
          const created = await apiJson('/api/conversations', {
            method: 'POST',
            body: JSON.stringify({ title: 'Welcome Chat' }),
          });
          setActiveConv(created);
          setConvList([created]);
        }
      } catch (err) {
        showToast(err.message);
      } finally { navigationRef.current = false; }
    })();
  }, [showToast]);

  const applyWorkspaceSettings = useCallback(async (updated) => {
    const oldPath = settings.resolvedWorkspaceDir || settings.workspaceDir;
    const newPath = updated.resolvedWorkspaceDir || updated.workspaceDir;
    if (oldPath === newPath) { setSettings(updated); return; }
    setActiveConv(null);
    setConvList([]);
    setConversationQuery('');
    setActivityLog([]);
    setRunStatus('');
    setSettings(updated);
    const list = await refreshConvList();
    if (list.length) {
      await loadConversation(list[0].id);
    } else {
      const created = await apiJson('/api/conversations', {
        method: 'POST', body: JSON.stringify({ title: 'New Conversation' }),
      });
      setActiveConv(created);
      await refreshConvList();
    }
    setPage('workspace');
    await refreshCustomizations();
  }, [settings.resolvedWorkspaceDir, settings.workspaceDir, refreshConvList, loadConversation, refreshCustomizations]);

  const switchWorkspace = useCallback(async (folderPath) => {
    if (!folderPath?.trim()) return;
    if (!canStartWorkspaceAction(runRef, navigationRef, workspaceSwitchingRef)) { showToast('Wait for the current turn or workspace action to finish before switching workspace.'); return; }
    const currentEditor = editorSessionFor(editorSessions.current, settings.resolvedWorkspaceDir || settings.workspaceDir);
    const editorLease = currentEditor.beginExclusive();
    if (!editorLease) { showToast('Wait for the current file request to finish before switching workspace.'); return; }
    workspaceSwitchingRef.current = true;
    setSwitchingWorkspace(true);
    try {
      const updated = await apiJson('/api/settings', { method: 'PUT', body: JSON.stringify({ workspaceDir: folderPath.trim() }) });
      await applyWorkspaceSettings(updated);
      setWorkspaceDraft('');
      showToast('Workspace opened');
    } catch (err) { showToast(err.message); }
    finally { currentEditor.finishExclusive(editorLease); workspaceSwitchingRef.current = false; setSwitchingWorkspace(false); }
  }, [settings.resolvedWorkspaceDir, settings.workspaceDir, applyWorkspaceSettings, showToast]);

  // Native menu and sidebar use the same workspace switch path.
  useEffect(() => {
    if (!window.desktopAPI?.onWorkspaceSelected) return undefined;
    return window.desktopAPI.onWorkspaceSelected(switchWorkspace);
  }, [switchWorkspace]);

  const createNewConversation = useCallback(async () => {
    const created = await apiJson('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ title: 'New Conversation' }),
    });
    setActiveConv(created);
    setConversationQuery('');
    await refreshConvList();
    setPage('workspace');
    setActivityLog([]);
    setRunStatus('');
  }, [refreshConvList]);

  const withConversationNavigation = useCallback(async (action) => {
    if (!beginNavigation(runRef, navigationRef, workspaceSwitchingRef)) {
      showToast('Wait for the current turn or workspace action to finish.');
      return;
    }
    try { await action(); }
    catch (err) { showToast(err.message); }
    finally { navigationRef.current = false; }
  }, [showToast]);

  const handleNewConversation = useCallback(() => withConversationNavigation(createNewConversation), [withConversationNavigation, createNewConversation]);
  const handleOpenConversation = useCallback(id => withConversationNavigation(() => loadConversation(id)), [withConversationNavigation, loadConversation]);

  const handleDeleteConversation = async (e, id) => {
    e.stopPropagation();
    const deleteButton = e.currentTarget;
    await withConversationNavigation(async () => {
      await apiJson(`/api/conversations/${id}`, { method: 'DELETE' });
      // Keep keyboard focus in the conversation list when its button disappears.
      if (document.activeElement === deleteButton) conversationSearchRef.current?.focus();
      const list = await refreshConvList();
      if (activeConv?.id === id) {
        if (list.length > 0) {
          await loadConversation(list[0].id);
        } else {
          await createNewConversation();
        }
      }
    });
  };

  const handleSend = (text, continuationId) => {
    const run = beginTurn(runRef, navigationRef, workspaceSwitchingRef, activeConv?.id);
    if (!run) {
      showToast('Wait for the current turn or workspace action to finish before sending.');
      return false;
    }
    setIsRunning(true);
    const updateConversationForRun = update => setActiveConv(previous => updateRunConversation(previous, run, update));

    void (async () => {
      try {
        await streamChat(
          run.conversationId,
          text,
          (event, data) => {
            if (runRef.current !== run) return;
            if (event === 'user_message') {
              updateConversationForRun((prev) =>
                prev
                  ? {
                      ...prev,
                      title: data.title || prev.title,
                      messages: [...(prev.messages || []), data.message],
                    }
                  : prev
              );
              refreshConvList();
            } else if (event === 'assistant_message') {
              updateConversationForRun((prev) =>
                prev ? { ...prev, messages: [...(prev.messages || []), data.message] } : prev
              );
            } else if (event === 'status') {
              const label = `Step ${data.step || ''} · thinking…`.trim();
              setRunStatus(label);
              setActivityLog((prev) => startStep(prev, data.step, (entry) => ({ id: crypto.randomUUID(), ts: Date.now(), ...entry })));
            } else if (event === 'provider_fallback') {
              const label = `Model fallback: ${data.from.provider}/${data.from.model} → ${data.to.provider}/${data.to.model} (HTTP ${data.status}${data.reason ? ': ' + data.reason : ''}${data.code ? ', ' + data.code : ''}${data.retryAfter ? ', retry after ' + data.retryAfter : ''})`;
              setRunStatus(label);
              pushActivity({ kind: 'status', label, status: 'info' });
            } else if (event === 'step_finished') {
              setActivityLog((prev) => finishStep(prev, data.step, data.status));
            } else if (event === 'thinking') {
              setRunStatus('Thinking…');
            } else if (event === 'assistant_text') {
              setRunStatus('Writing reply…');
            } else if (event === 'stopped') {
              setRunStatus('Stopped');
              setActivityLog((prev) => closePendingActivity(prev, 'stopped'));
              pushActivity({ kind: 'status', label: data.reason || 'Stopped', status: 'stopped' });
              if (data.conversation) updateConversationForRun(() => data.conversation);
            } else if (event === 'tool_start' || event === 'tool_approval_required') {
              updateActivityForTool(
                data.toolCall,
                event === 'tool_approval_required' ? 'awaiting' : 'running',
                data.toolCall?.args?.path || ''
              );
              setRunStatus(event === 'tool_approval_required' ? `Approval needed: ${data.toolCall?.name}` : `Running ${data.toolCall?.name}…`);
              updateConversationForRun((prev) => {
                if (!prev) return prev;
                const msgs = prev.messages.map((m) => {
                  if (m.id !== data.messageId) return m;
                  const existing = (m.toolCalls || []).filter((t) => t.id !== data.toolCall.id);
                  return { ...m, toolCalls: [...existing, data.toolCall] };
                });
                return { ...prev, messages: msgs };
              });
            } else if (event === 'tool_result') {
              updateActivityForTool(
                data.toolCall,
                data.toolCall?.status === 'error' || data.toolCall?.status === 'rejected' ? 'error' : 'done',
                data.toolCall?.args?.path || ''
              );
              updateConversationForRun((prev) => {
                if (!prev) return prev;
                const msgs = prev.messages.map((m) => {
                  if (m.id !== data.messageId) return m;
                  const existing = (m.toolCalls || []).filter((t) => t.id !== data.toolCall.id);
                  return { ...m, toolCalls: [...existing, data.toolCall] };
                });
                return { ...prev, messages: msgs };
              });
            } else if (event === 'steps_update') {
              updateConversationForRun((prev) => (prev ? { ...prev, steps: data.steps } : prev));
              setAuxTab('tasks');
            } else if (event === 'artifact_created') {
              pushActivity({ kind: 'artifact', label: `Artifact · ${data.artifact.title}`, status: 'done' });
              updateConversationForRun((prev) =>
                prev ? { ...prev, artifacts: [data.artifact, ...(prev.artifacts || [])] } : prev
              );
              setAuxTab('artifacts');
              setAuxOpen(true);
              showToast(`Artifact created: ${data.artifact.title}`);
            } else if (event === 'subagent_update') {
              updateConversationForRun((prev) => {
                if (!prev) return prev;
                const list = [...(prev.subagents || [])];
                const idx = list.findIndex((s) => s.id === data.subagent.id);
                if (idx >= 0) list[idx] = data.subagent;
                else list.unshift(data.subagent);
                return { ...prev, subagents: list };
              });
              setAuxTab('subagents');
            } else if (event === 'assistant_delta') {
              updateConversationForRun((prev) => {
                if (!prev) return prev;
                const msgs = prev.messages.map((m) =>
                  m.id === data.messageId ? { ...m, content: (m.content || '') + data.delta } : m
                );
                return { ...prev, messages: msgs };
              });
            } else if (event === 'checkpoint_created') {
              pushActivity({ kind: 'checkpoint', label: `Checkpoint · ${data.checkpoint.path}`, status: 'done' });
              showToast(`Checkpoint saved: ${data.checkpoint.path}`);
            } else if (event === 'hook_event') {
              pushActivity(hookActivity(data));
              refreshCustomizations();
            } else if (event === 'done' && data.conversation) {
              setRunStatus('');
              setActivityLog(settleCompletedTurn);
              pushActivity({ kind: 'status', label: 'Turn ended · response received', status: 'done' });
              updateConversationForRun(() => data.conversation);
              refreshConvList();
            } else if (event === 'incomplete' && data.conversation) {
              setRunStatus('Turn incomplete');
              setActivityLog((prev) => closePendingActivity(prev, 'incomplete'));
              pushActivity({ kind: 'status', label: 'Turn incomplete', status: 'incomplete', detail: data.message });
              updateConversationForRun(() => data.conversation);
              refreshConvList();
            } else if (event === 'error') {
              setRunStatus(data.conversation ? 'Turn incomplete' : '');
              if (data.conversation) updateConversationForRun(() => data.conversation);
              setActivityLog((prev) => closePendingActivity(prev, 'error'));
              pushActivity({ kind: 'status', label: data.message || 'Error', status: 'error' });
              showToast(data.message || 'Error during turn');
            }
          },
          run.controller.signal, continuationId
        );
      } catch (err) {
        setActivityLog((prev) => closePendingActivity(prev, err.name === 'AbortError' ? 'stopped' : 'error'));
        if (err.name !== 'AbortError') {
          showToast(err.message);
        }
      } finally {
        if (runRef.current === run) {
          runRef.current = null;
          setActivityLog((prev) => closePendingActivity(prev, 'incomplete'));
          setIsRunning(false);
          setRunStatus((prev) => (['Stopped', 'Turn incomplete'].includes(prev) ? prev : ''));
        }
      }
    })();
    return true;
  };

  const handleStop = async () => {
    const run = runRef.current;
    if (!run || run.stopRequested) return;
    run.stopRequested = true;
    setRunStatus('Stopping…');
    try {
      const result = await apiJson(`/api/conversations/${run.conversationId}/stop`, { method: 'POST' });
      if (!result.stopped && runRef.current === run) {
        run.stopRequested = false;
        setRunStatus(previous => previous === 'Stopping…' ? 'Running…' : previous);
        showToast('Stop not accepted yet. Please try again.');
      }
    } catch (err) {
      if (runRef.current === run) {
        run.stopRequested = false;
        setRunStatus(previous => previous === 'Stopping…' ? 'Running…' : previous);
        showToast(err.message);
      }
    }
    // Keep the streaming connection and UI lock until the server sends a terminal
    // event and closes. An already executing command may take time to settle.
  };

  const handleApprove = async (approvalId, approved) => {
    try {
      await apiJson(`/api/approvals/${approvalId}`, {
        method: 'POST',
        body: JSON.stringify({ approved }),
      });
    } catch (err) {
      showToast(err.message);
    }
  };

  const togglePermissionMode = async () => {
    const next = settings.permissionMode === 'ask' ? 'auto' : 'ask';
    const updated = await apiJson('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ permissionMode: next }),
    });
    setSettings(updated);
    showToast(`Permission mode: ${next === 'ask' ? 'Ask before writes/commands' : 'Full Auto'}`);
  };

  const handleModeChange = async (nextMode) => {
    try {
      const updated = await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ activeMode: nextMode }),
      });
      setSettings(updated);
      showToast(`Mode: ${nextMode}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleUndo = async () => {
    if (!activeConv || workspaceSwitchingRef.current) return;
    const session = editorSessionFor(editorSessions.current, settings.resolvedWorkspaceDir || settings.workspaceDir);
    const editorLease = session.beginExclusive({ requireClean: true });
    if (!editorLease) {
      showToast('Save or discard the current editor draft, or wait for the current file request, before undo.');
      return;
    }
    try {
      const res = await apiJson(`/api/conversations/${activeConv.id}/undo`, { method: 'POST' });
      if (res.ok) {
        // Clearing the matching clean view prevents any pre-undo contents from
        // being saved back. A different open file is unaffected.
        session.finishExclusive(editorLease, { clear: session.getSnapshot().path === res.path });
        showToast(`Undid ${res.path} (${res.action})`);
      } else showToast(res.message || 'Nothing to undo');
    } catch (err) {
      showToast(err.message);
    } finally { session.finishExclusive(editorLease); }
  };

  const handleSlashNavigate = (cmd) => {
    if (cmd === '/new') handleNewConversation();
    else if (cmd === '/undo') handleUndo();
    else if (cmd === '/agents') setPage('agents');
    else if (cmd === '/plugins') setPage('plugins');
    else if (cmd === '/skills') setPage('skills');
    else if (cmd === '/rules') setPage('rules');
    else if (cmd === '/mcp') setPage('mcp');
    else if (cmd === '/brand') setPage('settings');
  };

  const cycleMode = useCallback(() => {
    if (!modes.length) return;
    const idx = modes.findIndex((m) => m.id === settings.activeMode);
    const next = modes[(idx + 1) % modes.length];
    if (next) handleModeChange(next.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modes, settings.activeMode]);

  // Global keyboard shortcuts (v1.4.0)
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (mod && k === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (mod && k === 'j') {
        e.preventDefault();
        setAuxOpen((v) => !v);
      } else if (mod && k === 'n') {
        e.preventDefault();
        handleNewConversation();
      } else if (e.key === '?' && !mod) {
        const t = e.target;
        const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
        if (!typing) {
          e.preventDefault();
          setShortcutHelpOpen((v) => !v);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleNewConversation]);

  const connectedMcpCount = (customizations.mcpStatuses || []).filter(
    (m) => m.status === 'connected'
  ).length;

  const paletteItems = [
    { id: 'p-workspace', title: 'Workspace', group: 'Navigate', hint: 'Chat & agent', run: () => setPage('workspace') },
    { id: 'p-agents', title: 'External Agents (ACP / CLI)', group: 'Navigate', hint: 'OpenCode · Gemini · Cline · Kilo', run: () => setPage('agents') },
    { id: 'p-plugins', title: 'Plugins & Extensions', group: 'Navigate', hint: `${customizations.plugins.length} installed`, run: () => setPage('plugins') },
    { id: 'p-skills', title: 'Skills Library', group: 'Navigate', hint: `${customizations.skills.length} skills`, run: () => setPage('skills') },
    { id: 'p-rules', title: 'Rules & Hooks', group: 'Navigate', hint: `${customizations.rules.length} rules`, run: () => setPage('rules') },
    { id: 'p-mcp', title: 'MCP Servers', group: 'Navigate', hint: `${connectedMcpCount}/${customizations.mcpStatuses?.length || 0} connected`, run: () => setPage('mcp') },
    { id: 'p-settings', title: 'Settings & Brand', group: 'Navigate', hint: 'Models, keys, theme', run: () => setPage('settings') },
    { id: 'a-new', title: 'New conversation', group: 'Actions', hint: 'Ctrl+N', run: () => handleNewConversation() },
    { id: 'a-undo', title: 'Undo last file edit (/undo)', group: 'Actions', hint: 'Checkpoint restore', run: () => handleUndo() },
    { id: 'a-stop', title: 'Stop current run', group: 'Actions', hint: isRunning ? 'running' : 'idle', run: () => handleStop() },
    { id: 'a-sidebar', title: 'Toggle explorer sidebar', group: 'Actions', hint: 'Ctrl+B', run: () => setSidebarOpen((v) => !v) },
    { id: 'a-aux', title: 'Toggle auxiliary pane', group: 'Actions', hint: 'Ctrl+J', run: () => setAuxOpen((v) => !v) },
    { id: 'a-mode', title: `Cycle agent mode (now: ${settings.activeMode || 'code'})`, group: 'Actions', hint: modes.map((m) => m.id).join(' · '), run: () => cycleMode() },
    { id: 'a-perm', title: 'Toggle permission mode (Ask / Full Auto)', group: 'Actions', hint: settings.permissionMode, run: () => togglePermissionMode() },
    { id: 'a-shortcuts', title: 'Keyboard shortcuts', group: 'Actions', hint: '?', run: () => setShortcutHelpOpen(true) },
    ...(SLASH_COMMANDS || []).map((s) => ({
      id: `s-${s.cmd}`,
      title: s.cmd,
      group: 'Slash commands',
      hint: s.desc,
      run: () => handleSlashNavigate(s.cmd),
    })),
    ...convList.map((c) => ({
      id: `c-${c.id}`,
      title: c.title || 'Untitled',
      group: 'Conversations',
      hint: activeConv?.id === c.id ? 'open' : 'switch',
      run: () => handleOpenConversation(c.id),
    })),
  ];

  const pageTitle = {
    workspace: activeConv?.title || brand.appName,
    agents: 'External Agents (ACP / CLI)',
    plugins: 'Plugins & Extensions',
    skills: 'Skills Library',
    rules: 'Rules & Hooks',
    mcp: 'MCP Servers',
    settings: 'Settings & Brand',
  }[page];
  const closeAuxPane = () => {
    setAuxOpen(false);
    auxToggleRef.current?.focus();
  };
  const visibleConversations = filterConversations(convList, conversationQuery);
  const workspacePath = settings.resolvedWorkspaceDir || settings.workspaceDir || './sample-workspace';
  const workspaceName = workspacePath.split(/[/\\]+/).filter(Boolean).at(-1) || 'Workspace';

  return (
    <div className="app-shell studio-workbench">
      <div className="app-row">
      {/* LEFT SIDEBAR */}
      <aside id="project-sidebar" aria-label="Projects and conversations" className={`sidebar ${sidebarOpen ? '' : 'collapsed'}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">{brand.logoMark || 'N'}</div>
          <div className="brand-text">
            <div className="brand-name">{brand.appName}</div>
            <div className="brand-tagline">{brand.tagline}</div>
          </div>
          <button type="button" className="icon-btn sidebar-close" ref={sidebarCloseRef} aria-label="Close sidebar" title="Close sidebar" onClick={() => setSidebarOpen(false)}><PanelLeftClose size={16} /></button>
        </div>

        <div className="sidebar-scroll">
        <div className="sidebar-kicker">Projects</div>
        <div className="workspace-identity" title={workspacePath}>
          <FolderGit2 size={18} />
          <div><small>Current workspace</small><strong>{workspaceName}</strong></div>
        </div>
        <div className="workspace-switcher">
          <label htmlFor="workspace-select">Saved workspaces</label>
          <select id="workspace-select" ref={workspaceSelectRef} className="select" value={workspacePath} disabled={isRunning} aria-disabled={isRunning || switchingWorkspace}
            onChange={e => switchWorkspace(e.target.value)}>
            {(settings.workspaces?.length ? settings.workspaces : [workspacePath]).map(folder => (
              <option key={folder} value={folder} title={folder}>{folder.split(/[/\\]+/).filter(Boolean).at(-1) || folder} — {folder}</option>
            ))}
          </select>
          <form className="workspace-create" onSubmit={e => { e.preventDefault(); switchWorkspace(workspaceDraft); }}>
            <label htmlFor="workspace-path">Open or create workspace folder</label>
            <input id="workspace-path" className="input" value={workspaceDraft} placeholder="Folder path"
              onChange={e => setWorkspaceDraft(e.target.value)} disabled={isRunning || switchingWorkspace} />
            <div className="row-gap">
              <button type="submit" className="btn-secondary" disabled={isRunning || switchingWorkspace || !workspaceDraft.trim()}>Open / create</button>
              {window.desktopAPI?.selectFolder && <button type="button" className="btn-secondary"
                disabled={isRunning || switchingWorkspace} onClick={async () => {
                  const chosen = await window.desktopAPI.selectFolder();
                  if (chosen) await switchWorkspace(chosen);
                }}>Browse…</button>}
            </div>
          </form>
        </div>
        <div className="sidebar-action">
          <button
            id="new-conversation-btn"
            type="button"
            className="btn-primary"
            onClick={handleNewConversation}
            disabled={isRunning || switchingWorkspace}
          >
            <Plus size={15} /> New conversation
          </button>
        </div>



        <div className="sidebar-section-label">
          <span>Conversations</span>
          <span aria-live="polite" aria-atomic="true">{conversationQuery.trim() ? `${visibleConversations.length} of ${convList.length} conversations` : `${convList.length} ${convList.length === 1 ? 'conversation' : 'conversations'}`}</span>
        </div>

        <label className="conversation-search">
          <Search size={14} aria-hidden="true" />
          <input ref={conversationSearchRef} aria-label="Search conversations" placeholder="Find a conversation" value={conversationQuery} onChange={(e) => setConversationQuery(e.target.value)} />
        </label>
        <div className="conv-list">
          {visibleConversations.length === 0 && <p className="conversation-empty">{conversationQuery.trim() ? 'No matching conversations' : 'No conversations yet'}</p>}
          {visibleConversations.map((c) => (
            <div key={c.id} className={`conv-item ${activeConv?.id === c.id && page === 'workspace' ? 'active' : ''}`}>
              <button type="button" className="conv-open" aria-label={`Open conversation ${c.title || 'Untitled'}`} aria-current={activeConv?.id === c.id && page === 'workspace' ? 'true' : undefined} onClick={() => handleOpenConversation(c.id)} disabled={isRunning || switchingWorkspace}>
                <MessageSquare size={13} style={{ flexShrink: 0 }} />
                <span className="conv-title">{c.title || 'Untitled'}</span>
              </button>
              <button type="button" className="conv-del" aria-label={`Delete conversation ${c.title || 'Untitled'}`} title="Delete conversation" onClick={(e) => handleDeleteConversation(e, c.id)} disabled={isRunning || switchingWorkspace}>
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>

        <nav className="sidebar-nav" aria-label="Studio navigation">
          <div className="nav-section-title">Studio</div>
          <button
            type="button"
            className={`nav-item ${page === 'workspace' ? 'active' : ''}`}
            aria-current={page === 'workspace' ? 'page' : undefined}
            onClick={() => setPage('workspace')}
          >
            <MessageSquare size={15} /> Workspace
          </button>
          <button
            type="button"
            className={`nav-item ${page === 'agents' ? 'active' : ''}`}
            aria-current={page === 'agents' ? 'page' : undefined}
            onClick={() => setPage('agents')}
          >
            <Bot size={15} /> Agents
            {settings.activeAgent && settings.activeAgent !== 'builtin' && (
              <span className="nav-badge">{settings.activeAgent}</span>
            )}
          </button>
          <div className="nav-section-title customizations-label">Customizations</div>
          <button
            type="button"
            className={`nav-item ${page === 'plugins' ? 'active' : ''}`}
            aria-current={page === 'plugins' ? 'page' : undefined}
            onClick={() => setPage('plugins')}
          >
            <Puzzle size={15} /> Plugins
            <span className="nav-badge">{customizations.plugins.length}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${page === 'skills' ? 'active' : ''}`}
            aria-current={page === 'skills' ? 'page' : undefined}
            onClick={() => setPage('skills')}
          >
            <BookOpen size={15} /> Skills
            <span className="nav-badge">{customizations.skills.length}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${page === 'rules' ? 'active' : ''}`}
            aria-current={page === 'rules' ? 'page' : undefined}
            onClick={() => setPage('rules')}
          >
            <ScrollText size={15} /> Rules &amp; Hooks
            <span className="nav-badge">{customizations.rules.length}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${page === 'mcp' ? 'active' : ''}`}
            aria-current={page === 'mcp' ? 'page' : undefined}
            onClick={() => setPage('mcp')}
          >
            <Plug size={15} /> MCP Servers
            <span className="nav-badge">
              {connectedMcpCount}/{customizations.mcpStatuses?.length || 0}
            </span>
          </button>
          <button
            type="button"
            className={`nav-item ${page === 'settings' ? 'active' : ''}`}
            aria-current={page === 'settings' ? 'page' : undefined}
            onClick={() => setPage('settings')}
          >
            <Palette size={15} /> Settings &amp; Brand
          </button>
        </nav>

        </div>
        <div className="sidebar-footer">
          <span
            className={`status-dot ${
              settings.activeAgent !== 'builtin' || settings.provider !== 'demo' ? 'on' : 'warn'
            }`}
          />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {settings.activeAgent && settings.activeAgent !== 'builtin'
              ? `Agent CLI: ${settings.activeAgent}`
              : settings.provider === 'demo'
                ? 'Local Demo Mode'
                : `${settings.provider} · ${settings.model}`}
          </span>
        </div>
      </aside>

      {/* MAIN AREA */}
      <main className="main-area">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSidebarOpen((v) => !v)}
            ref={sidebarToggleRef}
            title="Toggle sidebar"
            aria-label="Toggle sidebar"
            aria-expanded={sidebarOpen}
            aria-controls="project-sidebar"
          >
            <Menu size={17} />
          </button>

          <div className="workbench-heading">
            <span className="workbench-breadcrumb" title={workspacePath}>
              <FolderGit2 size={13} aria-hidden="true" /><span>{workspaceName}</span>
              <ChevronRight size={12} aria-hidden="true" />
            </span>
            <div className="topbar-title" title={pageTitle}>{pageTitle}</div>
          </div>

          <div className="topbar-spacer" />
          <button type="button" className="workbench-command icon-btn" onClick={() => setPaletteOpen(true)}
            aria-label="Search commands (open command palette)" title="Command palette (Ctrl+K)">
            <Search size={15} aria-hidden="true" /><span>Search commands</span><kbd className="kbd">Ctrl+K</kbd>
          </button>

          <button
            type="button"
            className={`pill pill-btn ${settings.permissionMode === 'ask' ? 'accent' : 'warning'}`}
            onClick={togglePermissionMode}
            title="Switch permission mode"
          >
            <ShieldCheck size={12} />
            {settings.permissionMode === 'ask' ? 'Ask Mode' : 'Full Auto'}
          </button>

          {page === 'workspace' && (
            <button
              type="button"
              className={`icon-btn ${auxOpen ? 'active' : ''}`}
              ref={auxToggleRef}
              onClick={() => setAuxOpen((v) => !v)}
              title="Toggle overview and workspace panels"
              aria-label="Toggle overview and workspace panels"
              aria-expanded={auxOpen}
              aria-controls={auxOpen ? 'workspace-inspector' : undefined}
            >
              <PanelRight size={17} />
            </button>
          )}
        </header>

        {page === 'workspace' ? (
          <div className={`workspace-body ${auxOpen && reviewExpanded ? 'review-expanded' : ''}`}>
            <ChatView
              brand={brand}
              settings={settings}
              modes={modes}
              onModeChange={handleModeChange}
              conversation={activeConv}
              isRunning={isRunning}
              onSend={handleSend}
              onContinue={id => handleSend('Continue unfinished task', id)}
              onStop={handleStop}
              onApprove={handleApprove}
              onSlashNavigate={handleSlashNavigate}
              onOpenSettings={() => setPage('settings')}
              runStatus={runStatus}
              skills={customizations.skills}
            />
            {auxOpen && (
              <AuxPane
                key={workspacePath}
                conversation={activeConv}
                editorSession={editorSessionFor(editorSessions.current, workspacePath)}
                editorBlocked={switchingWorkspace}
                activeTab={auxTab}
                setActiveTab={setAuxTab}
                onToast={showToast}
                mobileOpen={auxOpen}
                expanded={reviewExpanded}
                onToggleExpanded={() => setReviewExpanded(v => !v)}
                onClose={closeAuxPane}
                activityLog={activityLog}
                runStatus={runStatus}
              />
            )}
          </div>
        ) : page === 'agents' ? (
          <AgentsView
            settings={settings}
            onSettingsSaved={(s) => setSettings(s)}
            onRefreshCustomizations={refreshCustomizations}
            onToast={showToast}
          />
        ) : page === 'plugins' ? (
          <PluginsView
            customizations={customizations}
            onRefresh={refreshCustomizations}
            onToast={showToast}
          />
        ) : page === 'skills' ? (
          <SkillsView
            customizations={customizations}
            onRefresh={refreshCustomizations}
            onRunSkill={(skillName) => {
              setPage('workspace');
              handleSend(`@${skillName}`);
            }}
            onToast={showToast}
          />
        ) : page === 'rules' ? (
          <RulesHooksView
            customizations={customizations}
            onRefresh={refreshCustomizations}
            onToast={showToast}
          />
        ) : page === 'mcp' ? (
          <McpView
            customizations={customizations}
            onRefresh={refreshCustomizations}
            onToast={showToast}
          />
        ) : (
          <SettingsBrandView
            brand={brand}
            settings={settings}
            onBrandSaved={(b) => setBrand(b)}
            onSettingsSaved={(s) => {
              // A settings response may arrive after the sidebar has switched
              // roots. Never overwrite the active workspace with stale data.
              setSettings(previous => (previous.resolvedWorkspaceDir || previous.workspaceDir) === (s.resolvedWorkspaceDir || s.workspaceDir) ? s : previous);
              if (!workspaceSwitchingRef.current) refreshCustomizations();
            }}
            onManageWorkspaces={() => {
              setSidebarOpen(true);
              requestAnimationFrame(() => workspaceSelectRef.current?.focus());
            }}
            onToast={showToast}
          />
        )}
      </main>
      </div>

      <StatusBar
        settings={settings}
        workspaceDir={settings.resolvedWorkspaceDir || settings.workspaceDir}
        isRunning={isRunning}
        runStatus={runStatus}
        sidebarOpen={sidebarOpen}
        auxOpen={auxOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onToggleAux={() => setAuxOpen((v) => !v)}
        onTogglePermission={togglePermissionMode}
        onCycleMode={cycleMode}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      <CommandPalette open={paletteOpen} items={paletteItems} onClose={() => setPaletteOpen(false)} />
      <ShortcutHelp open={shortcutHelpOpen} onClose={() => setShortcutHelpOpen(false)} />

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
