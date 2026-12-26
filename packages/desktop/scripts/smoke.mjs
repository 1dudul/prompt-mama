// Offline packaged-app test with an isolated profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron, chromium } from 'playwright-core';

const [program, arch] = process.argv.slice(2);
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
const profile = mkdtempSync(join(tmpdir(), 'promptree-smoke-'));
const env = { ...process.env };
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
  const child = spawn(executablePath, [...args, '--remote-debugging-port=0'], { env, windowsHide: true });
  const portFile = join(profile, 'DevToolsActivePort');
  await until(() => existsSync(portFile) && readFileSync(portFile, 'utf8').length > 5);
  const [port] = readFileSync(portFile, 'utf8').split(/\s+/);
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  return {
    page,
    close: async () => {
      await page.close().catch(() => {});
      await browser.close().catch(() => {});
      await until(() => child.exitCode !== null);
    },
  };
}

async function openApp() {
  if (program.endsWith('-portable.exe')) return openPortable();
  const electron = await _electron.launch({ executablePath, args, env, timeout: 45000 });
  try {
    const meta = await electron.evaluate(({ app }) => ({
      version: app.getVersion(),
      packaged: app.isPackaged,
      arch: process.arch,
    }));
    assert.deepEqual(meta, { version, packaged: true, arch });
    return { page: await electron.firstWindow(), electron, close: () => electron.close() };
  } catch (err) {
    await electron.close();
    throw err;
  }
}

const { page, close, electron } = await openApp();
try {
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const test = (id) => page.getByTestId(id);
  await test('rewrite').click();
  await test('input').fill('Release smoke ' + version + '\n\nSecond section');
  await test('manual').click();
  await test('total-tab').click();
  assert.match(await test('final').innerText(), /Second section/);
  await page.reload();
  await test('map-layout').click();
  await page.locator('[draggable=true]').filter({ hasText: 'Second section' }).click();
  await test('map-pencil').click();
  await test('map-edit').fill('Revised section');
  await test('map-save').click();
  await test('map-close').click();
  await test('preview').click();
  const result = await test('final').innerText();
  assert.match(result, /Release smoke/);
  assert.match(result, /Revised section/);
  assert.doesNotMatch(result, /Second section/);
  console.log('PASS mind map, node editing and updated preview');
  if (electron) {
    const root = mkdtempSync(join(tmpdir(), 'promptree-watch-'));
    writeFileSync(join(root, 'player.ts'), 'export function play() {}');
    await electron.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, root);
    await test('new').click();
    await test('project').click();
    await page.getByRole('button', { name: /Select Folder|选择目录/ }).click();
    await page.getByRole('button', { name: /Map locally|本地建树/ }).click();
    await test('sync-status').waitFor();
    const session = () => page.evaluate(() => JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0]);
    const initial = (await session()).tree[0].children[0];
    assert.match(initial.prompt, /play/);
    await page.locator('[draggable=true]').getByText('player.ts', { exact: true }).click();
    await test('request').waitFor();
    writeFileSync(join(root, 'player.ts'), 'export function stop() {}');
    writeFileSync(join(root, 'volume.ts'), 'export function mute() {}');
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0].tree[0].children.some(
        (n) => n.label === 'volume.ts'
      )
    );
    const updated = (await session()).tree[0].children.find((n) => n.id === initial.id);
    assert.match(updated.prompt, /stop/);
    assert.equal(updated.sourceState, 'changed');
    console.log('PASS local map, external edit and stable identity');
  }
  assert.deepEqual(errors, []);
  console.log('PASS', program, 'manual prompt splitting, preview and persistence');
} finally {
  await close();
}
