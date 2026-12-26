import {
  applyPromptVariables,
  allNodes,
  effectivePrompt,
  nodePath,
  protectedPath,
  recordEvent,
  setChecked,
  countCheckedNodes,
  createNodeId,
  findNodePath,
  getRelationLabel,
  serializeRelationsToText,
  serializeTreeToOutline,
  type FeatureNode,
  type McpSharedState,
  type SessionRecord,
} from '@promptree/core';
import {
  getDefaultStateFilePath,
  readSharedState,
  resolveSession,
} from './store.js';
import { mutateSession, taskTools } from './tasks.js';

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (
    args: Record<string, unknown>,
    ctx: { stateFilePath: string }
  ) => { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
}

function textResult(text: string, isError = false) {
  return {
    content: [{ type: 'text' as const, text }],
    ...(isError ? { isError: true } : {}),
  };
}

function findNodeFuzzy(
  nodes: FeatureNode[],
  query: string
): { node: FeatureNode; path: string[] } | null {
  const exactById = findNodePath(nodes, query);
  if (exactById) return exactById;

  const q = query.trim().toLowerCase();
  let partialMatch: { node: FeatureNode; path: string[] } | null = null;

  const walk = (list: FeatureNode[], acc: string[]): { node: FeatureNode; path: string[] } | null => {
    for (const n of list) {
      const nextPath = [...acc, n.label];
      const lower = n.label.trim().toLowerCase();
      if (lower === q) return { node: n, path: nextPath };
      if (!partialMatch && (lower.includes(q) || (n.prompt ?? '').toLowerCase().includes(q))) {
        partialMatch = { node: n, path: nextPath };
      }
      if (n.children.length > 0) {
        const deep = walk(n.children, nextPath);
        if (deep) return deep;
      }
    }
    return null;
  };

  return walk(nodes, []) ?? partialMatch;
}

function getEffectiveFinalPrompt(state: McpSharedState, session: SessionRecord): string {
  const base = effectivePrompt(session);
  return applyPromptVariables(base || '', state.variableValues ?? {}).trim();
}

