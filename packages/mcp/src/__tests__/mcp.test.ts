import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { McpSharedState } from '@promptree/core';
import { createPromptreeMcpServer, readSharedState, writeSharedStateAtomic } from '../index.js';

function makeTempStateFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promptree-mcp-'));
  return path.join(dir, 'state.json');
}

function seedState(filePath: string) {
  const state: McpSharedState = {
    schema: 'promptree-mcp-state/v1',
    updatedAt: Date.now(),
    updatedBy: 'desktop',
    activeSessionId: 'sess_1',
    variableValues: { 框架: 'Vue 3' },
    workspace: {
      rootPath: 'D:/demo/app',
      name: 'app',
      detectedStack: ['TypeScript', 'Vue'],
    },
    sessions: [
      {
        id: 'sess_1',
        title: '个人看板',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        templateId: 'feature',
        rawInput: '做一个个人看板',
        thinkingLog: '',
        tree: [
          {
            id: 'n_board',
            label: '看板视图',
            prompt: '使用 {{框架}} 实现三列拖拽看板。',
            checked: true,
            expanded: true,
            children: [
              {
                id: 'n_drag',
                label: '卡片拖拽',
                prompt: '支持跨列拖拽并保存排序。',
                checked: true,
                expanded: true,
                children: [],
              },
            ],
          },
          {
            id: 'n_store',
            label: '本地存储',
            prompt: '自动持久化到 LocalStorage。',
            checked: true,
            expanded: true,
            children: [],
          },
        ],
        relations: [
          {
            id: 'rel_1',
            fromId: 'n_drag',
            toId: 'n_store',
            type: 'dataflow',
            label: '同步排序',
          },
        ],
        treeDirty: false,
        versions: [],
        activeVersionId: '',
        finalPrompt: '# 看板规格\n使用 {{框架}} 实现高响应拖拽看板。',
        executionRuns: [],
        compareRuns: [],
        cheapInputTokens: 100,
        cheapOutputTokens: 200,
        includeWorkspaceContext: true,
      },
    ],
    templates: [
      {
        id: 'tpl_1',
        name: '通用前端骨架',
        createdAt: Date.now(),
        rawInput: '前端骨架',
        tree: [],
        relations: [],
        finalPrompt: '# 骨架',
      },
    ],
  };
  writeSharedStateAtomic(state, filePath);
}

