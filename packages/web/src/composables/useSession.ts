import { computed, ref, watch } from 'vue';
import {
  allNodes, decisionConstraints, effectivePrompt, nodePath, protectedPath,
  reconcileTree, recordEvent, setChecked, validateTree, impactOf,
  applyPromptVariables,
  assemblePromptFromTree,
  buildComposePromptMessages,
  buildDecomposeTreeMessages,
  buildEnrichNodePromptMessages,
  buildExpandNodeMessages,
  buildRefineTreeMessages,
  CHILDREN_JSON_DELIMITER,
  countCheckedNodes,
  createNodeId,
  estimateTokens,
  extractPromptVariables,
  findNodePath,
  formatExportPrompt,
  parseNodeExpandOutput,
  parsePartialTreeNodes,
  parseTreeDecomposeOutput,
  serializeTreeToOutline,
  THINKING_DELIMITER,
  TREE_JSON_DELIMITER,
  type ExportFormat,
  type FeatureNode,
  type McpSharedState,
  type NodeRelation,
  type ProjectLink,
  type PromptTemplateId,
  type PromptVersion,
  type RelationType,
  type SavedTemplate,
  type SessionRecord,
} from '@promptree/core';
import { sharedLlmClient } from '@/utils/transport';
import { useSettings } from './useSettings';
import { useWorkspace } from './useWorkspace';
import { useSkills } from './useSkills';

const SESSIONS_KEY = 'promptree_sessions_v7';
const TEMPLATES_KEY = 'promptree_templates_v1';

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function createBlankSession(templateId: PromptTemplateId = 'feature'): SessionRecord {
  const now = Date.now();
  return {
    id: createId('sess'),
    title: '新需求',
    createdAt: now,
    updatedAt: now,
    templateId,
    rawInput: '',
    thinkingLog: '',
    tree: [],
    relations: [],
    treeDirty: false,
    versions: [],
    activeVersionId: '',
    finalPrompt: '',
    executionRuns: [],
    compareRuns: [],
    cheapInputTokens: 0,
    cheapOutputTokens: 0,
    includeWorkspaceContext: true,
  };
}

function loadSessions(): SessionRecord[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [createBlankSession()];
    const parsed = JSON.parse(raw) as SessionRecord[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [createBlankSession()];
    return parsed.map((item) => ({ ...createBlankSession(), ...item }));
  } catch {
    return [createBlankSession()];
  }
}

function loadSavedTemplates(): SavedTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedTemplate[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const sessions = ref<SessionRecord[]>(loadSessions());
const savedTemplates = ref<SavedTemplate[]>(loadSavedTemplates());
const activeSessionId = ref<string>(sessions.value[0].id);
const selectedNodeId = ref<string | null>(null);
const variableValues = ref<Record<string, string>>({});

// Stream previews stay out of persisted sessions and the MCP execution queue.
const previewTree = ref<FeatureNode[]>([]);
const isDecomposing = ref(false);
const expandingNodeId = ref<string | null>(null);
const enrichingNodeId = ref<string | null>(null);
const isComposing = ref(false);
const liveThinking = ref('');
const errorMessage = ref('');
const statusToast = ref('');

interface GraphSnapshot {
  tree: FeatureNode[];
  relations: NodeRelation[];
}

const undoMap = ref<Record<string, GraphSnapshot[]>>({});
const redoMap = ref<Record<string, GraphSnapshot[]>>({});
const MAX_HISTORY = 40;

function cloneGraphSnapshot(session: SessionRecord): GraphSnapshot {
  return {
    tree: JSON.parse(JSON.stringify(session.tree)) as FeatureNode[],
    relations: JSON.parse(JSON.stringify(session.relations ?? [])) as NodeRelation[],
  };
}

function isDescendantNode(node: FeatureNode, targetId: string): boolean {
  for (const child of node.children) {
    if (child.id === targetId || isDescendantNode(child, targetId)) return true;
  }
  return false;
}

function detachNodeFromTree(nodes: FeatureNode[], targetId: string): FeatureNode | null {
  const idx = nodes.findIndex((n) => n.id === targetId);
  if (idx !== -1) {
    const [removed] = nodes.splice(idx, 1);
    return removed;
  }
  for (const n of nodes) {
    if (n.children.length > 0) {
      const found = detachNodeFromTree(n.children, targetId);
      if (found) return found;
    }
  }
  return null;
}

watch(() => {
  const s = sessions.value.find(item => item.id === activeSessionId.value);
  return [s, s?.rawInput] as const;
}, ([session, raw], [previous, old]) => {
  if (session && previous === session && raw !== old && session.tree.length) session.treeDirty = true;
}, { flush: 'sync' });
let activeAbortController: AbortController | null = null;
let mcpSyncTimer: ReturnType<typeof setTimeout> | null = null;
let mcpListenerBound = false;
let suppressNextMcpSync = false;
let seenMcpTimestamp = 0;

function scheduleMcpSync(
  ws: { rootPath: string; name: string; detectedStack: string[] } | null
) {
  if (!window.promptree?.syncMcpState || suppressNextMcpSync) return;
  if (mcpSyncTimer) clearTimeout(mcpSyncTimer);
  mcpSyncTimer = setTimeout(() => {
    const payload: McpSharedState = {
      schema: 'promptree-mcp-state/v1',
      updatedAt: seenMcpTimestamp,
      updatedBy: 'desktop',
      activeSessionId: activeSessionId.value,
      variableValues: { ...variableValues.value },
      workspace: ws
        ? {
            rootPath: ws.rootPath,
            name: ws.name,
            detectedStack: [...ws.detectedStack],
          }
        : null,
      sessions: JSON.parse(JSON.stringify(sessions.value.slice(0, 50))) as SessionRecord[],
      templates: JSON.parse(JSON.stringify(savedTemplates.value.slice(0, 60))) as SavedTemplate[],
    };
    void window.promptree?.syncMcpState(payload).catch((err) => {
      errorMessage.value = 'MCP sync · ' + String(err);
    });
  }, 240);
}

watch(
  sessions,
  (val) => {
    try {
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(val.slice(0, 50)));
    } catch {
      errorMessage.value = 'Storage full · 请立即导出备份 / Export a backup before closing';
    }
  },
  { deep: true }
);