export function createPromptreeMcpServer(stateFilePath = getDefaultStateFilePath()) {
  const tools = new Map<string, McpToolDefinition>();

  function registerTool(def: McpToolDefinition) {
    tools.set(def.name, def);
  }

  for (const tool of taskTools) registerTool(tool);

  registerTool({
    name: 'get_active_prompt',
    description:
      'Get the finalized, variable-substituted specification prompt from promptree (current active session or specified sessionId). Use this before implementing a task designed in promptree.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional session ID from list_sessions. Defaults to the currently active session.',
        },
      },
    },
    handler: (args, ctx) => {
      const state = readSharedState(ctx.stateFilePath);
      const session = resolveSession(state, typeof args.sessionId === 'string' ? args.sessionId : undefined);
      if (!state || !session) {
        return textResult(
          'promptree 尚未同步任何会话。请先打开 promptree 桌面端并生成需求树或总提示词。',
          true
        );
      }

      const finalPrompt = getEffectiveFinalPrompt(state, session);
      const counts = countCheckedNodes(session.tree);
      const headerLines = [
        `# promptree 活跃任务：${session.title || '未命名'}`,
        `- Session ID: \`${session.id}\``,
        `- 已勾选模块: ${counts.checked} / ${counts.total}`,
        `- 跨模块关系: ${(session.relations ?? []).length} 条`,
        state.workspace
          ? `- 关联项目目录: \`${state.workspace.rootPath}\` (${state.workspace.detectedStack.join(', ') || '通用'})`
          : '',
        '',
        '---',
        '',
        finalPrompt || '（当前会话尚未生成提示词内容）',
      ].filter((l) => l !== '');

      return textResult(headerLines.join('\n'));
    },
  });

  registerTool({
    name: 'get_node_prompt',
    description:
      'Get the dedicated prompt, sub-modules, and cross-module relations for one specific node/module in promptree by node ID or name.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'Node ID or module label (exact or substring match, e.g. "播放与进度条").',
        },
        sessionId: {
          type: 'string',
          description: 'Optional session ID. Defaults to active session.',
        },
      },
    },
    handler: (args, ctx) => {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) return textResult('缺少 query 参数（请提供模块名称或节点 ID）。', true);

      const state = readSharedState(ctx.stateFilePath);
      const session = resolveSession(state, typeof args.sessionId === 'string' ? args.sessionId : undefined);
      if (!state || !session) {
        return textResult('promptree 尚未同步任何会话。', true);
      }

      const found = findNodeFuzzy(session.tree, query);
      if (!found) {
        return textResult(`未在「${session.title}」中找到匹配「${query}」的模块节点。`, true);
      }

      const directRelations = (session.relations ?? []).filter(
        (r) => r.fromId === found.node.id || r.toId === found.node.id
      );
      const relLines = directRelations.map((r) => {
        const isOut = r.fromId === found.node.id;
        const peer = findNodePath(session.tree, isOut ? r.toId : r.fromId)?.node.label ?? '未知节点';
        const dir = isOut ? `→【${getRelationLabel(r.type)}】→` : `←【${getRelationLabel(r.type)}】←`;
        return `- ${found.node.label} ${dir} ${peer}${r.label ? `（${r.label}）` : ''}`;
      });

      const childrenOutline =
        found.node.children.length > 0
          ? serializeTreeToOutline(found.node.children, { onlyChecked: false })
          : '';

      const promptText = found.node.prompt || '实现「' + found.node.label + '」功能。';

      const out = [
        `## 模块：${found.path.join(' / ')}`,
        `- Node ID: \`${found.node.id}\``,
        `- 状态: ${found.node.checked ? '已勾选纳入' : '未勾选（备选）'}`,
        '',
        '- ' + (found.node.decision ?? 'auto') + ' · ' + (found.node.status ?? 'todo') + ' · ' + (found.node.assignee || '未分配'),
        '### 模块专属提示词',
        promptText,
        ...(found.node.criteria ?? []).map(c => '- 验收：' + c),
        ...(found.node.files ?? []).map(f => '- 文件：' + f),
        relLines.length > 0 ? `\n### 直接跨模块关系\n${relLines.join('\n')}` : '',
        childrenOutline ? `\n### 下级子模块\n${childrenOutline}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      return textResult(applyPromptVariables(out, state.variableValues ?? {}));
    },
  });

  registerTool({
    name: 'list_tree_modules',
    description:
      'Inspect the complete hierarchical feature tree (with node IDs, checked status) and cross-module relations of the active promptree session.',
    inputSchema: {
      type: 'object',
      properties: {
        onlyChecked: {
          type: 'boolean',
          description: 'If true, only list checked/selected modules. Defaults to false.',
        },
        sessionId: {
          type: 'string',
          description: 'Optional session ID.',
        },
      },
    },
    handler: (args, ctx) => {
      const state = readSharedState(ctx.stateFilePath);
      const session = resolveSession(state, typeof args.sessionId === 'string' ? args.sessionId : undefined);
      if (!state || !session) {
        return textResult('promptree 尚未同步任何会话。', true);
      }

      const onlyChecked = Boolean(args.onlyChecked);
      const lines: string[] = [];
      const walk = (nodes: FeatureNode[], depth: number) => {
        for (const n of nodes) {
          if (onlyChecked && !n.checked) continue;
          const indent = '  '.repeat(depth);
          const mark = n.checked ? '[x]' : '[ ]';
          const preview = (n.prompt || '').replace(/\s+/g, ' ').slice(0, 72);
          lines.push(`${indent}- ${mark} **${n.label}** (\`${n.id}\`)${preview ? ` — ${preview}` : ''}`);
          if (n.children.length > 0) walk(n.children, depth + 1);
        }
      };
      walk(session.tree, 0);

      const relText = serializeRelationsToText(session.relations ?? [], session.tree, {
        onlyChecked,
      });

      const body = [
        `# 需求树：${session.title || '未命名'} (\`${session.id}\`)`,
        lines.length > 0 ? lines.join('\n') : '（当前树为空）',
        relText ? `\n## 跨模块关系\n${relText}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      return textResult(body);
    },
  });

  registerTool({
    name: 'list_sessions',
    description:
      'List all saved requirement sessions in promptree so you can locate and load a specific project specification.',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: {
          type: 'string',
          description: 'Optional search keyword to filter sessions by title or input.',
        },
      },
    },
    handler: (args, ctx) => {
      const state = readSharedState(ctx.stateFilePath);
      if (!state || state.sessions.length === 0) {
        return textResult('当前没有已保存的 promptree 会话。');
      }
      const kw = typeof args.keyword === 'string' ? args.keyword.trim().toLowerCase() : '';
      const filtered = kw
        ? state.sessions.filter(
            (s) =>
              (s.title || '').toLowerCase().includes(kw) ||
              (s.rawInput || '').toLowerCase().includes(kw)
          )
        : state.sessions;

      const lines = filtered.map((s) => {
        const counts = countCheckedNodes(s.tree);
        const activeMark = s.id === state.activeSessionId ? ' *(当前活跃)*' : '';
        return `- \`${s.id}\` **${s.title || '未命名'}**${activeMark} — ${counts.checked}/${counts.total} 模块 · ${(s.relations ?? []).length} 条关系`;
      });

      return textResult(lines.join('\n') || '未找到匹配会话。');
    },
  });

  registerTool({
    name: 'list_templates',
    description: 'List reusable prompt/tree templates saved in promptree.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    handler: (_args, ctx) => {
      const state = readSharedState(ctx.stateFilePath);
      const list = state?.templates ?? [];
      if (list.length === 0) {
        return textResult('模板库暂无已保存模板。');
      }
      const lines = list.map(
        (t) => `- \`${t.id}\` **${t.name}** — ${t.tree.length} 个一级模块（原需求：${t.rawInput.slice(0, 40)}）`
      );
      return textResult(lines.join('\n'));
    },
  });

  registerTool({
    name: 'update_module',
    description:
      'Bidirectionally update a module in promptree (toggle checked status, refine its prompt, or append a child module). Changes sync live to the open promptree desktop canvas.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'Target node ID or label.',
        },
        checked: {
          type: 'boolean',
          description: 'Optional new checked state.',
        },
        prompt: {
          type: 'string',
          description: 'Optional new dedicated prompt text for this module.',
        },
        addChildLabel: {
          type: 'string',
          description: 'Optional new child module label to append under this node.',
        },
        addChildPrompt: {
          type: 'string',
          description: 'Optional dedicated prompt for the newly added child module.',
        },
        sessionId: {
          type: 'string',
          description: 'Optional session ID. Defaults to active session.',
        },
      },
    },
    handler: (args, ctx) => mutateSession(ctx.stateFilePath, args, (session) => {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) return textResult('缺少 query 参数。', true);
      const nodes = allNodes(session.tree);
      const exact = nodes.find(n => n.id === query);
      const matches = exact ? [exact] : nodes.filter(n => n.label.trim() === query);
      if (matches.length !== 1) return textResult('模块不存在或有重名，请提供唯一节点 ID。', true);
      const node = matches[0];
      const path = nodePath(session.tree, node.id);
      const scope = [...path, ...allNodes(node.children)];
      if (protectedPath(session.tree, node.id) || scope.some(n => (n.decision ?? 'auto') !== 'auto')) {
        return textResult('此分支包含受保护的用户决策，请在工作台确认后再修改。', true);
      }
      if (scope.some(n => (n.status ?? 'todo') !== 'todo' || n.assignee)) {
        return textResult('已分配、执行中或已验收的任务需先由用户重置。', true);
      }
      const changes: string[] = [];
      if (typeof args.checked === 'boolean') {
        if (!setChecked(session.tree, node.id, args.checked)) return textResult('无法修改选择状态。', true);
        changes.push('checked=' + args.checked);
      }
      if (typeof args.prompt === 'string' && args.prompt.trim()) {
        node.originalPrompt ??= node.prompt;
        changes.push(node.prompt + ' → ' + args.prompt.trim());
        node.prompt = args.prompt.trim();
      }
      if (typeof args.addChildLabel === 'string' && args.addChildLabel.trim()) {
        const label = args.addChildLabel.trim();
        if (nodes.some(n => n.label.trim().toLowerCase() === label.toLowerCase())) {
          return textResult('已有同名节点，请使用不同名称。', true);
        }
        const checked = args.checked !== false;
        node.children.push({
          id: createNodeId('mcp'), label, checked,
          prompt: typeof args.addChildPrompt === 'string' && args.addChildPrompt.trim()
            ? args.addChildPrompt.trim() : '实现「' + label + '」子模块功能。',
          expanded: true, children: [],
        });
        node.expanded = true;
        if (checked) for (const ancestor of path) ancestor.checked = true;
        changes.push('已添加子模块「' + label + '」');
      }
      if (!changes.length) return textResult('未指定任何修改字段。', true);
      recordEvent(node, 'MCP', changes.join('，'));
      session.treeDirty = true;
      session.finalPrompt = effectivePrompt(session);
      return textResult('已更新节点「' + node.label + '」' + changes.join('，'));
    }),
  });

  function listToolsSummary() {
    return Array.from(tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
  }

  function handleRequest(req: JsonRpcRequest): JsonRpcResponse | null {
    const id = req.id ?? null;

    // Notifications (no id) do not receive a JSON-RPC response
    if (req.method.startsWith('notifications/') && req.id === undefined) {
      return null;
    }

    if (req.method === 'initialize') {
      const requestedVersion =
        typeof req.params?.protocolVersion === 'string'
          ? req.params.protocolVersion
          : '2024-11-05';
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: requestedVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: 'promptree-mcp',
            version: '0.2.0',
          },
        },
      };
    }

    if (req.method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (req.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: listToolsSummary() },
      };
    }

    if (req.method === 'tools/call') {
      const name = typeof req.params?.name === 'string' ? req.params.name : '';
      const toolArgs =
        req.params?.arguments && typeof req.params.arguments === 'object'
          ? (req.params.arguments as Record<string, unknown>)
          : {};
      const tool = tools.get(name);
      if (!tool) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Unknown tool: ${name}` },
        };
      }
      try {
        const result = tool.handler(toolArgs, { stateFilePath });
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: textResult(err instanceof Error ? err.message : String(err), true),
        };
      }
    }

    if (req.method === 'resources/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: 'promptree://active/prompt',
              name: 'Active Final Prompt',
              description: '当前活跃需求会话的最终总提示词（已自动替换变量）',
              mimeType: 'text/markdown',
            },
            {
              uri: 'promptree://active/tree',
              name: 'Active Prompt Tree & Relations (JSON)',
              description: '当前活跃需求会话的完整树结构与跨模块关系图谱',
              mimeType: 'application/json',
            },
          ],
        },
      };
    }

    if (req.method === 'resources/read') {
      const uri = typeof req.params?.uri === 'string' ? req.params.uri : '';
      const state = readSharedState(stateFilePath);
      const session = resolveSession(state);

      if (uri === 'promptree://active/prompt') {
        const text = state && session ? getEffectiveFinalPrompt(state, session) : '';
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'text/markdown', text }],
          },
        };
      }

      if (uri === 'promptree://active/tree') {
        const payload = session
          ? {
              id: session.id,
              title: session.title,
              rawInput: session.rawInput,
              tree: session.tree,
              relations: session.relations ?? [],
            }
          : null;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(payload, null, 2),
              },
            ],
          },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32002, message: `Resource not found: ${uri}` },
      };
    }

    if (req.method === 'prompts/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          prompts: [
            {
              name: 'active-spec',
              description: '直接注入 promptree 当前活跃需求的总提示词规格书',
              arguments: [],
            },
          ],
        },
      };
    }

    if (req.method === 'prompts/get') {
      const name = typeof req.params?.name === 'string' ? req.params.name : '';
      if (name !== 'active-spec') {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown prompt: ${name}` },
        };
      }
      const state = readSharedState(stateFilePath);
      const session = resolveSession(state);
      const text =
        state && session
          ? getEffectiveFinalPrompt(state, session)
          : '当前 promptree 暂无活跃规格书。';
      return {
        jsonrpc: '2.0',
        id,
        result: {
          description: session?.title || 'promptree Active Spec',
          messages: [
            {
              role: 'user',
              content: { type: 'text', text },
            },
          ],
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    };
  }

  return {
    stateFilePath,
    registerTool,
    listToolsSummary,
    handleRequest,
  };
}
