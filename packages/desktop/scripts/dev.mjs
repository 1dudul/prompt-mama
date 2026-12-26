import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const electronBin = require('electron');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '../..');

const DEV_URL = 'http://localhost:5173';

function runStep(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  console.log('[promptree] Building @promptree/core & desktop main process...');
  await runStep('pnpm', ['--filter', '@promptree/core', 'build'], rootDir);
  await runStep('pnpm', ['--filter', '@promptree/mcp', 'build'], rootDir);
  await runStep('pnpm', ['--filter', '@promptree/desktop', 'build'], rootDir);

  console.log('[promptree] Starting Vite dev server...');
  const viteProc = spawn('pnpm', ['--filter', '@promptree/web', 'dev'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  try {
    await waitForServer(DEV_URL);
    console.log('[promptree] Launching Electron desktop window...');
    const electronProc = spawn(electronBin, ['.'], {
      cwd: desktopDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        PROMPTREE_DEV_URL: DEV_URL,
      },
    });

    electronProc.on('exit', (code) => {
      viteProc.kill();
      process.exit(code ?? 0);
    });
  } catch (err) {
    viteProc.kill();
    console.error(err);
    process.exit(1);
  }
}

main();
