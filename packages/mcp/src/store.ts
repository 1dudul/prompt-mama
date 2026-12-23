import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { McpSharedState, SessionRecord } from '@prompt-mama/core';

export function getDefaultStateFilePath(): string {
  if (process.env.PROMPT_MAMA_STATE_FILE?.trim()) {
    return path.resolve(process.env.PROMPT_MAMA_STATE_FILE.trim());
  }
  return path.join(os.homedir(), '.prompt-mama', 'state.json');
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
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

export function resolveSession(
  state: McpSharedState | null,
  sessionId?: string
): SessionRecord | null {
  if (!state || state.sessions.length === 0) return null;
  if (sessionId) {
    const byId = state.sessions.find((s) => s.id === sessionId);
    if (byId) return byId;
  }
  return (
    state.sessions.find((s) => s.id === state.activeSessionId) ?? state.sessions[0]
  );
}
