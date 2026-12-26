import { allNodes, relationKey, validateTree } from './graph.js';
import type { SessionRecord } from './types.js';
import type {
  FeatureNode,
  NodeExpandResult,
  NodeRelation,
  RelationType,
  TreeDecomposeResult,
} from './types.js';

export function readClarification(value: unknown): FeatureNode['clarification'] {
  if (!value || typeof value !== 'object') return;
  const data = value as Record<string, unknown>;
  if (typeof data.question !== 'string' || !data.question.trim()) return;
  const options = Array.isArray(data.options) ? data.options.filter((v): v is string =>
    typeof v === 'string' && !!v.trim()).map(v => v.trim().slice(0, 80)) : [];
  return { question: data.question.trim().slice(0, 240), options: [...new Set(options)].slice(0, 6),
    multiple: data.multiple === true, status: 'pending' };
}

export const THINKING_DELIMITER = '<<<THINKING>>>';
export const TREE_JSON_DELIMITER = '<<<TREE_JSON>>>';
export const CHILDREN_JSON_DELIMITER = '<<<CHILDREN_JSON>>>';

let nodeSeq = 1;
export function createNodeId(prefix = 'n'): string {
  return `${prefix}_${Date.now().toString(36)}_${(nodeSeq++).toString(36)}`;
}

/**
 * Extracts a JSON object reliably even when cheap/weak models include
 * <think> tags, markdown code fences, or trailing commas.
 */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // continue
  }

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = cleaned.slice(firstBrace, lastBrace + 1);
    try {
      const parsed = JSON.parse(slice);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      const noTrailing = slice.replace(/,\s*([}\]])/g, '$1');
      try {
        const parsed = JSON.parse(noTrailing);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

export function normalizeFeatureNodes(rawList: unknown[], depth = 0): FeatureNode[] {
  if (!Array.isArray(rawList) || depth > 8) return [];

  return rawList
    .slice(0, 30)
    .map((item) => {
      if (typeof item === 'string') {
        return {
          id: createNodeId(),
          label: item.trim(),
          prompt: item.trim(),
          checked: true,
          expanded: depth < 2,
          children: [],
        };
      }
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const label =
        typeof o.label === 'string' && o.label.trim()
          ? o.label.trim()
          : typeof o.name === 'string' && o.name.trim()
            ? o.name.trim()
            : '';
      const note =
        typeof o.note === 'string' && o.note.trim() ? o.note.trim() : undefined;
      const prompt =
        typeof o.prompt === 'string' && o.prompt.trim()
          ? o.prompt.trim()
          : note ?? label;
      const children = normalizeFeatureNodes(
        Array.isArray(o.children) ? o.children : [],
        depth + 1
      );
      const checked =
        typeof o.checked === 'boolean' ? o.checked : true;

      return {
        id: typeof o.id === 'string' && o.id ? o.id : createNodeId(),
        label,
        note,
        prompt,
        checked: checked || children.some(c => c.checked),
        clarification: readClarification(o.clarification),
        criteria: Array.isArray(o.criteria) ? o.criteria.filter((v): v is string => typeof v === 'string' && !!v.trim()).slice(0, 20) : undefined,
        expanded: depth < 2,
        children,
      };
    })
    .filter((n) => Boolean(n.label));
}

export const RELATION_LABELS: Record<string, string> = {
  depends: '依赖',
  dataflow: '数据流',
  conflict: '互斥',
  sync: '联动',
};

export function getRelationLabel(type: RelationType): string {
  return RELATION_LABELS[type] ?? String(type || '关联');
}

function flattenNodeLookup(nodes: FeatureNode[]): {
  byId: Map<string, FeatureNode>;
  byLabel: Map<string, FeatureNode>;
} {
  const byId = new Map<string, FeatureNode>();
  const byLabel = new Map<string, FeatureNode>();
  const ambiguous = new Set<string>();
  const walk = (list: FeatureNode[]) => {
    for (const n of list) {
      byId.set(n.id, n);
      const label = n.label.trim().toLowerCase();
      if (byLabel.has(label)) ambiguous.add(label);
      else byLabel.set(label, n);
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  for (const label of ambiguous) byLabel.delete(label);
  return { byId, byLabel };
}

function normalizeRelationType(raw: unknown): RelationType {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return 'depends';
  if (s.includes('data') || s.includes('flow') || s.includes('数据') || s.includes('输出')) {
    return 'dataflow';
  }
  if (s.includes('conflict') || s.includes('mutex') || s.includes('互斥') || s.includes('二选一')) {
    return 'conflict';
  }
  if (s.includes('sync') || s.includes('collab') || s.includes('联动') || s.includes('双向')) {
    return 'sync';
  }
  if (s.includes('depend') || s.includes('依赖') || s.includes('前置')) {
    return 'depends';
  }
  // Preserve custom extensible relation type names cleanly
  return s.slice(0, 16);
}

export function normalizeRelations(
  rawList: unknown[],
  nodes: FeatureNode[]
): NodeRelation[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const { byId, byLabel } = flattenNodeLookup(nodes);
  const seen = new Set<string>();
  const results: NodeRelation[] = [];

  const resolveRef = (ref: unknown): FeatureNode | undefined => {
    if (typeof ref !== 'string' || !ref.trim()) return undefined;
    const key = ref.trim();
    return byId.get(key) ?? byLabel.get(key.toLowerCase());
  };

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const fromNode = resolveRef(o.fromId ?? o.from ?? o.source);
    const toNode = resolveRef(o.toId ?? o.to ?? o.target);
    if (!fromNode || !toNode || fromNode.id === toNode.id) continue;

    const type = normalizeRelationType(o.type ?? o.relation ?? o.kind);
    const dedupeKey = relationKey(fromNode.id, toNode.id, type);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      id: typeof o.id === 'string' && o.id ? o.id : createNodeId('rel'),
      fromId: fromNode.id,
      toId: toNode.id,
      type,
      label: typeof o.label === 'string' && o.label.trim() ? o.label.trim().slice(0, 18) : undefined,
    });
  }

  return results;
}

