import type { FeatureNode, NodeRelation, TreeDecomposeResult } from './types.js';

export function allNodes(tree: FeatureNode[]): FeatureNode[] {
  return tree.flatMap(n => [n, ...allNodes(n.children)]);
}

export function nodePath(tree: FeatureNode[], id: string): FeatureNode[] {
  for (const n of tree) {
    if (n.id === id) return [n];
    const path = nodePath(n.children, id);
    if (path.length) return [n, ...path];
  }
  return [];
}

export function protectedPath(tree: FeatureNode[], id: string): boolean {
  return nodePath(tree, id).some(n => (n.decision ?? 'auto') !== 'auto');
}

export function recordEvent(node: FeatureNode, actor: string, message: string) {
  node.history = [...(node.history ?? []).slice(-49), {
    at: Date.now(), actor, message, status: node.status ?? 'todo', files: node.files?.slice(),
  }];
}

/** A protected branch is never implicitly changed by bulk selection. */
export function setChecked(tree: FeatureNode[], id: string, checked: boolean): boolean {
  const path = nodePath(tree, id);
  if (!path.length || protectedPath(tree, id)) return false;
  function setBranch(n: FeatureNode) {
    if (n.decision && n.decision !== 'auto') return;
    n.children.forEach(setBranch);
    n.checked = checked || n.children.some(c => c.checked);
  }
  const target = path.pop()!;
  setBranch(target);
  for (const parent of path.reverse()) parent.checked = parent.children.some(c => c.checked);
  return target.checked === checked;
}

export interface TreeIssue {
  type: 'depends' | 'conflict' | 'cycle';
  from: FeatureNode;
  to: FeatureNode;
  relation: NodeRelation;
}

// A node cannot be accepted before its selected children or prerequisites.
function prerequisites(tree: FeatureNode[], relations: NodeRelation[]) {
  const edges = new Map(allNodes(tree).map(n => [n.id, n.children.filter(c => c.checked).map(c => c.id)]));
  for (const r of relations) if (r.type === 'depends') edges.get(r.fromId)?.push(r.toId);
  return edges;
}

export function validateTree(tree: FeatureNode[], relations: NodeRelation[]): TreeIssue[] {
  const nodes = new Map(allNodes(tree).map(n => [n.id, n]));
  const edges = prerequisites(tree, relations);
  const issues: TreeIssue[] = [];
  for (const relation of relations) {
    const from = nodes.get(relation.fromId), to = nodes.get(relation.toId);
    if (!from?.checked || !to) continue;
    const seen = new Set<string>();
    function reaches(id: string): boolean {
      if (id === relation.fromId) return true;
      if (seen.has(id) || !nodes.get(id)?.checked) return false;
      seen.add(id);
      return edges.get(id)?.some(reaches) ?? false;
    }
    if (relation.type === 'conflict' && to.checked) issues.push({type:'conflict', from, to, relation});
    if (relation.type === 'depends') {
      if (!to.checked) issues.push({type:'depends', from, to, relation});
      else if (reaches(to.id)) issues.push({type:'cycle', from, to, relation});
    }
  }
  return issues;
}

/** Travel downstream through consumers, reverse dependencies and parent summaries. */
export function impactOf(tree: FeatureNode[], relations: NodeRelation[], id: string): FeatureNode[] {
  const nodes = allNodes(tree);
  const next = new Map(nodes.map(n => [n.id, new Set<string>()]));
  for (const n of nodes) for (const c of n.children) next.get(c.id)?.add(n.id);
  for (const r of relations) {
    if (r.type !== 'depends') next.get(r.fromId)?.add(r.toId);
    if (r.type !== 'dataflow') next.get(r.toId)?.add(r.fromId);
  }
  const affected = new Set([id]);
  for (const current of affected) for (const other of next.get(current) ?? []) affected.add(other);
  return nodes.filter(n => n.id !== id && affected.has(n.id));
}

