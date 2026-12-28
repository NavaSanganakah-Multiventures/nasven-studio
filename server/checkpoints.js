import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, resolveWorkspaceDir, sameWorkspace } from './store.js';

const CP_DIR = path.join(DATA_DIR, 'checkpoints');

function ensureDir() {
  fs.mkdirSync(CP_DIR, { recursive: true });
}

function cpFile(convId) {
  ensureDir();
  const safe = String(convId || 'default').replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(CP_DIR, `${safe}.json`);
}

function readList(convId) {
  try {
    const file = cpFile(convId);
    if (!fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function writeList(convId, list) {
  ensureDir();
  fs.writeFileSync(cpFile(convId), JSON.stringify(list.slice(0, 60), null, 2), 'utf8');
}

function safeResolveInWorkspace(relPath) {
  const ws = resolveWorkspaceDir();
  const input = String(relPath || '');
  const cleaned = path.isAbsolute(input) ? input : input.replace(/^[/\\]+/, '');
  const resolved = path.isAbsolute(cleaned) ? path.resolve(cleaned) : path.resolve(ws, cleaned);
  const cmpWs = process.platform === 'win32' ? ws.toLowerCase() : ws;
  const cmpRes = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  if (cmpRes !== cmpWs && !cmpRes.startsWith(cmpWs + path.sep)) {
    throw new Error(`Checkpoint path outside workspace: ${relPath}`);
  }
  return { ws, resolved, rel: path.relative(ws, resolved) };
}

/**
 * Snapshot a file BEFORE an agent writes/replaces it so /undo can restore it cleanly.
 */
export function recordCheckpoint({ convId, messageId, relPath, action }) {
  if (!convId || !relPath) return null;
  try {
    const { ws, resolved, rel } = safeResolveInWorkspace(relPath);
    const existed = fs.existsSync(resolved);
    let previousContent = null;
    if (existed) {
      const stat = fs.statSync(resolved);
      // Skip huge binary files > 2MB
      if (stat.size > 2 * 1024 * 1024) return null;
      previousContent = fs.readFileSync(resolved, 'utf8');
    }
    const entry = {
      id: crypto.randomUUID(),
      convId,
      messageId: messageId || null,
      path: rel,
      workspaceDir: ws,
      action: action || (existed ? 'updated' : 'created'),
      existed,
      previousContent,
      restored: false,
      createdAt: new Date().toISOString(),
    };
    const list = readList(convId);
    list.unshift(entry);
    writeList(convId, list);
    return { id: entry.id, path: entry.path, action: entry.action, existed: entry.existed, createdAt: entry.createdAt };
  } catch {
    return null;
  }
}

export function listCheckpoints(convId) {
  return readList(convId).map(({ previousContent, ...rest }) => rest);
}

export function restoreCheckpoint(convId, checkpointId) {
  const list = readList(convId);
  const idx = list.findIndex((c) => c.id === checkpointId);
  if (idx === -1) throw new Error('Checkpoint not found');
  const cp = list[idx];
  if (!cp.workspaceDir || !sameWorkspace(cp.workspaceDir, resolveWorkspaceDir())) {
    throw new Error('Checkpoint belongs to another or unknown workspace. Review the original file before restoring.');
  }
  const { resolved } = safeResolveInWorkspace(cp.path);

  if (!cp.existed) {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } else {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, cp.previousContent ?? '', 'utf8');
  }
  list[idx] = { ...cp, restored: true, restoredAt: new Date().toISOString() };
  writeList(convId, list);
  return { ok: true, path: cp.path, action: cp.existed ? 'restored' : 'removed_created_file' };
}

export function undoLatestCheckpoint(convId) {
  const list = readList(convId);
  const next = list.find((c) => !c.restored);
  if (!next) return { ok: false, message: 'No un-restored file checkpoints found for this conversation.' };
  const res = restoreCheckpoint(convId, next.id);
  return { ...res, id: next.id };
}