export function serializeRelationsToText(
  relations: NodeRelation[],
  nodes: FeatureNode[],
  options: { onlyChecked?: boolean } = {}
): string {
  if (!relations.length) return '';
  const { byId } = flattenNodeLookup(nodes);
  const lines: string[] = [];

  for (const rel of relations) {
    const from = byId.get(rel.fromId);
    const to = byId.get(rel.toId);
    if (!from || !to) continue;
    if (options.onlyChecked && (!from.checked || !to.checked)) continue;

    const typeName = getRelationLabel(rel.type);
    const arrow = rel.type === 'conflict' || rel.type === 'sync' ? '⇄' : '→';
    const detail = rel.label ? `（${rel.label}）` : '';
    lines.push(`- **${from.label}** ${arrow}【${typeName}】${arrow} **${to.label}**${detail}`);
  }

  return lines.join('\n');
}

export function parseTreeDecomposeOutput(fullText: string): TreeDecomposeResult {
  // Capture optional <think> content as part of thinking if model uses reasoning tags
  const thinkMatches = Array.from(fullText.matchAll(/<think>([\s\S]*?)<\/think>/gi))
    .map((m) => m[1].trim())
    .filter(Boolean);
  const withoutThink = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  const jsonIdx = withoutThink.indexOf(TREE_JSON_DELIMITER);
  let thinking = '';
  let jsonPart = withoutThink;

  if (jsonIdx !== -1) {
    thinking = withoutThink
      .slice(0, jsonIdx)
      .replace(THINKING_DELIMITER, '')
      .trim();
    jsonPart = withoutThink.slice(jsonIdx + TREE_JSON_DELIMITER.length).trim();
  } else if (thinkMatches.length > 0) {
    thinking = thinkMatches.join('\n');
  }

  const obj = extractJsonObject(jsonPart);
  const rawNodes =
    (obj && Array.isArray(obj.nodes) && obj.nodes) ||
    (obj && Array.isArray(obj.tree) && obj.tree) ||
    [];
  const nodes = normalizeFeatureNodes(rawNodes);
  let questions = 0;
  for (const n of allNodes(nodes)) if (n.clarification && ++questions > 3) delete n.clarification;
  const rawRelations =
    (obj && Array.isArray(obj.relations) && obj.relations) ||
    (obj && Array.isArray(obj.edges) && obj.edges) ||
    [];
  const flat = allNodes(nodes);
  const seen = new Set<string>(), ambiguous = new Set(['__root__']);
  for (const n of flat) {
    if (seen.has(n.id)) ambiguous.add(n.id);
    seen.add(n.id);
  }
  for (const n of flat) if (ambiguous.has(n.id)) n.id = createNodeId();
  const relations = normalizeRelations(rawRelations, nodes);

  if (!thinking && obj && typeof obj.thinking === 'string') {
    thinking = obj.thinking.trim();
  }

  return {
    thinking: thinking || '已从核心模块、交互体验与工程边界完成初步拆解。',
    nodes,
    relations,
  };
}

