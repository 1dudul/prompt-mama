// Exercise the actual distribution without touching an existing profile, API or MCP state.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron, chromium } from 'playwright-core';

const [program, arch] = process.argv.slice(2);
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
const profile = mkdtempSync(join(tmpdir(), 'promptree-smoke-'));
const state = join(profile, 'state.json');
const env = { ...process.env, PROMPTREE_STATE_FILE: state };
delete env.PROMPTREE_DEV_URL;
delete env.ELECTRON_RUN_AS_NODE;
const args = ['--user-data-dir=' + profile];
if (process.platform === 'linux' && process.env.GITHUB_ACTIONS) args.push('--no-sandbox');
const executablePath = resolve(program);
assert.ok(existsSync(executablePath), executablePath);
console.log('Launching', program, arch, version);

async function until(check) {
  for (let i = 0; i < 300; ++i) {
    const result = check();
    if (result) return result;
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + check.toString());
}

// NSIS portable launches a child and does not forward Electron debugger output.
async function openPortable() {
  const child = spawn(executablePath, [...args, '--remote-debugging-port=0'], {env, windowsHide:true});
  const portFile = join(profile, 'DevToolsActivePort');
  await until(() => existsSync(portFile) && readFileSync(portFile,'utf8').length > 5);
  const [port] = readFileSync(portFile, 'utf8').split(/\s+/);
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent('page');
  return { page, close: async () => {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
    await until(() => child.exitCode !== null);
  }};
}

async function openApp() {
  if (program.endsWith('-portable.exe')) return openPortable();
  const electron = await _electron.launch({executablePath, args, env, timeout: 45000});
  try {
    const meta = await electron.evaluate(({app}) => ({version: app.getVersion(), packaged: app.isPackaged, arch: process.arch}));
    assert.deepEqual(meta, { version, packaged: true, arch });
    return {page: await electron.firstWindow(), close: () => electron.close()};
  } catch (err) {
    await electron.close();
    throw err;
  }
}

const {page, close} = await openApp();
try {
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const open = page.locator('header button[aria-haspopup="dialog"]');
  await open.click();
  const dialog = page.locator('dialog[open]');
  const task = 'Release smoke ' + version;
  await dialog.locator('form input').first().fill(task);
  await dialog.locator('form button').first().click();
  await dialog.getByRole('heading', {name: task}).waitFor();
  await until(() => existsSync(state) && JSON.parse(readFileSync(state)).sessions[0]?.tree[0]?.label === task);
  const result = await page.evaluate(() => window.promptree.testMcpServer());
  assert.ok(result.ok && result.toolCount === 10, JSON.stringify(result));
  const {cliScriptPath} = await page.evaluate(() => window.promptree.getMcpInfo());
  const messages = [{id:1, method:'initialize'}, {id:2, method:'tools/call', params:{name:'list_tasks', arguments:{}}}];
  const proc = spawnSync(process.execPath, [cliScriptPath], {env, windowsHide:true, timeout:15000, encoding:'utf8',
    input: messages.map(m => JSON.stringify({jsonrpc:'2.0', ...m})).join('\n') + '\n'});
  assert.equal(proc.status, 0, proc.stderr);
  const replies = proc.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.equal(replies[0].result.serverInfo.version, version);
  const tasks = JSON.parse(replies[1].result.content[0].text);
  assert.equal(tasks.tasks[0].label, task);
  assert.equal(tasks.ready[0], tasks.tasks[0].nodeId);
  await page.reload();
  await open.click();
  await dialog.getByRole('heading', {name: task}).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS', program, 'workbench, task persistence, packaged MCP handshake, version and queue');
} finally {
  await close();
}
