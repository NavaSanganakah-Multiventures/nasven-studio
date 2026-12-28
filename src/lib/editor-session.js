const emptyDraft = () => ({ path: '', content: '', savedContent: '', loading: false, saving: false });

export const isDraftDirty = draft => draft.content !== draft.savedContent;

// In-memory only. App owns one session per selected workspace, so temporarily
// hiding the inspector or opening another project never discards unsaved text.
export function createEditorSession() {
  let snapshot = emptyDraft();
  let readEpoch = 0;
  let pendingSave = null;
  const listeners = new Set();
  const patch = changes => {
    snapshot = { ...snapshot, ...changes };
    for (const listener of listeners) listener();
  };
  const canDiscard = confirmDiscard => !isDraftDirty(snapshot) || confirmDiscard();

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    beginOpen(path, confirmDiscard = () => false, reload = false) {
      if (snapshot.saving || (!reload && snapshot.path === path && isDraftDirty(snapshot))) return null;
      if (!canDiscard(confirmDiscard)) return null;
      const ticket = ++readEpoch;
      patch({ loading: true });
      return ticket;
    },
    finishOpen(ticket, file) {
      if (ticket !== readEpoch || !snapshot.loading) return false;
      patch({ path: file.path, content: file.content, savedContent: file.content, loading: false });
      return true;
    },
    failOpen(ticket) {
      if (ticket !== readEpoch || !snapshot.loading) return false;
      patch({ loading: false });
      return true;
    },
    edit(content) {
      if (!snapshot.path || snapshot.loading || snapshot.saving) return false;
      patch({ content });
      return true;
    },
    beginSave() {
      if (!snapshot.path || snapshot.loading || snapshot.saving || !isDraftDirty(snapshot)) return null;
      pendingSave = { path: snapshot.path, content: snapshot.content };
      patch({ saving: true });
      return pendingSave;
    },
    finishSave(ticket, saved) {
      if (ticket !== pendingSave || !pendingSave) return false;
      pendingSave = null;
      patch({ saving: false, ...(saved ? { savedContent: ticket.content } : {}) });
      return true;
    },
    close(confirmDiscard = () => false) {
      if (snapshot.saving || !canDiscard(confirmDiscard)) return false;
      readEpoch++;
      patch(emptyDraft());
      return true;
    },
  };
}

export function editorSessionFor(sessions, workspace) {
  if (!sessions.has(workspace)) sessions.set(workspace, createEditorSession());
  return sessions.get(workspace);
}

export function hasUnsavedEditorWork(sessions) {
  return [...sessions.values()].some(session => isDraftDirty(session.getSnapshot()) || session.getSnapshot().saving);
}