test('MCP initialize, tools/list, resources/read and prompts/get succeed', () => {
  const file = makeTempStateFile();
  seedState(file);
  const server = createPromptreeMcpServer(file);

  const init = server.handleRequest({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal((init?.result as { serverInfo: { name: string } }).serverInfo.name, 'promptree-mcp');

  const toolsRes = server.handleRequest({ id: 2, method: 'tools/list' });
  const tools = (toolsRes?.result as { tools: Array<{ name: string }> }).tools;
  assert.equal(tools.length, 10);

  const activeRes = server.handleRequest({
    id: 3,
    method: 'tools/call',
    params: { name: 'get_active_prompt', arguments: {} },
  });
  const activeText = (activeRes?.result as { content: Array<{ text: string }> }).content[0].text;
  assert.ok(activeText.includes('使用 Vue 3 实现高响应拖拽看板'));

  const nodeRes = server.handleRequest({
    id: 4,
    method: 'tools/call',
    params: { name: 'get_node_prompt', arguments: { query: '卡片拖拽' } },
  });
  const nodeText = (nodeRes?.result as { content: Array<{ text: string }> }).content[0].text;
  assert.ok(nodeText.includes('支持跨列拖拽并保存排序'));
  assert.ok(nodeText.includes('同步排序'));

  const resRead = server.handleRequest({
    id: 5,
    method: 'resources/read',
    params: { uri: 'promptree://active/prompt' },
  });
  const resText = (resRead?.result as { contents: Array<{ text: string }> }).contents[0].text;
  assert.ok(resText.includes('Vue 3'));

  const promptGet = server.handleRequest({
    id: 6,
    method: 'prompts/get',
    params: { name: 'active-spec' },
  });
  const promptText = (promptGet?.result as { messages: Array<{ content: { text: string } }> }).messages[0].content.text;
  assert.ok(promptText.includes('Vue 3'));
});

test('MCP update_module writes back atomically to shared state', () => {
  const file = makeTempStateFile();
  seedState(file);
  const server = createPromptreeMcpServer(file);

  const updateRes = server.handleRequest({
    id: 7,
    method: 'tools/call',
    params: {
      name: 'update_module',
      arguments: {
        query: '卡片拖拽',
        addChildLabel: '键盘无障碍排序',
        addChildPrompt: '支持 Space 选中 + 上下方向键移动卡片。',
      },
    },
  });
  const msg = (updateRes?.result as { content: Array<{ text: string }> }).content[0].text;
  assert.ok(msg.includes('键盘无障碍排序'));

  const reloaded = readSharedState(file);
  assert.equal(reloaded?.updatedBy, 'mcp');
  const dragNode = reloaded?.sessions[0].tree[0].children[0];
  assert.equal(dragNode?.children.length, 1);
  assert.equal(dragNode?.children[0].label, '键盘无障碍排序');
});

type ToolResult = { isError?: boolean; content: Array<{ text: string }> };
function call(file: string, name: string, args: Record<string, unknown> = {}, expectError = false) {
  const result = createPromptreeMcpServer(file).handleRequest({
    id: 1, method: 'tools/call', params: { name, arguments: args },
  })?.result as ToolResult;
  assert.equal(Boolean(result.isError), expectError, result.content[0].text);
  return result.content[0].text;
}

test('active spec is rebuilt after changing the tree, on all three MCP read paths', () => {
  const file = makeTempStateFile();
  seedState(file);
  const data = readSharedState(file)!;
  const session = data.sessions[0];
  session.treeDirty = true;
  session.tree[0].checked = session.tree[0].children[0].checked = false;
  session.tree[1].criteria = ['重启后保留数据'];
  writeSharedStateAtomic(data, file);
  const server = createPromptreeMcpServer(file);
  const resource = server.handleRequest({
    id: 2, method: 'resources/read', params: { uri: 'promptree://active/prompt' },
  })?.result as { contents: Array<{ text: string }> };
  const prompt = server.handleRequest({
    id: 3, method: 'prompts/get', params: { name: 'active-spec' },
  })?.result as { messages: Array<{ content: { text: string } }> };
  for (const text of [call(file, 'get_active_prompt'), resource.contents[0].text, prompt.messages[0].content.text]) {
    assert.match(text, /重启后保留数据/);
    assert.doesNotMatch(text, /拖拽/);
  }
});

test('locked specifications survive MCP writes, and out-of-scope children cannot be claimed', () => {
  const file = makeTempStateFile();
  seedState(file);
  const data = readSharedState(file)!;
  const parent = data.sessions[0].tree[0];
  for (const decision of ['locked', 'undecided', 'excluded'] as const) {
    parent.decision = decision;
    writeSharedStateAtomic(data, file);
    call(file, 'update_module', { query: 'n_drag', prompt: 'override' }, true);
    call(file, 'update_module', { query: 'n_board', checked: false }, true);
    if (decision !== 'locked') call(file, 'claim_task', { agent: 'A', nodeId: 'n_drag' }, true);
    assert.deepEqual(readSharedState(file), data);
  }
  parent.decision = 'auto';
  parent.children[0].decision = 'locked';
  writeSharedStateAtomic(data, file);
  call(file, 'update_module', { query: 'n_board', checked: false }, true);
  call(file, 'update_module', { query: 'n_store', sessionId: 'missing', checked: false }, true);
  call(file, 'claim_task', { sessionId: 'missing', agent: 'A' }, true);
  assert.deepEqual(readSharedState(file), data);
});

test('queue and impact share the checked dependency graph; acceptance unlocks a preassigned node', () => {
  const file = makeTempStateFile();
  seedState(file);
  const data = readSharedState(file)!;
  const session = data.sessions[0];
  session.relations[0].type = 'depends';
  const drag = session.tree[0].children[0];
  drag.decision = 'locked';
  drag.criteria = ['在 {{框架}} 下测试'];
  drag.assignee = 'A';
  const storage = session.tree[1];
  storage.checked = false;
  writeSharedStateAtomic(data, file);
  const queue = JSON.parse(call(file, 'list_tasks'));
  assert.deepEqual(queue.ready, []);
  assert.equal(queue.issues[0].type, 'depends');
  const impact = JSON.parse(call(file, 'analyze_impact', { nodeId: 'n_store' }));
  assert.deepEqual(impact.affected.map((t: { nodeId: string }) => t.nodeId).sort(), ['n_board', 'n_drag']);
  storage.checked = true;
  storage.status = 'review';
  writeSharedStateAtomic(data, file);
  call(file, 'claim_task', { agent: 'A' }, true);
  storage.status = 'accepted';
  writeSharedStateAtomic(data, file);
  call(file, 'claim_task', { agent: 'B', nodeId: 'n_drag' }, true);
  const claimed = JSON.parse(call(file, 'claim_task', { agent: 'A' }));
  assert.equal(claimed.nodeId, 'n_drag');
  assert.equal(claimed.status, 'running');
  assert.deepEqual(claimed.criteria, ['在 Vue 3 下测试']);
  assert.equal(claimed.relations[0].type, 'depends');
  assert.match(claimed.context[0].prompt, /Vue 3/);
});

test('report_task enforces ownership and human acceptance, persists history and affected files', () => {
  const file = makeTempStateFile();
  seedState(file);
  const ref = { agent: 'Alice', nodeId: 'n_drag', sessionId: 'sess_1' };
  call(file, 'claim_task', ref);
  const before = readSharedState(file)!;
  const report = { ...ref, message: 'ok', status: 'review', files: ['app.ts'] };
  call(file, 'claim_task', ref, true);
  call(file, 'report_task', { ...report, status: 'accepted' }, true);
  call(file, 'report_task', { ...report, agent: 'Bob' }, true);
  call(file, 'report_task', { ...report, files: [42] }, true);
  call(file, 'update_module', { query: 'n_board', checked: false }, true);
  assert.deepEqual(readSharedState(file), before);
  call(file, 'report_task', { ...report, status: 'blocked', files: ['test.ts'], message: 'pending' });
  call(file, 'report_task', report);
  call(file, 'report_task', report, true);
  const data = readSharedState(file)!;
  assert.ok(data.updatedAt > before.updatedAt);
  const node = data.sessions[0].tree[0].children[0];
  assert.equal(node.status, 'review');
  assert.deepEqual(node.files, ['test.ts', 'app.ts']);
  assert.deepEqual(node.history?.map(h => h.status), ['running', 'blocked', 'review']);
  assert.equal(node.history?.at(-1)?.actor, 'Alice');
});

test('resuming a blocked task rechecks competing file reservations', () => {
  const file = makeTempStateFile();
  seedState(file);
  const data = readSharedState(file)!;
  const tree = data.sessions[0].tree;
  tree[0].children[0].files = tree[1].files = ['shared.ts'];
  writeSharedStateAtomic(data, file);
  const drag = { agent: 'A', nodeId: 'n_drag' };
  const store = { agent: 'B', nodeId: 'n_store' };
  call(file, 'claim_task', drag);
  call(file, 'claim_task', store, true);
  call(file, 'report_task', { ...drag, status: 'blocked', message: 'paused' });
  call(file, 'claim_task', store);
  call(file, 'report_task', { ...drag, status: 'running', message: 'resume' }, true);
  assert.equal(readSharedState(file)!.sessions[0].tree[0].children[0].status, 'blocked');
});

test('concurrent stdio clients cannot claim the same task', async () => {
  const file = makeTempStateFile();
  seedState(file);
  function claim(agent: string) {
    return new Promise<ToolResult>((resolve, reject) => {
      const child = spawn(process.execPath, [fileURLToPath(new URL('../cli.js', import.meta.url))], {
        env: { ...process.env, PROMPTREE_STATE_FILE: file }, windowsHide: true, timeout: 10000,
      });
      let output = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
      child.on('error', reject);
      child.on('close', code => {
        if (code !== 0) return reject(new Error('MCP exit: ' + code));
        try { resolve(JSON.parse(output).result); } catch (error) { reject(error); }
      });
      child.stdin.end(JSON.stringify({
        id: 1, method: 'tools/call', params: { name: 'claim_task', arguments: { agent, nodeId: 'n_drag' } },
      }) + '\n');
    });
  }
  const outcomes = await Promise.all(['A', 'B', 'C', 'D'].map(claim));
  const winners = outcomes.filter(result => !result.isError);
  assert.equal(winners.length, 1);
  assert.equal(JSON.parse(winners[0].content[0].text).assignee, readSharedState(file)?.sessions[0].tree[0].children[0].assignee);
  assert.equal(fs.existsSync(file + '.lock'), false);
});
