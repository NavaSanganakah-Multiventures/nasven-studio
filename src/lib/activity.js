// Timeline transitions are keyed by step, not by a new spinner per status event.
export function startStep(entries, step, createEntry) {
  return [...entries.slice(-199), createEntry({ kind: 'step', step, label: `Step ${step} · thinking…`, status: 'running' })];
}

export function finishStep(entries, step, status) {
  return entries.map((entry) => entry.kind === 'step' && entry.step === step && entry.status === 'running'
    ? { ...entry, status, label: `Step ${step} · ${status === 'done' ? 'completed' : status}` }
    : entry);
}

// End a stream without leaving unresolved spinners or marking them successful.
export function closePendingActivity(entries, status) {
  return entries.map((entry) => ['running', 'awaiting'].includes(entry.status)
    ? { ...entry, status, label: entry.kind === 'step' ? `Step ${entry.step} · ${status}` : entry.label }
    : entry);
}

// A verified normal terminal event settles thinking steps; never infer tool success
// for a tool whose individual result is missing.
export function settleCompletedTurn(entries) {
  return closePendingActivity(entries.map((entry) => entry.kind === 'step' && entry.status === 'running'
    ? { ...entry, status: 'done', label: `Step ${entry.step} · completed` }
    : entry), 'incomplete');
}

export function hookActivity(event) {
  return {
    kind: 'hook',
    label: `Hook · ${event.hookName || event.event || 'event'}`,
    status: event.exitCode === 0 ? 'done' : event.exitCode != null ? 'error' : 'info',
    detail: typeof event.durationMs === 'number' ? `${event.durationMs} ms` : '',
  };
}
