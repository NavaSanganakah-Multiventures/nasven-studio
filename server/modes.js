import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_DIR } from './store.js';

const MODES_FILE = path.join(CONFIG_DIR, 'modes.json');

export const DEFAULT_MODES = [
  {
    id: 'code',
    name: 'Code',
    badge: 'Edit + Run',
    readOnly: false,
    description: 'Full coding agent: read, edit, create files, run commands, and delegate subtasks.',
    instructions:
      'You are in **Code** mode. Make clean, minimal, accurate edits directly in the workspace and verify your changes.',
  },
  {
    id: 'plan',
    name: 'Plan',
    badge: 'Read-Only',
    readOnly: true,
    description: 'Architecture and step-by-step planning without modifying workspace files.',
    instructions:
      'You are in **Plan** mode (read-only). Analyze the codebase and produce a clear, phased implementation plan or artifact. Do NOT modify files.',
  },
  {
    id: 'debug',
    name: 'Debug',
    badge: 'Diagnose',
    readOnly: false,
    description: 'Trace errors, inspect logs, reproduce issues, and propose/apply targeted fixes.',
    instructions:
      'You are in **Debug** mode. Focus on finding the root cause with evidence (files, line numbers, logs, commands) before proposing the minimal fix.',
  },
  {
    id: 'review',
    name: 'Review',
    badge: 'Read-Only',
    readOnly: true,
    description: 'Code quality, performance, and security review without changing files.',
    instructions:
      'You are in **Review** mode (read-only). Audit the workspace carefully for bugs, security risks, edge cases, and maintainability improvements. Summarize findings by severity.',
  },
  {
    id: 'ask',
    name: 'Ask',
    badge: 'Read-Only',
    readOnly: true,
    description: 'Fast Q&A and explanations about code or concepts without touching files.',
    instructions:
      'You are in **Ask** mode (read-only). Answer questions clearly and concisely, citing workspace files when relevant.',
  },
];

export function getModes() {
  try {
    if (fs.existsSync(MODES_FILE)) {
      const saved = JSON.parse(fs.readFileSync(MODES_FILE, 'utf8'));
      if (Array.isArray(saved) && saved.length > 0) return saved;
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_MODES;
}

export function saveModes(modes) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const cleaned = Array.isArray(modes) && modes.length > 0 ? modes : DEFAULT_MODES;
  fs.writeFileSync(MODES_FILE, JSON.stringify(cleaned, null, 2), 'utf8');
  return cleaned;
}

export function getMode(modeId) {
  const list = getModes();
  return list.find((m) => m.id === modeId) || list[0] || DEFAULT_MODES[0];
}
