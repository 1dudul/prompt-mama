import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { McpSharedState, SessionRecord } from '@promptree/core';

export function getDefaultStateFilePath(): string {
  const override = process.env.PROMPTREE_STATE_FILE?.trim() || process.env.PROMPT_MAMA_STATE_FILE?.trim();
  if (override) return path.resolve(override);
  return path.join(os.homedir(), '.promptree', 'state.json');
}

// Same lock as desktop/src/mcpBridge.ts. Atomic rename alone cannot prevent two
// MCP processes reading the same queued task and both saying they claimed it.
export function withStateLock<T>(filePath: string, run: () => T): T {
  const lock = filePath + '.lock';
  const deadline = Date.now() + 2000;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  for (;;) {
    try {
      fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (Date.now() >= deadline) throw new Error('State is busy. Retry or check the lock owner in ' + lock);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try { return run(); } finally { fs.unlinkSync(lock); }
}

export function readSharedState(filePath = getDefaultStateFilePath()): McpSharedState | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as McpSharedState;
    if (!parsed || !Array.isArray(parsed.sessions)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSharedStateAtomic(
  state: McpSharedState,
  filePath = getDefaultStateFilePath()
): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function resolveSession(
  state: McpSharedState | null,
  sessionId?: string
): SessionRecord | null {
  if (!state || state.sessions.length === 0) return null;
  if (sessionId !== undefined) return state.sessions.find((s) => s.id === sessionId) ?? null;
  return (
    state.sessions.find((s) => s.id === state.activeSessionId) ?? state.sessions[0]
  );
}