export function parseNodeExpandOutput(fullText: string): NodeExpandResult {
  const withoutThink = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const markerIdx =
    withoutThink.indexOf(CHILDREN_JSON_DELIMITER) !== -1
      ? withoutThink.indexOf(CHILDREN_JSON_DELIMITER)
      : withoutThink.indexOf(TREE_JSON_DELIMITER);
  const markerLen =
    withoutThink.indexOf(CHILDREN_JSON_DELIMITER) !== -1
      ? CHILDREN_JSON_DELIMITER.length
      : TREE_JSON_DELIMITER.length;

  let thinking = '';
  let jsonPart = withoutThink;

  if (markerIdx !== -1) {
    thinking = withoutThink
      .slice(0, markerIdx)
      .replace(THINKING_DELIMITER, '')
      .trim();
    jsonPart = withoutThink.slice(markerIdx + markerLen).trim();
  }

  const obj = extractJsonObject(jsonPart);
  const rawChildren =
    (obj && Array.isArray(obj.children) && obj.children) ||
    (obj && Array.isArray(obj.nodes) && obj.nodes) ||
    [];

  return {
    thinking: thinking || '已围绕该节点拆出更细粒度的可组合子项。',
    children: normalizeFeatureNodes(rawChildren, 1),
  };
}

/**
 * Formats the tree (either checked-only or full) as a clean indented Markdown list.
 */
export function serializeTreeToOutline(
  nodes: FeatureNode[],
  options: { onlyChecked?: boolean } = {},
  depth = 0
): string {
  const lines: string[] = [];
  const indent = '  '.repeat(depth);

  for (const node of nodes) {
    if (options.onlyChecked && (node.decision === 'excluded' || node.decision === 'undecided')) continue;
    const childText = serializeTreeToOutline(node.children, options, depth + 1);
    const hasIncludedChild = Boolean(childText);

    if (options.onlyChecked && !node.checked && !hasIncludedChild) {
      continue;
    }

    const mark = options.onlyChecked ? '-' : node.checked ? '- [x]' : '- [ ]';
    const detailText = node.prompt?.trim()
      ? `\n${indent}  > ${node.prompt.trim().replace(/\n/g, `\n${indent}  > `)}`
      : node.note
        ? `（${node.note}）`
        : '';
    lines.push(`${indent}${mark} **${node.label}**${detailText}`);
    if (!options.onlyChecked) lines.push(indent + '  ID=' + node.id + ' · ' + (node.decision ?? 'auto'));
    for (const item of node.criteria ?? []) lines.push(indent + '  - 验收：' + item);
    if (node.files?.length) lines.push(indent + '  - 相关文件：' + node.files.join(', '));
    if (childText) {
      lines.push(childText);
    }
  }

  return lines.join('\n');
}

