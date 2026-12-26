import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import type { ProjectCli } from '@promptree/core';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, relative, sep } from 'node:path';

// GUI apps on macOS and Windows often inherit a different PATH from the terminal.
function executable(root: string, provider: ProjectCli) {
  const win = process.platform === 'win32';
  const dirs = [
    ...(process.env.PATH ?? '').split(delimiter),
    join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin',
    '/Applications/Codex.app/Contents/Resources',
    join(homedir(), 'AppData', 'Local', 'Programs', 'OpenAI', 'Codex', 'bin'),
  ];
  for (const dir of dirs) {
    if (!isAbsolute(dir)) continue;
    const triple = (process.arch === 'arm64' ? 'aarch64' : 'x86_64') + '-pc-windows-msvc';
    const files = provider === 'claude' ? [join(dir,win ? 'claude.exe' : 'claude')] : win ? [join(dir,'codex.exe'),
      join(dir,'node_modules','@openai','codex','node_modules','@openai','codex-win32-' + process.arch,'vendor',triple,'codex','codex.exe'),
      join(dir,'node_modules','@openai','codex','vendor',triple,'codex','codex.exe')]
      : [join(dir,'codex')];
    for (const file of files) {
      if (!existsSync(file)) continue;
      const rel = relative(root, realpathSync(file));
      if (isAbsolute(rel) || rel.startsWith('..' + sep)) return file;
    }
  }
  throw new Error(provider === 'claude' ? 'Claude Code CLI not found. Install Claude Code and run claude auth login.'
    : 'Codex CLI not found. Install Codex, add it to PATH and run codex login.');
}

export function cliArgs(provider: ProjectCli) {
  if (provider === 'claude') return ['-p', '--output-format', 'json', '--tools', '',
    '--strict-mcp-config', '--no-session-persistence', '--setting-sources', 'user'];
  if (provider === 'codex') return ['exec', '--ephemeral', '--skip-git-repo-check', '--json', '--sandbox',
    'read-only', '-c', 'model_reasoning_effort="low"', '-'];
  throw new Error('Unknown project CLI');
}

export function runProjectCli(provider: ProjectCli, root: string, prompt: string, signal: AbortSignal,
  progress: (step: string) => void): Promise<string> {
  const args = cliArgs(provider);
  const bin = executable(root,provider);
  const name = provider === 'claude' ? 'Claude Code' : 'Codex';
  if (!prompt.trim() || prompt.length > 240000) throw new Error('Invalid prompt size');
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    // A standalone CLI must not inherit IPC bindings from an unrelated Codex Desktop session.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      !key.startsWith('CODEX_') || key === 'CODEX_HOME' || key === 'CODEX_API_KEY'));
    const child = spawn(bin, args, {cwd: root, env, shell: false, windowsHide: true, detached: process.platform !== 'win32'});
    let buffer = '', answer = '', failure = '', stderr = '', stopReason = '';
    const stop = () => {
      if (!child.pid || child.exitCode !== null || stopReason) return;
      stopReason = signal.aborted ? 'Cancelled' : name + ' timed out';
      if (process.platform === 'win32') {
        const kill = spawn(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
          ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true, stdio: 'ignore'});
        kill.on('error', () => child.kill());
      } else {
        try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); }
      }
    };
    const timer = setTimeout(stop, 300000);
    signal.addEventListener('abort', stop, {once:true});
    function consume(line: string) {
      try {
        const event = JSON.parse(line);
        if (provider === 'claude') {
          if (event.type === 'result') {
            if (event.is_error || event.subtype !== 'success') failure = event.result || 'Claude Code failed';
            else if (typeof event.result === 'string') answer = event.result;
          }
          return;
        }
        if (event.type === 'turn.failed') failure = event.error?.message || 'Codex turn failed';
        if (event.type === 'item.completed' && event.item?.type === 'agent_message') answer = event.item.text;
        if (event.type === 'item.started') progress(event.item?.type || 'working');
      } catch { /* Ignore non-JSON diagnostics. */ }
    }
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(consume);
    });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-1500); });
    child.once('error', reject);
    child.once('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (buffer) consume(buffer);
      if (stopReason || failure || code !== 0 || !answer) {
        reject(new Error(stopReason || failure || stderr || name + ' returned no result. Check login.'));
      } else resolve(answer);
    });
    child.stdin.on('error', () => { /* Process failure is reported on close. */ });
    child.stdin.end(prompt, 'utf8');
  });
}
