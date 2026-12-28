export function filterConversations(conversations, query) {
  const needle = String(query || '').trim().toLocaleLowerCase();
  return needle ? conversations.filter(c => String(c.title || 'Untitled').toLocaleLowerCase().includes(needle)) : conversations;
}

export function summarizeWorkspace(conversation, activityLog = []) {
  const steps = conversation?.steps || [];
  return {
    done: steps.filter(step => step.status === 'done').length,
    total: steps.length,
    artifacts: (conversation?.artifacts || []).length,
    subagents: (conversation?.subagents || []).length,
    active: activityLog.filter(entry => ['running', 'awaiting'].includes(entry.status)).length,
    recent: activityLog.slice(-3).reverse(),
  };
}
