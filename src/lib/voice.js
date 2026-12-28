export function turnReport(messages, incomplete = false) {
  const turn = messages.slice(messages.findLastIndex(m => m.role === 'user') + 1);
  const reply = turn.findLast(m => m.role === 'assistant' && m.content?.trim());
  const text = (reply?.content || '').replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1').replace(/[*#_`]/g, '')
    .replace(/\s+/g, ' ').trim();
  const prefix = incomplete ? 'Turn incomplete. ' : '';
  return prefix + (text.length > 650 ? text.slice(0, 650) + '… See chat for the rest.' : text);
}

export function voicePrompt(text, skill) {
  return [skill && '@' + skill, text.trim()].filter(Boolean).join(' ');
}
