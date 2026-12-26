// Exercise real Electron, its read-only scanner, and both supported API transports over loopback.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import electron from 'electron';

const temp = mkdtempSync(join(tmpdir(), 'promptree-studio-'));
const root = join(temp, 'promptree');
const file = 'packages/web/src/composables/useOptimizer.ts';
const packages = fileURLToPath(new URL('../../', import.meta.url));
for (const pkg of ['core', 'web', 'desktop'])
  cpSync(join(packages, pkg, 'src'), join(root, 'packages', pkg, 'src'), { recursive: true });
const original = readFileSync(join(root, file), 'utf8');
const calls = [];
const grade = (v) => ({
  marks: { intent: v, context: v, constraints: v, output: v, verification: v },
  advice: ['明确正常、高亮与暂停三种状态的验收条件。'],
});
const server = createServer(async (req, res) => {
  let data = '';
  for await (const chunk of req) data += chunk;
  const msg = JSON.parse(data).messages.at(-1).content;
  const input = msg.startsWith('{') ? JSON.parse(msg) : {};
  calls.push({ url: req.url, input, msg });
  let reply;
  if (input.action) {
    const candidate =
      input.action === 'change'
        ? '修改 ' + file + ' 的评分展示，保持历史分数不变，验证用户能查看五项得分。'
        : input.text + '\n验收时核对暂停和恢复后的状态。';
    reply = { before: grade(12), candidate, after: grade(18) };
    if (input.instruction === 'invalid') reply.after.marks.intent = 21;
    if (input.instruction === 'slow') await new Promise((r) => setTimeout(r, 1200));
  } else if (msg.split('\nSource excerpts')[0].includes('minimal patch')) {
    const meta = JSON.parse(msg.split('Data: ')[1].split('\nSource excerpts')[0]);
    reply = {
      updates: [{ id: meta.nodes[0].id, files: [file], prompt: '外部更新后的评分功能' }],
      additions: [],
    };
  } else if (msg.includes('Analyze existing'))
    reply = { nodes: [{ label: '评分引擎', files: [file], prompt: '按五个维度评估提示词' }] };
  else if (input.input?.includes('{{topic}}'))
    reply = {
      nodes: [
        { label: '角色', prompt: '讲解 {{topic}}' },
        { label: '格式', prompt: '输出三段' },
      ],
    };
  else
    reply = {
      nodes: [
        {
          label: '音乐播放',
          prompt: '支持本地音频播放。',
          children: [
            { label: '进度控制', prompt: '暂停后保持当前播放位置。' },
            { label: '随机播放', prompt: '打乱曲目顺序。', checked: false },
          ],
        },
        { label: '歌词展示', prompt: '根据播放时间高亮当前歌词。' },
      ],
    };
  const text = JSON.stringify(reply);
  const packet = req.url.endsWith('/messages')
    ? { type: 'content_block_delta', delta: { type: 'text_delta', text } }
    : { choices: [{ delta: { content: text } }] };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end('data: ' + JSON.stringify(packet) + '\n\ndata: [DONE]\n\n');
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const env = { ...process.env };
delete env.PROMPTREE_DEV_URL;
delete env.ELECTRON_RUN_AS_NODE;
const args = ['--user-data-dir=' + join(temp, 'profile')];
if (!process.argv[2]) args.unshift(join(packages, 'desktop'));
if (process.env.GITHUB_ACTIONS && process.platform === 'linux') args.push('--no-sandbox');
const app = await _electron.launch({
  executablePath: process.argv[2] ? resolve(process.argv[2]) : electron,
  args,
  env,
  timeout: 30000,
});
try {
  await app.evaluate(({ clipboard, dialog }, folder) => {
    clipboard.writeText = (text) => {
      globalThis.testCopy = text;
    };
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, root);
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(err);
    console.error(err);
  });
  page.setDefaultTimeout(10000);
  const test = (id) => page.getByTestId(id);
  const click = (id) => test(id).first().click();
  const shot = async (name) => {
    if (process.env.PROMPTREE_SHOTS)
      await page.screenshot({ path: join(process.env.PROMPTREE_SHOTS, name + '.png') });
  };
  const session = () => page.evaluate(() => JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0]);
  const node = (label) => page.locator('[draggable=true]').getByText(label, { exact: true }).first().click();
  const copied = () => app.evaluate(() => globalThis.testCopy);
  await test('input').waitFor();
  assert.deepEqual(
    await page.evaluate(() => Object.keys(window.promptree).filter((k) => /applyEdits|cli|mcp|skill/i.test(k))),
    []
  );
  for (const protocol of ['openai', 'anthropic']) {
    await page.evaluate(
      ({ protocol, port }) => {
        localStorage.removeItem('promptree_sessions_v7');
        localStorage.removeItem('promptree_workspace_meta_v1');
        localStorage.setItem(
          'promptree_settings_v7',
          JSON.stringify({
            locale: 'zh',
            model: {
              providerId: protocol,
              protocol,
              model: 'test-model',
              apiKey: 'dummy',
              baseUrl: 'http://127.0.0.1:' + port + '/v1',
            },
          })
        );
      },
      { protocol, port: server.address().port }
    );
    await page.reload();
    await test('input').fill('做一个本地音乐播放器，支持进度控制和同步歌词。');
    await shot('start');
    await click('decompose');
    await node('进度控制');
    await click('score');
    await test('rating').waitFor();
    assert.match(await test('rating').innerText(), /60/);
    await test('strategy').selectOption('precise');
    await test('hint').fill('补充验收条件');
    await click('optimize');
    await test('accept').waitFor();
    assert.equal(calls.at(-1).input.strategy, 'precise');
    assert.equal(calls.at(-1).input.instruction, '补充验收条件');
    assert.equal(await test('section-text').inputValue(), '暂停后保持当前播放位置。');
    if (process.env.PROMPTREE_SHOTS)
      await page.waitForFunction(() => !document.querySelector('.pointer-events-none.fixed'));
    await shot('suggestion');
    await click('accept');
    assert.match(await test('rating').innerText(), /90/);
    await page
      .locator('.studio .overflow-auto')
      .first()
      .evaluate((el) => {
        el.scrollTop = 65;
      });
    if (process.env.PROMPTREE_SHOTS)
      await page.waitForFunction(() => !document.querySelector('.pointer-events-none.fixed'));
    await shot('score');
    await test('section-text').fill('暂停时记住播放位置。');
    assert.equal(await test('rating').count(), 0);
    await node('音乐播放');
    await click('copy');
    assert.equal(await copied(), '支持本地音频播放。');
    await click('total-tab');
    assert.doesNotMatch(await test('final').innerText(), /打乱曲目/);
    const count = calls.length;
    page.once('dialog', (d) => d.accept());
    await click('score-all');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=scores] button').length === 3);
    assert.equal(calls.length - count, 3);
    page.once('dialog', (d) => d.accept());
    await click('batch');
    await test('accept-all').click();
    assert.equal(calls.length - count, 6);
    assert.equal((await session()).tree[0].children[1].quality, undefined);
    await click('optimize');
    await click('accept');
    await click('copy');
    assert.match(await copied(), /播放位置/);
    assert.ok((await session()).versions.length >= 2);
    await page.reload();
    await click('preview');
    assert.match(await test('final').innerText(), /验收时/);
    await click('new');
    await click('rewrite');
    await test('input').fill('讲解 {{topic}}\n\n输出三段');
    await click('decompose');
    await node('角色');
    await click('down');
    assert.equal((await session()).tree[1].label, '角色');
    await click('up');
    assert.equal((await session()).tree[0].label, '角色');
    await test('hint').fill('invalid');
    await click('optimize');
    await page.getByRole('alert').first().waitFor();
    assert.equal(await test('section-text').inputValue(), '讲解 {{topic}}');
    await test('hint').fill('slow');
    await click('optimize');
    await page.getByRole('button', { name: '停止', exact: true }).click();
    await test('hint').fill('');
    await click('optimize');
    await click('accept');
    await click('total-tab');
    await page.getByPlaceholder('复制时替换的值').fill('光合作用');
    await click('copy');
    assert.match(await copied(), /^讲解 光合作用[\s\S]+输出三段$/);
    await click('new');
    await click('rewrite');
    await test('input').fill('独立完整提示词');
    await click('quick');
    await click('accept');
    assert.match(await test('final').innerText(), /^独立完整提示词/);
    assert.equal((await session()).tree[0].prompt, (await session()).finalPrompt);
    await click('new');
    await click('project');
    await page.getByRole('button', { name: /选择目录|切换目录/ }).click();
    await click('live-map');
    await node('评分引擎');
    await test('request').fill('优化评分展示');
    await click('change');
    await click('accept');
    assert.ok(calls.at(-1).input.context.excerpts.includes('useOptimizer'));
    await click('total-tab');
    await click('copy');
    assert.ok((await copied()).includes(file));
    assert.equal(readFileSync(join(root, file), 'utf8'), original);
    const id = (await session()).tree[0].id;
    writeFileSync(join(root, file), original + '\n// external update ' + protocol);
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0].tree[0].sourceState === 'changed'
    );
    assert.equal((await session()).tree[0].id, id);
    assert.match(await test('final').innerText(), /评分展示/);
    assert.ok(calls.every((c) => c.url === (protocol === 'openai' ? '/v1/chat/completions' : '/v1/messages')));
    console.log(
      'PASS',
      protocol,
      calls.length,
      'requests, idea, nested batch, score, revision, copy, history, rewrite, invalid response, cancel, project, read-only sync'
    );
    calls.length = 0;
    writeFileSync(join(root, file), original);
  }
  assert.deepEqual(errors, []);
} finally {
  server.close();
  await app.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