/**
 * Best-effort incremental parser for partially streamed `<<<TREE_JSON>>>` buffers.
 * Closes unclosed strings/brackets/braces so completed top-level & child nodes can
 * bloom onto the visual tree canvas in real time while the LLM is still streaming!
 */
export function parsePartialTreeNodes(rawBuffer: string): FeatureNode[] {
  const withoutThink = rawBuffer.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const idx = withoutThink.indexOf(TREE_JSON_DELIMITER);
  if (idx === -1) return [];

  let slice = withoutThink.slice(idx + TREE_JSON_DELIMITER.length).trim();
  slice = slice.replace(/^```(?:json)?\s*/i, '');
  const firstBrace = slice.indexOf('{');
  if (firstBrace === -1) return [];
  slice = slice.slice(firstBrace);

  // Repair truncated JSON by tracking string state and open delimiters
  let inString = false;
  let escaped = false;
  const stack: string[] = [];
  let lastValidCut = slice.length;

  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if ((ch === '}' || ch === ']') && stack.length > 0) {
      stack.pop();
      if (stack.length <= 2) {
        lastValidCut = i + 1;
      }
    }
  }

  // Try closing from current end (trimming incomplete trailing key/value)
  const candidates: string[] = [];
  const baseTrimmed = slice
    .slice(0, lastValidCut)
    .replace(/,\s*$/, '');
  if (baseTrimmed) {
    // Recount stack on baseTrimmed
    const st: string[] = [];
    let str = false;
    let esc = false;
    for (let i = 0; i < baseTrimmed.length; i++) {
      const c = baseTrimmed[i];
      if (esc) { esc = false; continue; }
      if (c === '\\' && str) { esc = true; continue; }
      if (c === '"') { str = !str; continue; }
      if (str) continue;
      if (c === '{') st.push('}');
      else if (c === '[') st.push(']');
      else if ((c === '}' || c === ']') && st.length > 0) st.pop();
    }
    candidates.push(baseTrimmed + st.reverse().join(''));
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand.replace(/,\s*([}\]])/g, '$1')) as Record<string, unknown>;
      const rawNodes =
        (Array.isArray(parsed.nodes) && parsed.nodes) ||
        (Array.isArray(parsed.tree) && parsed.tree) ||
        [];
      if (rawNodes.length > 0) {
        return normalizeFeatureNodes(rawNodes);
      }
    } catch {
      // keep waiting for more chunks
    }
  }
  return [];
}

/**
 * Deterministic 0ms instant prompt assembler from the user's checked tree & per-node prompts.
 * Guarantees zero detail loss and immediate usability before optional AI deep polishing.
 */
export function assemblePromptFromTree(params: {
  rawInput: string;
  nodes: FeatureNode[];
  relations?: NodeRelation[];
}): string {
  const checkedOutline = serializeTreeToOutline(params.nodes, { onlyChecked: true });
  const relationsText = serializeRelationsToText(
    params.relations ?? [],
    params.nodes,
    { onlyChecked: true }
  );
  if (!params.nodes.length) return params.rawInput.trim();
  const constraints = decisionConstraints(params.nodes, params.relations ?? []);
  if (!checkedOutline.trim()) return '未选择任何模块，请勿执行。' + constraints;
  const relBlock = relationsText
    ? `\n\n# 模块间关系与协作约束\n${relationsText}`
    : '';
  return `# 任务目标\n${params.rawInput.trim()}\n\n# 已选模块与具体要求\n${checkedOutline}${relBlock}${constraints}\n\n# 执行要求\n- 严格落实以上已勾选模块与各自要求，并遵守上述模块间依赖、数据流、互斥与联动关系。\n- 未列出的无关改动不要擅自添加，完成后逐项核对再交付。`;
}

export function countCheckedNodes(nodes: FeatureNode[]): { checked: number; total: number } {
  let checked = 0;
  let total = 0;
  for (const n of nodes) {
    total++;
    if (n.checked) checked++;
    if (n.children.length > 0) {
      const sub = countCheckedNodes(n.children);
      checked += sub.checked;
      total += sub.total;
    }
  }
  return { checked, total };
}

export function findNodePath(
  nodes: FeatureNode[],
  targetId: string,
  trail: string[] = []
): { node: FeatureNode; path: string[] } | null {
  for (const n of nodes) {
    const nextTrail = [...trail, n.label];
    if (n.id === targetId) return { node: n, path: nextTrail };
    if (n.children.length > 0) {
      const found = findNodePath(n.children, targetId, nextTrail);
      if (found) return found;
    }
  }
  return null;
}

export function decisionConstraints(tree: FeatureNode[], relations: NodeRelation[]) {
  const lines: string[] = [];
  for (const node of allNodes(tree)) {
    if (node.checked && node.clarification?.status === 'answered' && node.clarification.answer) {
      lines.push('- 已确认 ' + node.clarification.question + ' ' + node.clarification.answer);
    }
    if (node.decision === 'excluded') lines.push('- 明确排除，不得实现：' + node.label);
    if (node.decision === 'undecided') lines.push('- 尚待用户确认，暂不执行：' + node.label);
    if (node.decision === 'locked') lines.push('- 已锁定，严格保留：' + node.label + ' — ' + node.prompt);
  }
  const names = { depends: '缺少依赖', conflict: '互斥', cycle: '循环依赖' };
  for (const issue of validateTree(tree, relations)) {
    lines.push('- 请暂停相关模块并确认' + names[issue.type] + '：' + issue.from.label + ' → ' + issue.to.label);
  }
  return lines.length ? '\n\n# 用户决策与待解决问题（优先于原始目标）\n' + lines.join('\n') : '';
}

// A semantic split must not silently paraphrase or duplicate the original.
export function preservesSections(raw: string, nodes: FeatureNode[]): boolean {
  let remaining = raw.trim();
  for (const node of allNodes(nodes)) {
    const part = node.prompt.trim();
    if (!node.checked || !part || !remaining.startsWith(part)) return false;
    remaining = remaining.slice(part.length).trimStart();
  }
  return !remaining;
}

export function splitSections(raw: string): FeatureNode[] {
  return raw.split(/\n\s*\n|\n(?=#{1,5} )/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(prompt => ({
      id: createNodeId(), label: prompt.slice(0, 28), prompt, checked: true, expanded: true, children: [],
    }));
}