watch(
  savedTemplates,
  (val) => {
    try {
      localStorage.setItem(TEMPLATES_KEY, JSON.stringify(val.slice(0, 60)));
    } catch {
      errorMessage.value = 'Storage full · 请立即导出备份 / Export a backup before closing';
    }
  },
  { deep: true }
);

function removeNodeFromTree(nodes: FeatureNode[], targetId: string): boolean {
  const idx = nodes.findIndex((n) => n.id === targetId);
  if (idx !== -1) {
    nodes.splice(idx, 1);
    return true;
  }
  for (const n of nodes) {
    if (n.children.length > 0 && removeNodeFromTree(n.children, targetId)) {
      return true;
    }
  }
  return false;
}

function extractLiveThinking(raw: string, stopMarker: string): string {
  const cleaned = raw.replace(/<think>|<\/think>/gi, '');
  const idx = cleaned.indexOf(stopMarker);
  const segment = idx !== -1 ? cleaned.slice(0, idx) : cleaned;
  return segment.replace(THINKING_DELIMITER, '').trim();
}

function triggerDownload(filename: string, mime: string, content: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function useSession() {
  const { settings, hasValidModelConfig } = useSettings();
  const { workspace } = useWorkspace();
  const { activeSkills } = useSkills();

  if (!mcpListenerBound && window.promptree?.syncMcpState) {
    mcpListenerBound = true;
    watch(
      [sessions, activeSessionId, savedTemplates, variableValues, workspace],
      () => {
        scheduleMcpSync(workspace.value);
      },
      { deep: true, immediate: true }
    );

    window.promptree.onMcpExternalState?.((incoming) => {
      if (!incoming || !Array.isArray(incoming.sessions) || incoming.sessions.length === 0) {
        return;
      }
      if (incoming.updatedAt <= seenMcpTimestamp) return;
      seenMcpTimestamp = incoming.updatedAt;
      if (mcpSyncTimer) clearTimeout(mcpSyncTimer);
      stopActiveRequest();
      undoMap.value = {};
      redoMap.value = {};
      suppressNextMcpSync = true;
      variableValues.value = incoming.variableValues ?? {};
      sessions.value = incoming.sessions.map((item) => ({ ...createBlankSession(), ...item,
        project: sessions.value.find(s => s.id === item.id)?.project }));
      if (incoming.activeSessionId) {
        activeSessionId.value = incoming.activeSessionId;
      }
      if (Array.isArray(incoming.templates)) {
        savedTemplates.value = incoming.templates;
      }
      queueMicrotask(() => { suppressNextMcpSync = false; });
      notify(settings.locale === 'en' ? 'Tree updated via MCP' : 'MCP 客户端已更新需求树');
    });
  }

  const activeSession = computed<SessionRecord>(() => {
    return (
      sessions.value.find((s) => s.id === activeSessionId.value) ?? sessions.value[0]
    );
  });

  const treeCounts = computed(() => countCheckedNodes(activeSession.value.tree));

  const selectedNodeInfo = computed(() => {
    if (!selectedNodeId.value) return null;
    return findNodePath(activeSession.value.tree, selectedNodeId.value);
  });

  const currentPrompt = computed(() => effectivePrompt(activeSession.value));
  const detectedVariables = computed(() =>
    extractPromptVariables(currentPrompt.value)
  );

  const resolvedFinalPrompt = computed(() =>
    applyPromptVariables(currentPrompt.value, variableValues.value)
  );

  const finalPromptTokens = computed(() =>
    estimateTokens(resolvedFinalPrompt.value)
  );

  const canUndo = computed(
    () => (undoMap.value[activeSession.value.id]?.length ?? 0) > 0
  );

  const canRedo = computed(
    () => (redoMap.value[activeSession.value.id]?.length ?? 0) > 0
  );

  function pushUndoSnapshot() {
    const s = activeSession.value;
    const stack = undoMap.value[s.id] ?? [];
    stack.push(cloneGraphSnapshot(s));
    if (stack.length > MAX_HISTORY) stack.shift();
    undoMap.value[s.id] = stack;
    redoMap.value[s.id] = [];
  }

  function undo() {
    const s = activeSession.value;
    const stack = undoMap.value[s.id];
    if (!stack || stack.length === 0) return;
    const prev = stack.pop()!;
    const rStack = redoMap.value[s.id] ?? [];
    rStack.push(cloneGraphSnapshot(s));
    if (rStack.length > MAX_HISTORY) rStack.shift();
    redoMap.value[s.id] = rStack;
    s.tree = prev.tree;
    s.relations = prev.relations;
    s.treeDirty = true;
    s.updatedAt = Date.now();
    notify(settings.locale === 'en' ? 'Undone' : '已撤销');
  }

  function redo() {
    const s = activeSession.value;
    const rStack = redoMap.value[s.id];
    if (!rStack || rStack.length === 0) return;
    const next = rStack.pop()!;
    const uStack = undoMap.value[s.id] ?? [];
    uStack.push(cloneGraphSnapshot(s));
    undoMap.value[s.id] = uStack;
    s.tree = next.tree;
    s.relations = next.relations;
    s.treeDirty = true;
    s.updatedAt = Date.now();
    notify(settings.locale === 'en' ? 'Redone' : '已重做');
  }

  function notify(msg: string) {
    statusToast.value = msg;
    setTimeout(() => {
      if (statusToast.value === msg) statusToast.value = '';
    }, 2200);
  }

  function createSession(templateId: PromptTemplateId = 'feature') {
    stopActiveRequest();
    const s = createBlankSession(templateId);
    s.title = settings.locale === 'en' ? 'New Task' : '新需求';
    sessions.value.unshift(s);
    activeSessionId.value = s.id;
    selectedNodeId.value = null;
    errorMessage.value = '';
    liveThinking.value = '';
    return s;
  }

  function importProjectTree(title: string, rawInput: string, tree: FeatureNode[], relations: NodeRelation[], project?: ProjectLink) {
    const session = createSession();
    Object.assign(session, { title, rawInput, tree, relations, project, treeDirty: true });
    selectedNodeId.value = tree[0]?.id ?? null;
    instantAssemblePrompt();
  }

  function selectSession(id: string) {
    stopActiveRequest();
    activeSessionId.value = id;
    selectedNodeId.value = null;
    errorMessage.value = '';
    liveThinking.value = '';
  }

  function deleteSession(id: string) {
    if (sessions.value.length <= 1) {
      sessions.value = [createBlankSession()];
      activeSessionId.value = sessions.value[0].id;
      return;
    }
    const idx = sessions.value.findIndex((s) => s.id === id);
    if (idx !== -1) {
      sessions.value.splice(idx, 1);
      if (activeSessionId.value === id) {
        activeSessionId.value = sessions.value[Math.max(0, idx - 1)].id;
      }
    }
  }

  function clearAllSessions() {
    const blank = createBlankSession();
    blank.title = settings.locale === 'en' ? 'New Task' : '新需求';
    sessions.value = [blank];
    activeSessionId.value = blank.id;
    selectedNodeId.value = null;
    undoMap.value = {};
    redoMap.value = {};
    notify(settings.locale === 'en' ? 'History cleared' : '已清空历史会话');
  }

  function saveCurrentAsTemplate(customName?: string) {
    const s = activeSession.value;
    if (!effectivePrompt(s).trim() && s.tree.length === 0) {
      notify(settings.locale === 'en' ? 'Nothing to save yet' : '当前没有可保存的内容');
      return;
    }
    const name = (customName || s.title || s.rawInput.slice(0, 20) || 'Untitled').trim();
    const tpl: SavedTemplate = {
      id: createId('tpl'),
      name,
      createdAt: Date.now(),
      rawInput: s.rawInput,
      tree: JSON.parse(JSON.stringify(s.tree)) as FeatureNode[],
      relations: JSON.parse(JSON.stringify(s.relations ?? [])) as NodeRelation[],
      finalPrompt: effectivePrompt(s),
    };
    savedTemplates.value.unshift(tpl);
    notify(settings.locale === 'en' ? `Saved template "${name}"` : `已存为模板「${name}」`);
  }

  function applyTemplate(templateId: string) {
    const tpl = savedTemplates.value.find((t) => t.id === templateId);
    if (!tpl) return;
    const s = createBlankSession('feature');
    s.title = tpl.name;
    s.rawInput = tpl.rawInput;
    s.tree = JSON.parse(JSON.stringify(tpl.tree)) as FeatureNode[];
    for (const node of allNodes(s.tree)) {
      delete node.assignee;
      delete node.history;
      delete node.status;
    }
    s.relations = JSON.parse(JSON.stringify(tpl.relations)) as NodeRelation[];
    s.finalPrompt = tpl.finalPrompt;
    if (tpl.finalPrompt.trim()) {
      pushVersion(s, tpl.finalPrompt, 'V1 · Template', 'composed');
    }
    sessions.value.unshift(s);
    activeSessionId.value = s.id;
    selectedNodeId.value = null;
    notify(settings.locale === 'en' ? `Loaded "${tpl.name}"` : `已载入模板「${tpl.name}」`);
  }

  function deleteTemplate(templateId: string) {
    const idx = savedTemplates.value.findIndex((t) => t.id === templateId);
    if (idx !== -1) {
      savedTemplates.value.splice(idx, 1);
      notify(settings.locale === 'en' ? 'Template deleted' : '已删除模板');
    }
  }

  function exportSessionsBackup() {
    const payload = {
      schema: 'promptree-backup/v1',
      exportedAt: new Date().toISOString(),
      sessions: sessions.value.map(session => ({ ...session, project: undefined })),
      templates: savedTemplates.value,
    };
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(
      `promptree-backup-${stamp}.json`,
      'application/json;charset=utf-8',
      JSON.stringify(payload, null, 2)
    );
    notify(settings.locale === 'en' ? 'Backup exported' : '已导出本地数据备份');
  }

  function importSessionsBackup(rawJson: string): boolean {
    try {
      const parsed = JSON.parse(rawJson) as {
        sessions?: SessionRecord[];
        templates?: SavedTemplate[];
      };
      let imported = 0;
      if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
        const existingIds = new Set(sessions.value.map((s) => s.id));
        const incoming = parsed.sessions
          .filter((item) => item && typeof item.id === 'string' && !existingIds.has(item.id))
          .map((item) => ({ ...createBlankSession(), ...item, project: undefined }));
        if (incoming.length > 0) {
          sessions.value.unshift(...incoming);
          activeSessionId.value = incoming[0].id;
          imported += incoming.length;
        }
      }
      if (Array.isArray(parsed.templates) && parsed.templates.length > 0) {
        const existingTplIds = new Set(savedTemplates.value.map((t) => t.id));
        const incomingTpls = parsed.templates.filter(
          (t) => t && typeof t.id === 'string' && !existingTplIds.has(t.id)
        );
        if (incomingTpls.length > 0) {
          savedTemplates.value.unshift(...incomingTpls);
          imported += incomingTpls.length;
        }
      }
      notify(
        settings.locale === 'en'
          ? imported > 0
            ? `Imported ${imported} items`
            : 'No new items to import'
          : imported > 0
            ? `已导入 ${imported} 条记录`
            : '没有新增记录可导入'
      );
      return true;
    } catch {
      notify(settings.locale === 'en' ? 'Invalid JSON file' : '导入失败：JSON 格式无效');
      return false;
    }
  }

  function pushVersion(
    session: SessionRecord,
    content: string,
    label: string,
    source: PromptVersion['source']
  ) {
    const version: PromptVersion = {
      id: createId('ver'),
      createdAt: Date.now(),
      label,
      content,
      source,
    };
    session.versions.push(version);
    session.activeVersionId = version.id;
    session.finalPrompt = content;
    session.updatedAt = Date.now();
  }

  function switchVersion(versionId: string) {
    const s = activeSession.value;
    const found = s.versions.find((v) => v.id === versionId);
    if (found) {
      s.activeVersionId = found.id;
      s.finalPrompt = found.content;
      s.treeDirty = false;
    }
  }

  function stopActiveRequest() {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    isDecomposing.value = false;
    previewTree.value = [];
    expandingNodeId.value = null;
    enrichingNodeId.value = null;
    isComposing.value = false;
  }

  function selectNode(nodeId: string | null) {
    selectedNodeId.value = nodeId;
  }

  function isProtected(id: string, includeChildren = false) {
    const tree = activeSession.value.tree;
    const node = findNodePath(tree, id)?.node;
    if (protectedPath(tree, id) || (includeChildren && node &&
      allNodes(node.children).some(n => n.decision && n.decision !== 'auto'))) {
      notify(settings.locale === 'en' ? 'Unlock the decision in Workbench first' : '请先在工作台解除受保护的决策');
      return true;
    }
    return false;
  }

  function invalidateAcceptance(node: FeatureNode) {
    const s = activeSession.value;
    for (const target of [node, ...impactOf(s.tree, s.relations, node.id)]) {
      if (target.status !== 'accepted') continue;
      target.status = 'todo';
      recordEvent(target, 'promptree', settings.locale === 'en' ? 'Specification changed: ' + node.label : '需求变更，需重新验收 · ' + node.label);
    }
  }

  function updateTask(id: string, patch: Partial<FeatureNode>, message?: string) {
    const s = activeSession.value;
    const path = nodePath(s.tree, id);
    const node = path.pop();
    if (!node) return;
    const en = settings.locale === 'en';
    if ((patch.decision || patch.criteria) && path.some(n => n.decision && n.decision !== 'auto')) {
      notify(en ? 'Unlock the parent first' : '请先解锁父节点');
      return;
    }
    if (patch.criteria && isProtected(id)) return;
    if (['excluded','undecided'].includes(patch.decision ?? '') &&
        allNodes(node.children).some(n => n.decision === 'locked')) {
      notify(en ? 'Unlock descendants first' : '请先解锁已确认的子节点');
      return;
    }
    if (patch.status === 'accepted' && (!node.checked ||
      node.children.some(c => c.checked && c.status !== 'accepted') ||
      validateTree(s.tree,s.relations).some(i => i.from === node || (i.type === 'conflict' && i.to === node)) ||
      s.relations.some(r => r.fromId === id && r.type === 'depends' && findNodePath(s.tree,r.toId)?.node.status !== 'accepted'))) {
      notify(en ? 'Resolve issues and accept prerequisites first' : '请先解决冲突并验收前置任务和子模块');
      return;
    }
    pushUndoSnapshot();
    node.originalPrompt ??= node.prompt;
    const changes: string[] = [];
    if (patch.decision) {
      node.decision = patch.decision;
      if (node.decision === 'locked') {
        node.checked = true;
        path.forEach(n => { n.checked = true; });
      } else if (node.decision !== 'auto') {
        allNodes([node]).forEach(n => { n.checked = false; });
        for (const p of path.reverse()) p.checked = p.children.some(n => n.checked);
      }
      changes.push((en ? 'Decision ' : '决策 ') + patch.decision);
    }
    if (patch.criteria) {
      changes.push((node.criteria ?? []).join(' / ') + ' → ' + patch.criteria.join(' / '));
      node.criteria = patch.criteria;
    }
    if (patch.files) {
      node.files = patch.files;
      changes.push(en ? 'Updated files' : '关联文件已更新');
    }
    if (patch.decision || patch.criteria || patch.files) s.treeDirty = true;
    if (patch.criteria || !node.checked || (node.status === 'accepted' && patch.status && patch.status !== 'accepted')) invalidateAcceptance(node);
    if (patch.status) node.status = patch.status;
    if ('assignee' in patch) {
      node.assignee = patch.assignee?.trim();
      changes.push(node.assignee || (en ? 'Unassigned' : '已取消指派'));
    }
    if (message?.trim()) changes.push(message.trim());
    recordEvent(node, en ? 'You' : '用户', changes.join(' · ') || (en ? 'Status updated' : '更新状态'));
    s.updatedAt = Date.now();
  }

  function updateNodePrompt(nodeId: string, prompt: string, actor = 'User') {
    const found = findNodePath(activeSession.value.tree, nodeId);
    if (!found || found.node.prompt === prompt || isProtected(nodeId)) return;
    pushUndoSnapshot();
    const n = found.node;
    n.originalPrompt ??= n.prompt;
    const old = n.prompt;
    n.prompt = prompt;
    invalidateAcceptance(n);
    recordEvent(n, actor, old + ' → ' + prompt);
    activeSession.value.treeDirty = true;
    activeSession.value.updatedAt = Date.now();
  }

  function missingApiMsg(): string {
    return settings.locale === 'en'
      ? 'Please configure your Model API Key in Settings first'
      : '请先在右上角「API 设置」中配置模型 API Key';
  }

  async function enrichNodePromptWithAi(nodeId: string, userInstruction?: string) {
    const s = activeSession.value;
    const found = findNodePath(s.tree, nodeId);
    if (!found || isProtected(nodeId)) return;
    if (!hasValidModelConfig()) {
      errorMessage.value = missingApiMsg();
      return;
    }

    stopActiveRequest();
    errorMessage.value = '';
    enrichingNodeId.value = nodeId;

    try {
      const childrenSummary =
        found.node.children.length > 0
          ? serializeTreeToOutline(found.node.children, { onlyChecked: true })
          : undefined;
      const messages = buildEnrichNodePromptMessages({
        rawInput: s.rawInput,
        targetPath: found.path,
        currentPrompt: found.node.prompt,
        childrenSummary,
        userInstruction,
        workspace: workspace.value,
        includeWorkspace: s.includeWorkspaceContext && Boolean(workspace.value),
        activeSkills: activeSkills.value,
        limits: settings.decomposeLimits,
      });
      const before = found.node.prompt;
      activeAbortController = new AbortController();
      const fullText = await sharedLlmClient.stream(settings.model, messages, {
        signal: activeAbortController.signal, onChunk: () => {},
      });
      if (s !== activeSession.value || before !== found.node.prompt || !fullText.trim()) return;
      updateNodePrompt(nodeId, fullText.trim(), 'AI');
      notify(settings.locale === 'en' ? 'Module prompt refined' : '模块提示词已细化');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        errorMessage.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      enrichingNodeId.value = null;
      activeAbortController = null;
    }
  }

  async function copyNodePrompt(nodeId: string) {
    const found = findNodePath(activeSession.value.tree, nodeId);
    if (!found) return;
    const childOutline =
      found.node.children.length > 0
        ? serializeTreeToOutline(found.node.children, { onlyChecked: true })
        : '';
    const parts = [
      `## ${found.path.join(' / ')}`,
      found.node.prompt?.trim() || found.node.label,
      childOutline ? `\n### Sub-modules\n${childOutline}` : '',
    ].filter(Boolean);
    for (const criterion of found.node.criteria ?? []) parts.push('- 验收：' + criterion);
    parts.push(decisionConstraints(activeSession.value.tree, activeSession.value.relations));
    const payload = applyPromptVariables(parts.join('\n\n'), variableValues.value);
    try {
      if (window.promptree?.copyText) {
        await window.promptree.copyText(payload);
      } else {
        await navigator.clipboard.writeText(payload);
      }
      notify(
        settings.locale === 'en'
          ? `Copied "${found.node.label}"`
          : `已复制「${found.node.label}」提示词`
      );
    } catch {
      notify(settings.locale === 'en' ? 'Copy failed' : '复制失败');
    }
  }

  function toggleNodeCheck(nodeId: string) {
    const s = activeSession.value;
    const n = findNodePath(s.tree, nodeId)?.node;
    if (!n || isProtected(nodeId)) return;
    pushUndoSnapshot();
    if (!setChecked(s.tree, nodeId, !n.checked)) {
      notify(settings.locale === 'en' ? 'Locked items remain selected' : '已保留锁定的选项');
    }
    invalidateAcceptance(n);
    recordEvent(n, 'User', n.checked ? '✓ ' + n.label : '− ' + n.label);
    s.treeDirty = true;
    s.updatedAt = Date.now();
  }

  function toggleNodeExpand(nodeId: string) {
    const found = findNodePath(activeSession.value.tree, nodeId);
    if (found) {
      found.node.expanded = !found.node.expanded;
    }
  }

  function updateNodeLabel(nodeId: string, label: string, note?: string) {
    const found = findNodePath(activeSession.value.tree, nodeId);
    if (found && label.trim() && !isProtected(nodeId)) {
      pushUndoSnapshot();
      recordEvent(found.node, 'User', found.node.label + ' → ' + label.trim());
      invalidateAcceptance(found.node);
      found.node.label = label.trim();
      if (note !== undefined) found.node.note = note.trim() || undefined;
      activeSession.value.treeDirty = true;
      activeSession.value.updatedAt = Date.now();
    }
  }

  function addNode(parentId: string | null, label: string) {
    const trimmed = label.trim();
    if (!trimmed || (parentId && isProtected(parentId))) return;
    const s = activeSession.value;
    pushUndoSnapshot();
    const newNode: FeatureNode = {
      id: createNodeId('u'),
      label: trimmed,
      prompt: `实现「${trimmed}」功能，保证交互清晰流畅，覆盖空态、加载态与异常提示。`,
      checked: true,
      expanded: true,
      children: [],
    };
    if (!parentId) {
      s.tree.push(newNode);
    } else {
      const found = findNodePath(s.tree, parentId);
      if (found) {
        invalidateAcceptance(found.node);
        for (const parent of nodePath(s.tree, parentId)) parent.checked = true;
        found.node.children.push(newNode);
        found.node.expanded = true;
        found.node.checked = true;
      }
    }
    s.treeDirty = true;
    s.updatedAt = Date.now();
  }

  function reparentNode(sourceId: string, targetParentId: string | null): boolean {
    if (!sourceId || sourceId === targetParentId) return false;
    const s = activeSession.value;
    const sourceFound = findNodePath(s.tree, sourceId);
    if (!sourceFound || isProtected(sourceId, true) || (targetParentId && isProtected(targetParentId))) return false;
    if (targetParentId && isDescendantNode(sourceFound.node, targetParentId)) {
      notify(settings.locale === 'en' ? 'Cannot drop into descendant' : '不能拖入自身的子节点');
      return false;
    }
    pushUndoSnapshot();
    invalidateAcceptance(sourceFound.node);
    const detached = detachNodeFromTree(s.tree, sourceId);
    if (!detached) return false;

    if (!targetParentId) {
      s.tree.push(detached);
    } else {
      const targetFound = findNodePath(s.tree, targetParentId);
      if (!targetFound) {
        s.tree.push(detached);
      } else {
        targetFound.node.children.push(detached);
        targetFound.node.expanded = true;
        invalidateAcceptance(targetFound.node);
        if (detached.checked) for (const parent of nodePath(s.tree, targetParentId)) parent.checked = true;
      }
    }
    s.treeDirty = true;
    s.updatedAt = Date.now();
    notify(settings.locale === 'en' ? 'Hierarchy updated' : '已调整节点层级');
    return true;
  }

  function setAllExpanded(expanded: boolean) {
    const walk = (nodes: FeatureNode[]) => {
      for (const n of nodes) {
        n.expanded = expanded;
        if (n.children.length > 0) walk(n.children);
      }
    };
    walk(activeSession.value.tree);
  }

  function setAllChecked(checked: boolean) {
    pushUndoSnapshot();
    for (const n of activeSession.value.tree) {
      setChecked(activeSession.value.tree, n.id, checked);
    }
    activeSession.value.treeDirty = true;
    activeSession.value.updatedAt = Date.now();
  }

  function instantAssemblePrompt() {
    const s = activeSession.value;
    if (s.tree.length === 0 && !s.treeDirty) return;
    const assembled = assemblePromptFromTree({
      rawInput: s.rawInput,
      nodes: s.tree,
      relations: s.relations,
    });
    const checkedCount = countCheckedNodes(s.tree).checked;
    const label =
      settings.locale === 'en'
        ? `V${s.versions.length + 1} · Built (${checkedCount})`
        : `V${s.versions.length + 1} · 拼装(${checkedCount}项)`;
    pushVersion(s, assembled, label, 'composed');
    s.treeDirty = false;
  }

  function addRelation(
    fromId: string,
    toId: string,
    type: RelationType,
    label?: string
  ) {
    if (!fromId || !toId || fromId === toId) return;
    const s = activeSession.value;
    pushUndoSnapshot();
    const dup = s.relations.find(
      (r) => r.fromId === fromId && r.toId === toId && r.type === type
    );
    if (dup) {
      if (label !== undefined) dup.label = label.trim() || undefined;
      s.treeDirty = true;
      notify(settings.locale === 'en' ? 'Link updated' : '关系已更新');
      return;
    }
    const rel: NodeRelation = {
      id: createNodeId('rel'),
      fromId,
      toId,
      type,
      label: label?.trim() || undefined,
    };
    s.relations.push(rel);
    const source = findNodePath(s.tree, fromId)?.node;
    if (source) invalidateAcceptance(source);
    s.treeDirty = true;
    s.updatedAt = Date.now();
    notify(settings.locale === 'en' ? 'Link created' : '已建立模块关系');
  }

  function deleteRelation(relationId: string) {
    const s = activeSession.value;
    const idx = s.relations.findIndex((r) => r.id === relationId);
    if (idx !== -1) {
      pushUndoSnapshot();
      s.relations.splice(idx, 1);
      s.treeDirty = true;
      s.updatedAt = Date.now();
    }
  }

  function exportFormattedPrompt(format: ExportFormat = 'markdown') {
    const s = activeSession.value;
    if (s.treeDirty || (!s.finalPrompt.trim() && s.tree.length > 0)) {
      instantAssemblePrompt();
    }
    if (!s.finalPrompt.trim() && format !== 'json') return;

    const out = formatExportPrompt({
      format,
      title: s.title || 'prompt',
      rawInput: s.rawInput,
      finalPrompt: resolvedFinalPrompt.value,
      tree: s.tree,
      relations: s.relations ?? [],
    });
    triggerDownload(out.filename, out.mime, out.content);
    notify(
      settings.locale === 'en' ? `Exported ${out.filename}` : `已导出 ${out.filename}`
    );
  }

  function deleteNode(nodeId: string) {
    const s = activeSession.value;
    if (isProtected(nodeId, true)) return;
    pushUndoSnapshot();
    const previous = findNodePath(s.tree, nodeId)?.node;
    if (previous) invalidateAcceptance(previous);
    if (removeNodeFromTree(s.tree, nodeId)) {
      if (selectedNodeId.value === nodeId) selectedNodeId.value = null;
      s.relations = s.relations.filter(
        (r) =>
          Boolean(findNodePath(s.tree, r.fromId)) &&
          Boolean(findNodePath(s.tree, r.toId))
      );
      s.treeDirty = true;
      s.updatedAt = Date.now();
    }
  }

  async function decomposeIdea() {
    const s = activeSession.value;
    const raw = s.rawInput.trim();
    if (!raw) {
      errorMessage.value = settings.locale === 'en' ? 'Enter a task or idea first' : '请先输入需求想法';
      return;
    }
    if (!hasValidModelConfig()) {
      errorMessage.value = missingApiMsg();
      return;
    }

    stopActiveRequest();
    if (s.tree.length > 0) pushUndoSnapshot();
    errorMessage.value = '';
    isDecomposing.value = true;
    liveThinking.value = '';
    s.title = raw.replace(/\s+/g, ' ').slice(0, 20) + (raw.length > 20 ? '…' : '');

    try {
      const messages = buildDecomposeTreeMessages({
        rawInput: raw,
        templateId: s.templateId,
        workspace: workspace.value,
        includeWorkspace: s.includeWorkspaceContext && Boolean(workspace.value),
        activeSkills: activeSkills.value,
        limits: settings.decomposeLimits,
      });

      activeAbortController = new AbortController();
      let buffer = '';
      const initial = !s.tree.length;
      let lastPartialAt = 0;
      let lastNodeTotal = 0;
      const fullText = await sharedLlmClient.stream(settings.model, messages, {
        signal: activeAbortController.signal,
        onChunk: (delta) => {
          buffer += delta;
          liveThinking.value = extractLiveThinking(buffer, TREE_JSON_DELIMITER);
          const now = Date.now();
          if (initial && now - lastPartialAt >= 180 && buffer.includes(TREE_JSON_DELIMITER)) {
            lastPartialAt = now;
            const partialNodes = parsePartialTreeNodes(buffer);
            const partialTotal = countCheckedNodes(partialNodes).total;
            if (partialTotal > lastNodeTotal) {
              lastNodeTotal = partialTotal;
              previewTree.value = partialNodes;
            }
          }
        },
      });

      if (activeSession.value !== s) return;
      const parsed = reconcileTree(initial ? [] : s.tree, s.relations, parseTreeDecomposeOutput(fullText));
      s.thinkingLog = parsed.thinking;
      if (parsed.nodes.length > 0) {
        s.tree = parsed.nodes;
        s.relations = parsed.relations;
        s.treeDirty = true;
        if (settings.autoAssembleAfterDecompose) {
          instantAssemblePrompt();
        }
      } else {
        errorMessage.value =
          settings.locale === 'en'
            ? 'Model returned no valid tree JSON. Please retry.'
            : '模型未返回有效树结构，请重试或切换模型';
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        errorMessage.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      previewTree.value = [];
      isDecomposing.value = false;
      liveThinking.value = '';
      activeAbortController = null;
    }
  }

  async function expandNodeWithAi(nodeId: string, userHint?: string) {
    const s = activeSession.value;
    const found = findNodePath(s.tree, nodeId);
    if (!found || isProtected(nodeId)) return;
    if (!hasValidModelConfig()) {
      errorMessage.value = missingApiMsg();
      return;
    }

    stopActiveRequest();
    pushUndoSnapshot();
    errorMessage.value = '';
    expandingNodeId.value = nodeId;
    liveThinking.value = '';

    try {
      const messages = buildExpandNodeMessages({
        rawInput: s.rawInput,
        fullTree: s.tree,
        targetPath: found.path,
        existingChildren: found.node.children,
        userHint,
        workspace: workspace.value,
        includeWorkspace: s.includeWorkspaceContext && Boolean(workspace.value),
        activeSkills: activeSkills.value,
        limits: settings.decomposeLimits,
      });

      activeAbortController = new AbortController();
      let buffer = '';
      const fullText = await sharedLlmClient.stream(settings.model, messages, {
        signal: activeAbortController.signal,
        onChunk: (delta) => {
          buffer += delta;
          liveThinking.value = extractLiveThinking(buffer, CHILDREN_JSON_DELIMITER);
        },
      });

      const parsed = parseNodeExpandOutput(fullText);
      s.thinkingLog = parsed.thinking;
      if (parsed.children.length > 0) {
        if (s !== activeSession.value || isProtected(nodeId)) return;
        const names = new Set(allNodes(s.tree).filter(n => n.decision && n.decision !== 'auto').map(n => n.label.trim().toLowerCase()));
        const fresh = parsed.children.filter(child => !allNodes([child]).some(n => names.has(n.label.trim().toLowerCase())));
        for (const n of allNodes(fresh)) n.id = createNodeId();
        if (!fresh.length) return;
        invalidateAcceptance(found.node);
        found.node.children.push(...fresh);
        for (const parent of nodePath(s.tree, nodeId)) parent.checked = true;
        found.node.expanded = true;
        found.node.checked = true;
        s.treeDirty = true;
        notify(
          settings.locale === 'en'
            ? `Expanded "${found.node.label}"`
            : `已拆解「${found.node.label}」`
        );
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        errorMessage.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      expandingNodeId.value = null;
      liveThinking.value = '';
      activeAbortController = null;
    }
  }

  async function refineTreeWithAi(instruction: string) {
    const s = activeSession.value;
    const text = instruction.trim();
    if (!text) return;

    if (s.tree.length === 0) {
      s.rawInput = s.rawInput ? `${s.rawInput}\n${text}` : text;
      await decomposeIdea();
      return;
    }

    if (!hasValidModelConfig()) {
      errorMessage.value = missingApiMsg();
      return;
    }

    stopActiveRequest();
    if (s.tree.length > 0) pushUndoSnapshot();
    errorMessage.value = '';
    isDecomposing.value = true;
    liveThinking.value = '';

    try {
      const messages = buildRefineTreeMessages({
        rawInput: s.rawInput,
        fullTree: s.tree,
        instruction: text,
        workspace: workspace.value,
        includeWorkspace: s.includeWorkspaceContext && Boolean(workspace.value),
        activeSkills: activeSkills.value,
        limits: settings.decomposeLimits,
      });

      activeAbortController = new AbortController();
      let buffer = '';
      const fullText = await sharedLlmClient.stream(settings.model, messages, {
        signal: activeAbortController.signal,
        onChunk: (delta) => {
          buffer += delta;
          liveThinking.value = extractLiveThinking(buffer, TREE_JSON_DELIMITER);
        },
      });
      if (activeSession.value !== s) return;
      const parsed = reconcileTree(s.tree, s.relations, parseTreeDecomposeOutput(fullText));
      s.thinkingLog = parsed.thinking;
      if (parsed.nodes.length > 0) {
        s.tree = parsed.nodes;
        s.relations = parsed.relations;
        s.treeDirty = true;
        notify(settings.locale === 'en' ? 'Tree updated' : '已按要求更新需求树');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        errorMessage.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      previewTree.value = [];
      isDecomposing.value = false;
      liveThinking.value = '';
      activeAbortController = null;
    }
  }

  async function composePrompt(extraInstruction?: string) {
    const s = activeSession.value;
    if (!s.rawInput.trim() && s.tree.length === 0) return;

    if (!hasValidModelConfig()) {
      errorMessage.value = missingApiMsg();
      return;
    }

    stopActiveRequest();
    errorMessage.value = '';
    isComposing.value = true;

    try {
      const messages = buildComposePromptMessages({
        rawInput: s.rawInput,
        templateId: s.templateId,
        tree: s.tree,
        relations: s.relations,
        workspace: workspace.value,
        includeWorkspace: s.includeWorkspaceContext && Boolean(workspace.value),
        extraInstruction,
        activeSkills: activeSkills.value,
        limits: settings.decomposeLimits,
      });
      const snapshot = JSON.stringify([s.tree, s.relations, s.rawInput]);
      activeAbortController = new AbortController();
      const polished = await sharedLlmClient.stream(settings.model, messages, {
        signal: activeAbortController.signal, onChunk: () => {},
      });
      if (!polished.trim() || s !== activeSession.value || snapshot !== JSON.stringify([s.tree, s.relations, s.rawInput])) {
        notify(settings.locale === 'en' ? 'No changes applied. Check the tree and retry.' : '未应用本次结果，请检查最新需求后重试');
        return;
      }
      s.finalPrompt = polished.trim() + decisionConstraints(s.tree, s.relations);
      s.treeDirty = false;
      const checkedCount = countCheckedNodes(s.tree).checked;
      const label =
        settings.locale === 'en'
          ? `V${s.versions.length + 1} · Polished (${checkedCount})`
          : `V${s.versions.length + 1} · AI润色(${checkedCount}项)`;
      pushVersion(s, s.finalPrompt.trim(), label, 'composed');
      notify(settings.locale === 'en' ? 'Prompt polished' : 'Prompt 已同步更新');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        errorMessage.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      isComposing.value = false;
      activeAbortController = null;
    }
  }

  async function copyFinalPrompt(includeProjectHint = false) {
    const payloadRaw = resolvedFinalPrompt.value.trim();
    if (!payloadRaw) return;
    let payload = payloadRaw;
    if (includeProjectHint && workspace.value) {
      payload = `<!-- Workspace: ${workspace.value.rootPath} -->\n\n${payload}`;
    }
    try {
      if (window.promptree?.copyText) {
        await window.promptree.copyText(payload);
      } else {
        await navigator.clipboard.writeText(payload);
      }
      notify(settings.locale === 'en' ? 'Copied' : '已复制');
    } catch {
      notify(settings.locale === 'en' ? 'Copy failed' : '复制失败');
    }
  }

  return {
    sessions,
    savedTemplates,
    activeSession,
    activeSessionId,
    selectedNodeId,
    selectedNodeInfo,
    variableValues,
    currentPrompt,
    detectedVariables,
    resolvedFinalPrompt,
    treeCounts,
    isDecomposing,
    previewTree,
    expandingNodeId,
    enrichingNodeId,
    isComposing,
    canUndo,
    canRedo,
    liveThinking,
    errorMessage,
    statusToast,
    finalPromptTokens,
    createSession,
    importProjectTree,
    invalidateGraphHistory() {
      delete undoMap.value[activeSession.value.id];
      delete redoMap.value[activeSession.value.id];
    },
    updateTask,
    selectSession,
    deleteSession,
    clearAllSessions,
    saveCurrentAsTemplate,
    applyTemplate,
    deleteTemplate,
    exportSessionsBackup,
    importSessionsBackup,
    switchVersion,
    stopActiveRequest,
    undo,
    redo,
    selectNode,
    toggleNodeCheck,
    toggleNodeExpand,
    setAllExpanded,
    setAllChecked,
    updateNodeLabel,
    updateNodePrompt,
    addNode,
    reparentNode,
    deleteNode,
    addRelation,
    deleteRelation,
    decomposeIdea,
    expandNodeWithAi,
    enrichNodePromptWithAi,
    copyNodePrompt,
    refineTreeWithAi,
    instantAssemblePrompt,
    composePrompt,
    exportFormattedPrompt,
    copyFinalPrompt,
    notify,
  };
}
