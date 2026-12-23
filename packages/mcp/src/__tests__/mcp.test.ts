import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import type { McpSharedState } from '@prompt-mama/core';
import { createPromptMamaMcpServer, readSharedState, writeSharedStateAtomic } from '../index.js';

function makeTempStateFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-mama-mcp-'));
  return path.join(dir, 'state.json');
}

function seedState(filePath: string) {
  const state: McpSharedState = {
    schema: 'prompt-mama-mcp-state/v1',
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
  const server = createPromptMamaMcpServer(file);

  const init = server.handleRequest({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal((init?.result as { serverInfo: { name: string } }).serverInfo.name, 'prompt-mama-mcp');

  const toolsRes = server.handleRequest({ id: 2, method: 'tools/list' });
  const tools = (toolsRes?.result as { tools: Array<{ name: string }> }).tools;
  assert.ok(tools.length >= 6);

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
    params: { uri: 'prompt-mama://active/prompt' },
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
  const server = createPromptMamaMcpServer(file);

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
