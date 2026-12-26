// Run after pnpm build. All model traffic stays on loopback. No provider accounts are used.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron } from 'playwright-core';
import electron from 'electron';

const profile = mkdtempSync(join(tmpdir(), 'promptree-assistants-'));
const root = mkdtempSync(join(tmpdir(), 'promptree-example-'));
const file = join(root, 'player.ts');
const calls = [];
const server = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const {messages} = JSON.parse(raw);
  const prompt = messages[0].content;
  const action = prompt.includes('proposed code replacements') ? 'edit' : prompt.includes('minimal patch') ? 'refresh' : 'map';
  calls.push([req.url, action]);
  const feature = { label: 'Playback', prompt: 'Play audio', files: ['player.ts'] };
  let output;
  if (action === 'edit') output = {summary:'Volume', edits:[{path:'player.ts',before:'volume = 1',after:'volume = 2'}]};
  else if (action === 'refresh') {
    const nodes = JSON.parse(prompt.split('Data: ')[1].split('\nSource excerpts')[0]).nodes;
    output = {updates:[{...feature,id:nodes[0].id,prompt:'Volume changed'}],additions:[]};
  } else output = {nodes:[feature]};
  const text = JSON.stringify(output);
  const msg = req.url.endsWith('/messages')
    ? {type:'content_block_delta',delta:{type:'text_delta',text}}
    : {choices:[{delta:{content:text}}]};
  res.writeHead(200, {'content-type':'text/event-stream'});
  res.end('data: '+JSON.stringify(msg)+'\n\ndata: [DONE]\n\n');
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const env = {...process.env, PROMPTREE_STATE_FILE: join(profile,'state.json')};
delete env.PROMPTREE_DEV_URL;
delete env.ELECTRON_RUN_AS_NODE;
const packaged = process.argv[2];
const args = ['--user-data-dir='+profile];
if (!packaged) args.unshift(resolve(fileURLToPath(new URL('../',import.meta.url))));
const app = await _electron.launch({executablePath:packaged ? resolve(packaged) : electron, env, timeout:20000, args});
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror',e=>errors.push(e));
  page.setDefaultTimeout(10000);
  const btn = name=>page.getByRole('button',{name,exact:true});
  const test = id=>page.getByTestId(id);
  const session = ()=>page.evaluate(()=>JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0]);
  // Capture only the test application's outgoing text without touching the system clipboard.
  await app.evaluate(({clipboard})=>{ clipboard.writeText = text=>{ globalThis.testCopy = text; }; });
  await app.evaluate(({dialog},folder)=>{
    dialog.showOpenDialog = async()=>({canceled:false,filePaths:[folder]});
  },root);
  for (const protocol of ['openai','anthropic']) {
    writeFileSync(file,'export const volume = 1;');
    await page.locator('header').waitFor();
    await page.evaluate(({protocol,port})=>{
      localStorage.removeItem('promptree_sessions_v7');
      localStorage.removeItem('promptree_workspace_meta_v1');
      localStorage.setItem('promptree_settings_v7',JSON.stringify({locale:'en',model:{
        providerId:protocol,protocol,model:'fixture',apiKey:'dummy',baseUrl:'http://127.0.0.1:'+port+'/v1'
      }}));
    },{protocol,port:server.address().port});
    await page.reload();
    await btn('Map an existing project').click();
    await btn('Select Folder').click();
    await test('map-assistant').selectOption('model');
    await test('live-map').click();
    await page.locator('[draggable=true]').getByText('Playback',{exact:true}).click();
    const first = await session();
    assert.equal(first.project.mode,'model');
    await test('feature-request').fill('Set volume to two');
    await btn('Copy task').click();
    const copy = await app.evaluate(()=>globalThis.testCopy);
    assert.equal(copy,['Playback','Play audio','player.ts','Set volume to two'].join('\n'));
    assert.equal(calls.length,1);
    await test('send-ai').click();
    await test('apply-ai').click();
    await page.getByText('Volume changed',{exact:true}).first().waitFor();
    assert.equal(readFileSync(file,'utf8'),'export const volume = 2;');
    const endpoint = protocol==='openai' ? '/v1/chat/completions' : '/v1/messages';
    assert.deepEqual(calls.splice(0),['map','edit','refresh'].map(action=>[endpoint,action]));
    await page.waitForFunction(()=>!document.querySelector('[data-testid=project-assistant]').disabled);
    await test('pause').click();
    page.once('dialog',dialog=>dialog.dismiss());
    await test('project-assistant').selectOption('claude');
    assert.equal(await test('project-assistant').inputValue(),'model');
    assert.equal((await session()).project.mode,'model');
    for (const target of ['claude','codex','model']) {
      page.once('dialog',dialog=>dialog.accept());
      await test('project-assistant').selectOption(target);
      assert.equal((await session()).project.mode,target);
      assert.equal((await session()).tree[0].id, first.tree[0].id);
    }
    await page.reload();
    await test('project-assistant').waitFor();
    assert.equal(await test('project-assistant').inputValue(),'model');
    assert.equal((await session()).tree[0].id, first.tree[0].id);
    // Changing destinations must not silently redirect an existing project's automatic sync.
    await page.locator('header button').last().click();
    await page.locator('input[type="text"]').evaluateAll(inputs=>{
      const model = inputs.find(input=>input.value==='fixture');
      if (!model) throw Error('Missing model field');
      model.value='next-model';
      model.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.querySelector('[data-testid=project-assistant]')?.value==='');
    writeFileSync(file,'export const volume = 3;');
    await test('pause').click();
    await page.getByRole('alert').first().waitFor();
    assert.equal(calls.length,0);
    page.once('dialog',dialog=>dialog.accept());
    await test('project-assistant').selectOption('model');
    await test('pause').click();
    for (let i=0; i<40 && !calls.length; i++) await delay(100);
    assert.deepEqual(calls.splice(0),[[endpoint,'refresh']]);
    await page.waitForFunction(()=>!document.querySelector('[data-testid=project-assistant]').disabled);
    await test('pause').click();
    await page.locator('header button').last().click();
    const preset = page.locator('select').filter({has:page.locator('option[value="deepseek"]')});
    const key = page.locator('input[type="password"]');
    page.once('dialog',d=>d.dismiss());
    await preset.selectOption('deepseek');
    assert.equal(await preset.inputValue(),protocol);
    assert.equal(await key.inputValue(),'dummy');
    page.once('dialog',d=>d.accept());
    await preset.selectOption('deepseek');
    assert.equal(await key.inputValue(),'');
    await page.keyboard.press('Escape');
    console.log('PASS',protocol,'map, copy, edit, write, refresh, assistant switching, reload and key reset');
  }
  // Map a private copy of promptree's own source. An external change must stay offline
  // even when a CLI is selected for on-demand edits.
  rmSync(file);
  const source = fileURLToPath(new URL('../../',import.meta.url));
  for (const pkg of ['web','desktop','core','mcp']) {
    cpSync(join(source,pkg,'src'),join(root,'packages',pkg,'src'),{recursive:true});
  }
  await page.locator('header button').nth(1).click();
  await btn('Switch Folder').click();
  await test('map-assistant').selectOption('claude');
  await page.getByRole('button',{name:/Map locally/}).click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0].project?.mode==='local');
  await test('sync-status').waitFor();
  const local = await session();
  assert.equal(local.project.mode,'local');
  assert.equal(local.project.editor,'claude');
  const nodes = local.tree.flatMap(n=>n.children);
  const path = 'packages/web/src/composables/projectAI.ts';
  const node = nodes.find(n=>n.files.includes(path));
  assert.ok(node);
  await page.waitForFunction(()=>!document.querySelector('[data-testid=project-assistant]').disabled);
  await test('project-assistant').selectOption('codex');
  writeFileSync(join(root,path),'export function updatedByExternalEditor() {}');
  await page.waitForFunction(id=>{
    const session = JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0];
    return session.tree.flatMap(n=>n.children).some(n=>n.id===id && n.prompt.includes('updatedByExternalEditor'));
  },node.id);
  assert.equal((await session()).project.mode,'local');
  assert.equal((await session()).project.editor,'codex');
  assert.equal(calls.length,0);
  console.log('PASS offline promptree source map,',nodes.length,'file nodes, external edit and stable identity');
  assert.deepEqual(errors,[]);
} finally {
  server.close();
  await app.close();
  for (const temp of [root,profile]) rmSync(temp,{recursive:true,force:true,maxRetries:5});
}
