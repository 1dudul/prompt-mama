import type { FeatureNode, NodeRelation, RelationType } from '@promptree/core';

export interface PositionedRelationEdge {
  id: string;
  fromId: string;
  toId: string;
  type: RelationType;
  label?: string;
  path: string;
  labelX: number;
  labelY: number;
  active: boolean;
}

export interface PositionedNode {
  id: string;
  isRoot: boolean;
  left?: boolean;
  depth: number;
  branchIndex: number;
  label: string;
  note?: string;
  prompt: string;
  checked: boolean;
  expanded: boolean;
  hasChildren: boolean;
  childCount: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TreeEdge {
  id: string;
  fromId: string;
  toId: string;
  path: string;
  active: boolean;
  branchIndex: number;
}

export interface TreeLayoutResult {
  nodes: PositionedNode[];
  edges: TreeEdge[];
  width: number;
  height: number;
}

const ROOT_WIDTH = 160;
const ROOT_HEIGHT = 48;
const MODULE_WIDTH = 192;
const MODULE_HEIGHT = 58;
const LEAF_WIDTH = 216;
const LEAF_HEIGHT = 58;
const LEAF_COMPACT_HEIGHT = 54;

const H_GAP = 68;
const V_GAP = 14;
const GROUP_GAP = 24;
const PADDING_X = 64;
const PADDING_Y = 56;

function getNodeSize(depth: number, hasPrompt: boolean): { width: number; height: number } {
  if (depth === 0) return { width: ROOT_WIDTH, height: ROOT_HEIGHT };
  if (depth === 1) return { width: MODULE_WIDTH, height: MODULE_HEIGHT };
  return {
    width: LEAF_WIDTH,
    height: hasPrompt ? LEAF_HEIGHT : LEAF_COMPACT_HEIGHT,
  };
}

interface MeasureNode {
  id: string;
  isRoot: boolean;
  left?: boolean;
  depth: number;
  branchIndex: number;
  label: string;
  note?: string;
  prompt: string;
  checked: boolean;
  expanded: boolean;
  hasChildren: boolean;
  childCount: number;
  width: number;
  height: number;
  subtreeHeight: number;
  children: MeasureNode[];
}

function buildMeasureTree(
  node: FeatureNode,
  depth: number,
  branchIndex: number
): MeasureNode {
  const { width, height } = getNodeSize(depth, Boolean(node.prompt || node.note));
  const visibleChildren =
    node.expanded && node.children.length > 0
      ? node.children.map((c) => buildMeasureTree(c, depth + 1, branchIndex))
      : [];

  let subtreeHeight = height;
  if (visibleChildren.length > 0) {
    const childrenSum = visibleChildren.reduce((acc, c) => acc + c.subtreeHeight, 0);
    const gaps = (visibleChildren.length - 1) * V_GAP;
    subtreeHeight = Math.max(height, childrenSum + gaps);
  }

  return {
    id: node.id,
    isRoot: false,
    depth,
    branchIndex,
    label: node.label,
    note: node.note,
    prompt: node.prompt ?? '',
    checked: node.checked,
    expanded: node.expanded,
    hasChildren: node.children.length > 0,
    childCount: node.children.length,
    width,
    height,
    subtreeHeight,
    children: visibleChildren,
  };
}

export function computeHorizontalTreeLayout(
  rootLabel: string,
  topBranches: FeatureNode[]
): TreeLayoutResult {
  if (topBranches.length === 0) {
    return { nodes: [], edges: [], width: 0, height: 0 };
  }

  const measuredBranches = topBranches.map((b, idx) => buildMeasureTree(b, 1, idx));
  const totalBranchHeight =
    measuredBranches.reduce((acc, b) => acc + b.subtreeHeight, 0) +
    Math.max(0, measuredBranches.length - 1) * GROUP_GAP;

  const rootMeasure: MeasureNode = {
    id: '__root__',
    isRoot: true,
    depth: 0,
    branchIndex: -1,
    label: rootLabel.trim() || '我的想法',
    prompt: '',
    checked: true,
    expanded: true,
    hasChildren: true,
    childCount: topBranches.length,
    width: ROOT_WIDTH,
    height: ROOT_HEIGHT,
    subtreeHeight: Math.max(ROOT_HEIGHT, totalBranchHeight),
    children: measuredBranches,
  };

  const nodes: PositionedNode[] = [];
  const edges: TreeEdge[] = [];
  let maxRight = 0;
  let maxBottom = 0;

  function place(m: MeasureNode, x: number, topY: number) {
    const y = topY + (m.subtreeHeight - m.height) / 2;
    const pos: PositionedNode = {
      id: m.id,
      isRoot: m.isRoot,
      depth: m.depth,
      branchIndex: m.branchIndex,
      label: m.label,
      note: m.note,
      prompt: m.prompt,
      checked: m.checked,
      expanded: m.expanded,
      hasChildren: m.hasChildren,
      childCount: m.childCount,
      x,
      y,
      width: m.width,
      height: m.height,
    };
    nodes.push(pos);

    maxRight = Math.max(maxRight, x + m.width);
    maxBottom = Math.max(maxBottom, y + m.height);

    if (m.children.length > 0) {
      const gap = m.isRoot ? GROUP_GAP : V_GAP;
      const childrenTotal =
        m.children.reduce((acc, c) => acc + c.subtreeHeight, 0) +
        (m.children.length - 1) * gap;
      let cursorY = topY + (m.subtreeHeight - childrenTotal) / 2;
      const childX = x + m.width + H_GAP;

      for (const child of m.children) {
        const childPos = place(child, childX, cursorY);
        const startX = pos.x + pos.width;
        const startY = pos.y + pos.height / 2;
        const endX = childPos.x;
        const endY = childPos.y + childPos.height / 2;
        const cpOffset = Math.max(24, (endX - startX) * 0.5);

        edges.push({
          id: `${pos.id}->${childPos.id}`,
          fromId: pos.id,
          toId: childPos.id,
          path: `M ${startX} ${startY} C ${startX + cpOffset} ${startY}, ${endX - cpOffset} ${endY}, ${endX} ${endY}`,
          active: pos.checked && childPos.checked,
          branchIndex: childPos.branchIndex,
        });

        cursorY += child.subtreeHeight + gap;
      }
    }

    return pos;
  }

  place(rootMeasure, PADDING_X, PADDING_Y);

  return {
    nodes,
    edges,
    width: maxRight + PADDING_X + 120,
    height: maxBottom + PADDING_Y + 40,
  };
}

// Keep siblings in source order. Reflect one half around a common root, without changing the tree.
export function computeMindMapLayout(rootLabel: string, branches: FeatureNode[]): TreeLayoutResult {
  if (branches.length < 2) return computeHorizontalTreeLayout(rootLabel, branches);
  const weights = branches.map((n,i) => buildMeasureTree(n,1,i).subtreeHeight + GROUP_GAP);
  const total = weights.reduce((sum,h) => sum+h,0);
  let cut = 1, sum = 0, min = Infinity;
  for (let i=0;i<branches.length-1;i++) {
    sum += weights[i];
    if (Math.abs(total-2*sum) < min) { cut = i+1; min = Math.abs(total-2*sum); }
  }
  const left = computeHorizontalTreeLayout(rootLabel,branches.slice(0,cut));
  const right = computeHorizontalTreeLayout(rootLabel,branches.slice(cut));
  const rx = left.width - PADDING_X;
  const cy = Math.max(left.height,right.height)/2 - 20;
  const nodes: PositionedNode[] = [], edges: TreeEdge[] = [];
  for (const side of [left,right]) {
    const mirror = side === left;
    const dy = cy - side.nodes[0].y - ROOT_HEIGHT/2;
    const positions = new Map<string, PositionedNode>();
    for (const n of side.nodes) {
      const x = n.isRoot ? rx : mirror ? rx - (n.x + n.width - PADDING_X - ROOT_WIDTH) : rx + n.x - PADDING_X;
      const p = { ...n, x, y:n.y+dy, left:mirror && !n.isRoot,
        branchIndex:n.branchIndex + (mirror || n.isRoot ? 0 : cut) };
      positions.set(p.id,p);
      if (!n.isRoot || mirror) nodes.push(p);
    }
    for (const e of side.edges) {
      const p = positions.get(e.fromId)!, c = positions.get(e.toId)!;
      const x1 = mirror ? p.x : p.x + p.width, y1 = p.y + p.height/2;
      const x2 = mirror ? c.x + c.width : c.x, y2 = c.y + c.height/2;
      const mid = (x1+x2)/2;
      edges.push({...e,branchIndex:c.branchIndex,path:'M '+x1+' '+y1+' C '+mid+' '+y1+', '+mid+' '+y2+', '+x2+' '+y2});
    }
  }
  return {nodes,edges,width:rx+right.width-PADDING_X,height:Math.max(left.height,right.height)};
}

function segmentHitsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: PositionedNode,
  pad = 8
): boolean {
  const minX = box.x - pad;
  const maxX = box.x + box.width + pad;
  const minY = box.y - pad;
  const maxY = box.y + box.height + pad;
  // Sample 9 points along chord for fast, reliable obstacle detection
  for (let i = 1; i < 9; i++) {
    const t = i / 9;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
      return true;
    }
  }
  return false;
}

