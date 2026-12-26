import {
  allNodes, applyPromptVariables, findNodePath, impactOf, nodePath, readyTasks, recordEvent, validateTree,
  type FeatureNode, type McpSharedState, type SessionRecord,
} from '@promptree/core';
import { readSharedState, resolveSession, withStateLock, writeSharedStateAtomic } from './store.js';
import type { McpToolDefinition } from './server.js';

type Args = Record<string, unknown>;
type ToolResult = ReturnType<McpToolDefinition['handler']>;

function json(data: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }] };
}

function requireText(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Missing or invalid ' + name);
  return value.trim();
}

function load(file: string, args: Args) {
  const state = readSharedState(file);
  const session = resolveSession(state, args.sessionId === undefined
    ? undefined : requireText(args.sessionId, 'sessionId'));
  if (!state || !session) throw new Error('No matching session. Check list_sessions.');
  session.relations ??= [];
  return { state, session };
}

/** Only commit a successful operation. Reads must occur after locking. */
export function mutateSession(
  file: string,
  args: Args,
  run: (session: SessionRecord, state: McpSharedState) => ToolResult
): ToolResult {
  return withStateLock(file, () => {
    const { state, session } = load(file, args);
    const result = run(session, state);
    if (!result.isError) {
      state.updatedAt = session.updatedAt = Math.max(Date.now(), (state.updatedAt || 0) + 1);
      state.updatedBy = 'mcp';
      writeSharedStateAtomic(state, file);
    }
    return result;
  });
}

function summary(node: FeatureNode) {
  return {
    nodeId: node.id, label: node.label, checked: node.checked, decision: node.decision ?? 'auto',
    status: node.status ?? 'todo', assignee: node.assignee, files: node.files ?? [],
  };
}

function getNode(session: SessionRecord, args: Args) {
  const found = findNodePath(session.tree, requireText(args.nodeId, 'nodeId'));
  if (!found) throw new Error('Unknown nodeId. Check list_tasks.');
  return found.node;
}

function taskDetails(session: SessionRecord, node: FeatureNode, state: McpSharedState) {
  const ancestors = nodePath(session.tree, node.id);
  const ids = new Set(ancestors.map(n => n.id));
  const resolve = (text: string) => applyPromptVariables(text, state.variableValues ?? {});
  return {
    sessionId: session.id, ...summary(node),
    path: ancestors.map(n => n.label),
    prompt: resolve(node.prompt),
    criteria: (node.criteria ?? []).map(resolve),
    excluded: allNodes(session.tree).filter(n => n.decision === 'excluded' || n.decision === 'undecided')
      .map(n => ({ nodeId: n.id, label: n.label, decision: n.decision })),
    context: ancestors.slice(0, -1).map(n => ({
      nodeId: n.id, prompt: resolve(n.prompt), criteria: (n.criteria ?? []).map(resolve),
    })),
    relations: session.relations.filter(r => ids.has(r.fromId) || ids.has(r.toId)),
    history: node.history ?? [],
  };
}

const sessionId = { type: 'string', description: 'Use the sessionId from list_tasks to pin the project.' };
const nodeId = { type: 'string', description: 'Node ID from list_tasks.' };
const agent = { type: 'string', description: 'Stable, distinct name for this worker.' };

export const taskTools: McpToolDefinition[] = [
  {
    name: 'list_tasks',
    description: 'Inspect assignment, status, ready node IDs and validation issues before claiming a task.',
    inputSchema: { type: 'object', properties: { sessionId } },
    handler: (args, ctx) => {
      const { session } = load(ctx.stateFilePath, args);
      const { tree, relations } = session;
      return json({
        sessionId: session.id,
        tasks: allNodes(tree).map(summary),
        ready: readyTasks(tree, relations).map(n => n.id),
        issues: validateTree(tree, relations).map(({ type, from, to, relation }) => ({
          type, fromId: from.id, toId: to.id, relationId: relation.id,
        })),
      });
    },
  },
  {
    name: 'analyze_impact',
    description: 'Trace a proposed node change to affected tasks, owners and files.',
    inputSchema: { type: 'object', required: ['nodeId'], properties: { nodeId, sessionId } },
    handler: (args, ctx) => {
      const { session } = load(ctx.stateFilePath, args);
      const node = getNode(session, args);
      return json({
        sessionId: session.id, source: summary(node),
        affected: impactOf(session.tree, session.relations, node.id).map(summary),
      });
    },
  },
  {
    name: 'claim_task',
    description: 'Atomically claim a ready task for one worker. Omit nodeId to get the next eligible task. Implement only this task, then report_task.',
    inputSchema: { type: 'object', required: ['agent'], properties: { agent, nodeId, sessionId } },
    handler: (args, ctx) => mutateSession(ctx.stateFilePath, args, (session, state) => {
      const worker = requireText(args.agent, 'agent');
      const target = args.nodeId === undefined ? undefined : requireText(args.nodeId, 'nodeId');
      const ready = readyTasks(session.tree, session.relations);
      const node = ready.find(n => (!target || target === n.id) && (!n.assignee || n.assignee === worker));
      if (!node) throw new Error('No eligible task. Check dependencies, assignments and status in list_tasks.');
      node.assignee = worker;
      node.status = 'running';
      recordEvent(node, worker, 'Claimed task');
      return json(taskDetails(session, node, state));
    }),
  },
  {
    name: 'report_task',
    description: 'Report progress, blockers or request human review of a claimed task. Only the assignee can report. Acceptance is manual.',
    inputSchema: {
      type: 'object', required: ['agent', 'nodeId', 'status', 'message'],
      properties: {
        agent, nodeId, sessionId,
        status: { type: 'string', enum: ['running', 'blocked', 'review'] },
        message: { type: 'string', description: 'Progress, blocker or verification evidence.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Changed project files.' },
      },
    },
    handler: (args, ctx) => mutateSession(ctx.stateFilePath, args, (session, state) => {
      const node = getNode(session, args);
      const worker = requireText(args.agent, 'agent');
      const message = requireText(args.message, 'message');
      const status = args.status;
      if (status !== 'running' && status !== 'blocked' && status !== 'review') {
        throw new Error('Allowed status: running, blocked, review.');
      }
      if (node.assignee !== worker || (node.status !== 'running' && node.status !== 'blocked')) {
        throw new Error('This task is not active for this worker.');
      }
      if (nodePath(session.tree, node.id).some(n => !n.checked || n.decision === 'excluded' || n.decision === 'undecided')) {
        throw new Error('Task is outside the current scope.');
      }
      if (args.files !== undefined) {
        if (!Array.isArray(args.files)) throw new Error('files must be an array of paths.');
        node.files = [...new Set([...(node.files ?? []), ...args.files.map(f => requireText(f, 'file'))])];
      }
      if (status !== 'blocked') {
        // Test eligibility without counting this worker's existing file reservation.
        // A failed mutation discards this entire in-memory snapshot.
        node.status = 'todo';
        if (!readyTasks(session.tree, session.relations).includes(node)) {
          throw new Error('Task has a new dependency or file conflict. Report blocked and check list_tasks.');
        }
      }
      node.status = status;
      recordEvent(node, worker, message);
      return json(taskDetails(session, node, state));
    }),
  },
];