export function previewPrompt(session: SessionRecord): string {
  const en = session.language === 'en';
  if (!session.tree.length) return session.rawInput.trim();
  if (!allNodes(session.tree).some(n => n.checked)) return '';
  if (session.scenario === 'rewrite' || session.scenario === 'project') {
    const parts: string[] = [];
    function visit(nodes: FeatureNode[]) {
      for (const n of nodes) {
        if (!n.checked || n.decision === 'excluded' || n.decision === 'undecided') continue;
        if (session.scenario === 'rewrite' || n.prompt !== n.sourceDescription) {
          const text = n.prompt.trim();
          if (text) parts.push(text);
        }
        visit(n.children);
      }
    }
    visit(session.tree);
    return parts.join('\n\n');
  }
  if (en) return ['# Goal',session.rawInput,'## Requirements',serializeTreeToOutline(session.tree,{onlyChecked:true}),serializeRelationsToText(session.relations,session.tree,{onlyChecked:true}),decisionConstraints(session.tree,session.relations)].filter(Boolean).join('\n\n');
  return assemblePromptFromTree({rawInput:session.rawInput,nodes:session.tree,relations:session.relations});
}

export function effectivePrompt(session: SessionRecord): string {
  return !session.treeDirty && session.finalPrompt?.trim() ? session.finalPrompt : previewPrompt(session);
}