export function readyTasks(tree: FeatureNode[], relations: NodeRelation[]): FeatureNode[] {
  const nodes = allNodes(tree);
  const index = new Map(nodes.map(n => [n.id, n]));
  const invalid = new Set<string>();
  for (const issue of validateTree(tree, relations)) {
    invalid.add(issue.from.id);
    if (issue.type === 'conflict') invalid.add(issue.to.id);
  }
  const edges = prerequisites(tree, relations);
  // A stale accepted flag on an intermediate dependency must not unblock consumers.
  const verified = new Set<string>();
  function complete(id: string, ancestors = new Set<string>()): boolean {
    if (verified.has(id)) return true;
    const n = index.get(id);
    if (!n?.checked || n.status !== 'accepted' || invalid.has(id) || ancestors.has(id)) return false;
    ancestors.add(id);
    const result = edges.get(id)?.every(next => complete(next, ancestors)) ?? true;
    if (result) verified.add(id);
    ancestors.delete(id);
    return result;
  }
  const busyFiles = new Set(nodes.filter(n => n.status === 'running').flatMap(n => n.files ?? []));
  function eligible(n: FeatureNode): boolean {
    if (!n.checked || invalid.has(n.id) || ['excluded','undecided'].includes(n.decision ?? '')) return false;
    for (const r of relations) {
      if (r.type === 'depends' && r.fromId === n.id && !complete(r.toId)) return false;
    }
    return true;
  }
  return nodes.filter(n => (n.status ?? 'todo') === 'todo' &&
    !n.files?.some(f => busyFiles.has(f)) && nodePath(tree, n.id).every(eligible) &&
    edges.get(n.id)?.every(id => complete(id)));
}

/** Reconcile a complete model response without trusting the model to echo decisions or progress. */
export function reconcileTree(tree: FeatureNode[], relations: NodeRelation[], result: TreeDecomposeResult): TreeDecomposeResult {
  const old = allNodes(tree);
  const reserved = new Set<string>();
  const guarded = (n: FeatureNode) => (n.decision ?? 'auto') !== 'auto' || ['running','blocked','review'].includes(n.status ?? '');
  for (const n of old.filter(guarded)) for (const c of allNodes([n])) reserved.add(c.id);
  const key = (s: string) => s.trim().toLowerCase();
  const protectedNames = new Set(old.filter(n => reserved.has(n.id)).map(n => key(n.label)));
  const remap = new Map<string,string>();
  const used = new Set<string>();
  function merge(before: FeatureNode[], incoming: FeatureNode[]): FeatureNode[] {
    const out: FeatureNode[] = [];
    for (const n of incoming) {
      const prev = before.find(p => p.id === n.id) ?? before.find(p => key(p.label) === key(n.label));
      const id = prev?.id ?? n.id;
      if (used.has(id)) continue;
      if (prev && reserved.has(prev.id) && !guarded(prev)) continue;
      if (!prev && (protectedNames.has(key(n.label)) || old.some(p => p.id === id))) continue;
      remap.set(n.id,id);
      if (prev && guarded(prev)) {
        out.push(prev);
        used.add(id);
        continue;
      }
      if (protectedNames.has(key(n.label)) && prev && key(prev.label) !== key(n.label)) continue;
      used.add(id);
      const children = merge(prev?.children ?? [], n.children);
      const node: FeatureNode = {...prev, ...n, id, children, criteria: prev?.criteria ?? n.criteria,
        checked: n.checked || children.some(c => c.checked)};
      if (prev && (prev.prompt !== n.prompt || prev.label !== n.label)) {
        node.originalPrompt ??= prev.prompt;
        if (node.status === 'accepted') node.status = 'todo';
        recordEvent(node, 'AI', prev.prompt + ' → ' + n.prompt);
      }
      out.push(node);
    }
    for (const n of before) {
      if (!used.has(n.id) && allNodes([n]).some(c => reserved.has(c.id))) {
        out.push(n);
        for (const c of allNodes([n])) used.add(c.id);
      }
    }
    return out;
  }
  if (!result.nodes.length) return result;
  const nodes = merge(tree, result.nodes);
  const ids = new Set(allNodes(nodes).map(n => n.id));
  const links = new Map<string,NodeRelation>();
  const add = (r: NodeRelation) => {
    if (r.fromId !== r.toId && ids.has(r.fromId) && ids.has(r.toId)) links.set([r.fromId,r.toId,r.type].join('/'), r);
  };
  for (const r of result.relations) {
    const fromId = remap.get(r.fromId) ?? r.fromId, toId = remap.get(r.toId) ?? r.toId;
    if (!reserved.has(fromId) && !reserved.has(toId)) add({...r,fromId,toId});
  }
  for (const r of relations) if (reserved.has(r.fromId) || reserved.has(r.toId)) add(r);
  return { nodes, relations: [...links.values()], thinking: result.thinking };
}
