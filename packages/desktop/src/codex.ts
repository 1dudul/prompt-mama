import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, relative, sep } from 'node:path';

// GUI apps on macOS and Windows often inherit a different PATH from the terminal.
function executable(root: string) {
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
    const files = win ? [join(dir,'codex.exe'),
      join(dir,'node_modules','@openai','codex','node_modules','@openai','codex-win32-' + process.arch,'vendor',triple,'codex','codex.exe'),
      join(dir,'node_modules','@openai','codex','vendor',triple,'codex','codex.exe')]
      : [join(dir,'codex')];
    for (const file of files) {
      if (!existsSync(file)) continue;
      const rel = relative(root, realpathSync(file));
      if (isAbsolute(rel) || rel.startsWith('..' + sep)) return file;
    }
  }
  throw new Error('Codex CLI not found. Install Codex, add it to PATH and run codex login.');
}

export function runCodex(root: string, prompt: string, signal: AbortSignal,
  progress: (step: string) => void): Promise<string> {
  const bin = executable(root);
  if (!prompt.trim() || prompt.length > 240000) throw new Error('Invalid Codex input size');
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const args = ['exec', '--ephemeral', '--skip-git-repo-check', '--json', '--sandbox',
      'read-only', '-c', 'model_reasoning_effort="low"', '-'];
    // A standalone CLI must not inherit IPC bindings from an unrelated Codex Desktop session.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      !key.startsWith('CODEX_') || key === 'CODEX_HOME' || key === 'CODEX_API_KEY'));
    const child = spawn(bin, args, {cwd: root, env, shell: false, windowsHide: true, detached: process.platform !== 'win32'});
    let buffer = '', answer = '', failure = '', stderr = '', stopReason = '';
    const stop = () => {
      if (!child.pid || child.exitCode !== null || stopReason) return;
      stopReason = signal.aborted ? 'Cancelled' : 'Codex timed out';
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
        reject(new Error(stopReason || failure || stderr || 'Codex returned no result. Check codex login.'));
      } else resolve(answer);
    });
    child.stdin.on('error', () => { /* Process failure is reported on close. */ });
    child.stdin.end(prompt, 'utf8');
  });
}
