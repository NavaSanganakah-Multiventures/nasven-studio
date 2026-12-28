// Synchronous ref-based guards prevent stale shortcut handlers and double clicks
// from opening another conversation while the current turn is settling.
export function canStartWorkspaceAction(runRef, navigationRef, workspaceSwitchingRef) {
  return !runRef.current && !navigationRef.current && !workspaceSwitchingRef.current;
}

export function beginNavigation(runRef, navigationRef, workspaceSwitchingRef) {
  if (!canStartWorkspaceAction(runRef, navigationRef, workspaceSwitchingRef)) return false;
  navigationRef.current = true;
  return true;
}

export function beginTurn(runRef, navigationRef, workspaceSwitchingRef, conversationId) {
  if (!conversationId || !canStartWorkspaceAction(runRef, navigationRef, workspaceSwitchingRef)) return null;
  const run = { conversationId, controller: new AbortController(), stopRequested: false };
  runRef.current = run;
  return run;
}

export function updateRunConversation(previous, run, update) {
  return previous && run?.conversationId && previous.id === run.conversationId && typeof update === 'function' ? update(previous) : previous;
}