/**
 * Obstacle-aware curved SVG routing for cross-node relations (depends / dataflow / conflict / sync).
 * Routes around intermediate cards and staggers midpoint pill labels so curves & labels never clash.
 */
export function computeRelationArcs(
  nodes: PositionedNode[],
  relations: NodeRelation[]
): PositionedRelationEdge[] {
  if (!relations.length || !nodes.length) return [];
  const map = new Map(nodes.map((n) => [n.id, n]));
  const result: PositionedRelationEdge[] = [];

  const lanes = { top: 0, bottom: 0 };
  relations.forEach((rel, index) => {
    const a = map.get(rel.fromId);
    const b = map.get(rel.toId);
    if (!a || !b) return;

    const sameColumn = Math.abs(a.x - b.x) < 50;
    const laneOffset = 64 + (index % 5) * 23;
    const spanTop = Math.min(a.y, b.y);
    const spanBottom = Math.max(a.y + a.height, b.y + b.height);

    let path: string;
    let labelX: number;
    let labelY: number;

    if (!!a.left !== !!b.left) {
      // Cross the central trunk in a free lane above or below both branches.
      const x1 = a.x + a.width/2, x2 = b.x + b.width/2;
      const upper = (a.y + b.y + a.height)/2 < (map.get('__root__')?.y ?? 0) + ROOT_HEIGHT/2;
      const lane = upper ? lanes.top++ : lanes.bottom++;
      const corridor = nodes.filter(n => n.x < Math.max(x1,x2) && n.x+n.width > Math.min(x1,x2));
      const gap = 30 + lane*31;
      const y = upper ? Math.min(...corridor.map(n=>n.y))-gap : Math.max(...corridor.map(n=>n.y+n.height))+gap;
      const ax = a.left ? a.x+a.width : a.x, bx = b.left ? b.x+b.width : b.x;
      const ay = a.y + a.height/2, by = b.y + b.height/2;
      const dx = (a.left ? 1 : -1) * (20 + lane%4*9), dy = upper ? -14 : 14;
      path = 'M '+ax+' '+ay+' q '+dx+' 0 '+dx+' '+dy+' V '+(y-dy)+' q 0 '+dy+' '+dx+' '+dy+
        ' H '+(bx-2*dx)+' q '+dx+' 0 '+dx+' '+(-dy)+' V '+(by+dy)+' q 0 '+(-dy)+' '+dx+' '+(-dy);
      labelX = (x1+x2)/2; labelY = y;
    } else if (sameColumn) {
      const startX = a.left ? a.x : a.x + a.width;
      const startY = a.y + a.height / 2;
      const endX = b.left ? b.x : b.x + b.width;
      const endY = b.y + b.height / 2;

      // Find the rightmost edge of any node overlapping this vertical corridor on or right of this column
      let corridorRight = Math.max(startX, endX);
      for (const n of nodes) {
        if (n.id === a.id || n.id === b.id) continue;
        const overlapsY = n.y + n.height > spanTop - 6 && n.y < spanBottom + 6;
        if (overlapsY && n.x + n.width > corridorRight && n.x >= Math.min(a.x, b.x) - 10) {
          corridorRight = n.x + n.width;
        }
      }

      const bowX = a.left ? startX - laneOffset : corridorRight + laneOffset;
      path = `M ${startX} ${startY} C ${bowX} ${startY}, ${bowX} ${endY}, ${endX} ${endY}`;
      labelX = 0.25 * startX + 0.75 * bowX;
      labelY = (startY + endY) / 2;
    } else {
      const leftToRight = a.x < b.x;
      const startX = leftToRight ? a.x + a.width : a.x;
      const startY = a.y + a.height / 2;
      const endX = leftToRight ? b.x : b.x + b.width;
      const endY = b.y + b.height / 2;
      const midX = (startX + endX) / 2;

      // Detect intermediate obstacles blocking the chord
      const blockers = nodes.filter(
        (n) =>
          n.id !== a.id &&
          n.id !== b.id &&
          segmentHitsBox(startX, startY, endX, endY, n, 10)
      );

      let cpY = (startY + endY) / 2 + (index % 2 === 0 ? -1 : 1) * (20 + (index % 3) * 12);
      if (blockers.length > 0) {
        const minTop = Math.min(...blockers.map((n) => n.y));
        const maxBottom = Math.max(...blockers.map((n) => n.y + n.height));
        const avgY = (startY + endY) / 2;
        const goAbove = Math.abs(avgY - minTop) <= Math.abs(maxBottom - avgY);
        const clearance = 36 + (index % 3) * 18;
        cpY = goAbove ? minTop - clearance : maxBottom + clearance;
      }

      path = `M ${startX} ${startY} Q ${midX} ${cpY}, ${endX} ${endY}`;
      labelX = 0.25 * startX + 0.5 * midX + 0.25 * endX;
      labelY = 0.25 * startY + 0.5 * cpY + 0.25 * endY;
    }

    result.push({
      id: rel.id,
      fromId: rel.fromId,
      toId: rel.toId,
      type: rel.type,
      label: rel.label,
      path,
      labelX,
      labelY,
      active: a.checked && b.checked,
    });
  });

  // Stagger colliding midpoint labels so badges stay cleanly readable (multi-pass)
  for (let i = 0; i < result.length; i++) {
    let attempts = 0;
    while (attempts < 6) {
      let collided = false;
      for (let j = 0; j < i; j++) {
        const dx = Math.abs(result[i].labelX - result[j].labelX);
        const dy = Math.abs(result[i].labelY - result[j].labelY);
        if (dx < 136 && dy < 28) {
          result[i].labelY = result[j].labelY + 30;
          collided = true;
          break;
        }
      }
      if (!collided) break;
      attempts += 1;
    }
  }

  return result;
}
