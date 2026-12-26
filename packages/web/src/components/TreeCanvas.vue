<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Link2,
  ListChecks,
  LockKeyhole,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minus,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-vue-next';
import { allNodes, nodePath, getRelationLabel, validateTree, protectedPath, type RelationType } from '@promptree/core';
import MapCard from './MapCard.vue';
import { useMapEdits } from '@/composables/useMapEdits';
import ProjectBar from './ProjectBar.vue';
import { useSession } from '@/composables/useSession';
import { useVoiceInput } from '@/composables/useVoiceInput';
import {
  computeHorizontalTreeLayout,
  computeMindMapLayout,
  computeRelationArcs,
  type PositionedNode,
} from '@/utils/treeLayout';

const emit = defineEmits<{
  (e: 'generate-prompt'): void;
  (e: 'optimize-original'): void;
  (e: 'inspect-node', nodeId: string): void;
  (e: 'need-api-key'): void;
  (e: 'open-workspace'): void;
}>();

const {
  activeSession,
  savedTemplates,
  selectedNodeId,
  treeCounts,
  isDecomposing, previewTree,
  expandingNodeId,

  canUndo,
  canRedo,
  liveThinking,
  errorMessage,
  undo,
  redo,
  applyTemplate,
  selectNode,
  toggleNodeCheck,
  toggleNodeExpand,
  setAllExpanded,
  updateNodeLabel,
  addNode,
  reparentNode,
  deleteNode,
  addRelation,
  deleteRelation,
  decomposeIdea,
  expandNodeWithAi,
  copyFinalPrompt,
  stopActiveRequest,
} = useSession();

const RELATION_STYLES: Record<
  string,
  { stroke: string; badgeClass: string; dashed?: boolean }
> = {
  depends: {
    stroke: '#2563eb',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/80 dark:text-blue-300',
  },
  dataflow: {
    stroke: '#059669',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/80 dark:text-emerald-300',
  },
  conflict: {
    stroke: '#e11d48',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/80 dark:text-rose-300',
    dashed: true,
  },
  sync: {
    stroke: '#7c3aed',
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-500/40 dark:bg-violet-950/80 dark:text-violet-300',
  },
};

const DEFAULT_RELATION_STYLE = {
  stroke: '#475569',
  badgeClass: 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300',
};

function getRelationStyle(type: RelationType) {
  return RELATION_STYLES[type] ?? DEFAULT_RELATION_STYLE;
}

const RELATION_TYPES: RelationType[] = ['depends', 'dataflow', 'sync', 'conflict'];

const relationViewMode = ref<'all' | 'selected' | 'hidden'>('all');
const linkingFromId = ref<string | null>(null);
const linkingToId = ref<string | null>(null);
let dragLink = false;
const linkingType = ref<RelationType>('depends');
const linkingLabel = ref('');

// Drag-to-reparent state
const draggingNodeId = ref<string | null>(null);
const dropTargetId = ref<string | null>(null);

// Canvas node search (Ctrl+F)
const searchOpen = ref(false);
const searchQuery = ref('');
const searchIndex = ref(0);
const searchInputRef = ref<HTMLInputElement | null>(null);

import { useSettings } from '@/composables/useSettings';
import { useI18n } from '@/composables/useI18n';
const { hasValidModelConfig } = useSettings();
const { t, locale } = useI18n();

function sourceBadge(id:string) {
  const state = nodeById.value.get(id)?.sourceState;
  return state && (locale.value === 'zh' ? {new:'新增', changed:'变更',missing:'可能移除',review:'待核对'} : {new:'New',changed:'Changed',missing:'Missing?',review:'Review'})[state];
}
const nodeById = computed(() => new Map(allNodes(activeSession.value.tree).map(n => [n.id, n])));
function score(id:string) {
  const node = nodeById.value.get(id);
  return node?.quality && node.quality.text === node.prompt ? node.quality.total : null;
}
const en = computed(()=>locale.value==='en');
const rewriting = computed(()=>activeSession.value.scenario==='rewrite');
function optimizeOriginal(){
  if(!hasValidModelConfig()) return emit('need-api-key');
  const s=activeSession.value;
  const original=s.rawInput.trim();
  if(!original) return;
  s.language=locale.value;
  s.title=original.slice(0,30);
  addNode(null,en.value?'Original prompt':'原始提示词');
  s.tree[0].prompt=original;
  selectNode(s.tree[0].id);
  emit('optimize-original');
}
function startManually(){
  const s = activeSession.value;
  const text = s.rawInput.trim();
  if (!text) return;
  s.title = text.slice(0,30);
  s.language = locale.value;
  const blocks = rewriting.value ? text.split(/\n\s*\n|\n(?=#{1,5} )/).filter(Boolean) : [text];
  for (const block of blocks) {
    addNode(null,block.trim().replace(/^#+\s*/, '').slice(0,28) || (en.value?'Section':'段落'));
    s.tree.at(-1)!.prompt = block.trim();
  }
  selectNode(s.tree[0].id);
  emit('inspect-node',s.tree[0].id);
}

const INSPIRATIONS = computed(() => [
  { label: t('canvas.idea1Label'), text: t('canvas.idea1Text') },
  { label: t('canvas.idea2Label'), text: t('canvas.idea2Text') },
  { label: t('canvas.idea3Label'), text: t('canvas.idea3Text') },
]);

// Subtle branch accent dots (restrained, clean)
const BRANCH_DOTS = [
  'bg-emerald-500',
  'bg-sky-500',
  'bg-violet-500',
  'bg-amber-500',
  'bg-rose-500',
];

const viewportRef = ref<HTMLDivElement | null>(null);
const panX = ref(24);
const panY = ref(24);
const scale = ref(1);
const isPanning = ref(false);
let panStartX = 0;
let panStartY = 0;

// Inline edit / add popups
const editingNodeId = ref<string | null>(null);
const editText = ref('');


const addingParentId = ref<string | null | undefined>(undefined); // undefined = closed, null = root
const newNodeText = ref('');
const addInputRef = ref<HTMLInputElement | null>(null);

const refineInput = ref('');

const { isSupported: voiceSupported, isListening, toggleListening } = useVoiceInput(
  (transcript) => {
    const cur = activeSession.value.rawInput;
    activeSession.value.rawInput = cur ? `${cur} ${transcript}` : transcript;
  }
);

const rootTitle = computed(() => {
  const raw = activeSession.value.rawInput.trim();
  if (!raw) return '我的想法';
  return raw
    .replace(/^(帮我|请帮我|我想|我要|做一个|做个|写一个|开发一个)+/, '')
    .slice(0, 12) || raw.slice(0, 12);
});

const displayedTree = computed(() => previewTree.value.length ? previewTree.value : activeSession.value.tree);
const mapMode = computed(() => (activeSession.value.layout ?? (activeSession.value.scenario==='idea' ? 'map':'tree'))==='map');
const layout = computed(() => (mapMode.value ? computeMindMapLayout : computeHorizontalTreeLayout)(rootTitle.value, displayedTree.value));
const {changes, chosen, pending, busy, scope, cancel, propose, apply, impact, reviewed, reviewImpact} = useMapEdits(()=>emit('need-api-key'));
const {enabled:impactEnabled, state:impactState, detail:impactDetail, suggestions:impacts}=impact;
const autoImpact=ref(true);
const issues = computed(()=>validateTree(activeSession.value.tree,activeSession.value.relations));
const warnings = computed(()=>new Set(issues.value.flatMap(i=>[i.from.id,i.to.id])));
const questions = computed(()=>[...nodeById.value.values()].filter(n=>n.clarification?.status==='pending' && !protectedPath(activeSession.value.tree,n.id)));
const cardId = ref<string|null>(null);
const card = computed(()=>cardId.value ? nodeById.value.get(cardId.value) : undefined);
const position = computed(()=>layout.value.nodes.find(n=>n.id===cardId.value));
const related = computed(()=>new Set(activeSession.value.relations.filter(r=>[r.fromId,r.toId].includes(selectedNodeId.value??'')).flatMap(r=>[r.fromId,r.toId])));
const impactTargets = computed(()=>new Set(impacts.value.map(({change,sourceId}) =>
  change.kind==='link' && change.id===sourceId ? change.to : change.id)));
const affected = computed(()=>changes.value.length ? new Set(changes.value.flatMap(c=>c.kind==='link'?[c.id,c.to]:[c.id])) : impactTargets.value);
const viewWidth=ref(0), viewHeight=ref(0);
const cardStyle = computed(()=>{
  const n=position.value;
  if (!n) return {};
  const w=viewWidth.value,h=viewHeight.value;
  const x=panX.value+n.x*scale.value,y=panY.value+n.y*scale.value;
  const right=x+n.width*scale.value+16;
  const left=right+350<=w ? right : x-352;
  const top=Math.max(72,Math.min(y-75,h-(card.value?.clarification?.status==='pending'?534:390)));
  return {left:Math.max(10,Math.min(w-346,left))+'px',top:top+'px',maxHeight:Math.max(140,h-94-top)+'px'};
});
function toggleLayout(){
  activeSession.value.layout=mapMode.value?'tree':'map';
  cardId.value=null; nextTick(fitToView);
}
function goTo(id:string){
  const n=layout.value.nodes.find(n=>n.id===id);
  const vp=viewportRef.value;
  if (n && vp && panX.value+n.x*scale.value>12 && panX.value+(n.x+n.width)*scale.value<vp.clientWidth-12 &&
    panY.value+n.y*scale.value>100 && panY.value+(n.y+n.height)*scale.value<vp.clientHeight-85) {
    selectNode(id);
  } else showMatch(id);
  cardId.value=id;
}
function inspect(id:string){cardId.value=null;selectNode(id);emit('inspect-node',id);}
function splitNode(id:string){
  if (activeSession.value.scenario==='project') return expandNodeWithAi(id);
  return propose(en.value?'Suggest distinct child nodes.':'细分为不重复的子节点，只返回新增建议。',id);
}
function acceptChanges(){
  const target=scope.value;
  const isImpact=reviewed.value.length>0;
  const question=changes.value.find((c,i)=>c.kind==='question' && chosen.value.includes(i));
  if(apply()){
    if(!target && !isImpact)refineInput.value='';
    cardId.value=null;nextTick(()=>question ? goTo(question.id) : fitToView());
  }
}
const reviewDialog=ref<HTMLDialogElement>();
watch(changes,async list=>{if(list.length){await nextTick();reviewDialog.value?.showModal();}});
function relationTitle(type:string){return en.value?type:getRelationLabel(type);}
function nextQuestion(){
  const list=questions.value;
  if(list.length)goTo(list[(list.findIndex(n=>n.id===cardId.value)+1)%list.length].id);
}

const relationArcs = computed(() =>
  computeRelationArcs(layout.value.nodes, activeSession.value.relations ?? [])
);

const visibleRelationArcs = computed(() => {
  if (relationViewMode.value === 'hidden') return [];
  if (relationViewMode.value === 'selected') {
    if (!selectedNodeId.value) return [];
    return relationArcs.value.filter(
      (r) => r.fromId === selectedNodeId.value || r.toId === selectedNodeId.value
    );
  }
  return relationArcs.value;
});

const linkingFromLabel = computed(() => {
  if (!linkingFromId.value) return '';
  return layout.value.nodes.find((n) => n.id === linkingFromId.value)?.label ?? '';
});

const searchMatches = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return [];
  return allNodes(displayedTree.value).filter(n =>
    n.label.toLowerCase().includes(q) || n.prompt?.toLowerCase().includes(q) || n.files?.some(p => p.toLowerCase().includes(q))
  );
});

function showMatch(id: string) {
  for (const n of nodePath(displayedTree.value,id).slice(0,-1)) n.expanded = true;
  const item = layout.value.nodes.find(n=>n.id === id);
  if (item) focusOnNode(item);
}

const searchMatchIds = computed(() => new Set(searchMatches.value.map((n) => n.id)));

function focusOnNode(node: PositionedNode) {
  const vp = viewportRef.value;
  if (!vp) return;
  const vw = vp.clientWidth;
  const vh = vp.clientHeight;
  const targetScale = Math.max(scale.value, 0.85);
  scale.value = Number(targetScale.toFixed(2));
  panX.value = Math.round(vw / 2 - (node.x + node.width / 2) * scale.value);
  panY.value = Math.round(vh / 2 - (node.y + node.height / 2) * scale.value);
  selectNode(node.id);
}

async function openNodeSearch() {
  searchOpen.value = true;
  await nextTick();
  searchInputRef.value?.focus();
  searchInputRef.value?.select();
}

function closeNodeSearch() {
  searchOpen.value = false;
  searchQuery.value = '';
  searchIndex.value = 0;
}

function jumpNextSearchMatch() {
  if (searchMatches.value.length === 0) return;
  const idx = searchIndex.value % searchMatches.value.length;
  showMatch(searchMatches.value[idx].id);
  searchIndex.value = (idx + 1) % searchMatches.value.length;
}

watch(searchQuery, () => {
  searchIndex.value = 0;
  if (searchMatches.value.length > 0) {
    showMatch(searchMatches.value[0].id);
  }
});

// Drag-to-reparent handlers
function onNodeDragStart(e: DragEvent, node: PositionedNode) {
  if (node.isRoot) return;
  dragLink = e.shiftKey;
  cardId.value = null;
  draggingNodeId.value = node.id;
  e.dataTransfer?.setData('text/plain', node.id);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
}

function onNodeDragOver(e: DragEvent, target: PositionedNode) {
  if (!draggingNodeId.value || draggingNodeId.value === target.id) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  dropTargetId.value = target.id;
}

function onNodeDragLeave(target: PositionedNode) {
  if (dropTargetId.value === target.id) {
    dropTargetId.value = null;
  }
}

function onNodeDrop(e: DragEvent, target: PositionedNode) {
  e.preventDefault();
  const sourceId = draggingNodeId.value;
  draggingNodeId.value = null;
  dropTargetId.value = null;
  if (!sourceId || sourceId === target.id) return;
  if (dragLink || e.shiftKey) {
    if (!target.isRoot && !protectedPath(activeSession.value.tree,target.id)) {
      startLinking(sourceId);
      if (linkingFromId.value===sourceId) linkingToId.value=target.id;
    }
    return;
  }
  reparentNode(sourceId, target.isRoot ? null : target.id);
}

function onNodeDragEnd() {
  draggingNodeId.value = null;
  dropTargetId.value = null;
}

function cycleRelationView() {
  if (relationViewMode.value === 'all') relationViewMode.value = 'selected';
  else if (relationViewMode.value === 'selected') relationViewMode.value = 'hidden';
  else relationViewMode.value = 'all';
}

function startLinking(nodeId: string) {
  cardId.value = null;
  if (protectedPath(activeSession.value.tree,nodeId)) return;
  selectNode(nodeId);
  linkingToId.value = null;
  linkingFromId.value = nodeId;
  fitToView();
  linkingLabel.value = '';
  if (relationViewMode.value === 'hidden') relationViewMode.value = 'all';
}

function confirmLink() {
  if (linkingFromId.value && linkingToId.value) {
    addRelation(linkingFromId.value, linkingToId.value, linkingType.value, linkingLabel.value);
    cancelLinking();
  }
}

function cancelLinking() {
  linkingToId.value = null;
  linkingFromId.value = null;
  linkingLabel.value = '';
}

function fitToView() {
  const vp = viewportRef.value;
  if (!vp || layout.value.nodes.length === 0) return;

  const vw = vp.clientWidth;
  const vh = vp.clientHeight;
  const tw = layout.value.width;
  const th = layout.value.height;

  // Reserve safe margin for top floating pill (~76px) & bottom bar (~72px)
  const topSafe = 76;
  const bottomSafe = 72;
  const usableW = Math.max(280, vw - 48);
  const usableH = Math.max(220, vh - topSafe - bottomSafe);

  const fitScale = Math.min(1, Math.max(activeSession.value.project ? 0.65 : 0.42, Math.min(usableW / tw, usableH / th)));
  scale.value = Number(fitScale.toFixed(2));
  panX.value = Math.round((vw - tw * scale.value) / 2);
  panY.value = Math.round(topSafe + (usableH - th * scale.value) / 2);
}

let resizeObserver: ResizeObserver | null = null;
let lastViewportWidth = 0;

function handleCanvasKeydown(e: KeyboardEvent) {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') {
    if (linkingFromId.value) {
      cancelLinking();
      return;
    }
    if (cardId.value) { cardId.value=null;return; }
    if (searchOpen.value) {
      closeNodeSearch();
      return;
    }
  }
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && activeSession.value.tree.length > 0) {
    e.preventDefault();
    openNodeSearch();
    return;
  }

  if (!isTyping && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (!isTyping && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
    return;
  }

  if (!selectedNodeId.value || editingNodeId.value || addingParentId.value !== undefined) return;
  if (isTyping || tag === 'button') return;

  if (e.key === 'Tab') {
    e.preventDefault();
    openAddDialog(selectedNodeId.value);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    openAddDialog(nodePath(activeSession.value.tree,selectedNodeId.value).at(-2)?.id ?? null);
  } else if (e.key === '/') {
    e.preventDefault();goTo(selectedNodeId.value);
    void nextTick(()=>viewportRef.value?.querySelector<HTMLInputElement>('[data-testid=map-local]')?.focus());
  } else if (e.key === ' ') {
    e.preventDefault();
    toggleNodeCheck(selectedNodeId.value);
  } else if (e.key === 'Delete') {
    e.preventDefault();
    deleteNode(selectedNodeId.value);
  }
}

watch(
  () => [displayedTree.value.length, layout.value.nodes.length] as const,
  async ([len, nodeCount], [prevLen, prevCount]) => {
    if (len > 0 && (prevLen === 0 || (isDecomposing.value && nodeCount > prevCount))) {
      await nextTick();
      fitToView();
    }
  }
);

watch(() => activeSession.value.id, () => { closeNodeSearch(); cancelLinking();cardId.value=null;refineInput.value='';nextTick(fitToView); });

onMounted(async () => {
  window.addEventListener('keydown', handleCanvasKeydown);
  if (viewportRef.value && typeof ResizeObserver !== 'undefined') {
    lastViewportWidth = viewportRef.value.clientWidth;
    resizeObserver = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      viewWidth.value=w;viewHeight.value=entries[0]?.contentRect.height ?? 0;
      if (w > 0 && Math.abs(w - lastViewportWidth) > 40 && activeSession.value.tree.length > 0) {
        lastViewportWidth = w;
        fitToView();
      }
    });
    resizeObserver.observe(viewportRef.value);
  }
  if (activeSession.value.tree.length > 0) {
    await nextTick();
    fitToView();
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleCanvasKeydown);
  resizeObserver?.disconnect();
});

function handlePointerDown(e: PointerEvent) {
  if ((e.target as HTMLElement).closest('[data-node-interactive="true"]')) return;
  cardId.value=null;
  selectNode(null);
  isPanning.value = true;
  panStartX = e.clientX - panX.value;
  panStartY = e.clientY - panY.value;
}

function handlePointerMove(e: PointerEvent) {
  if (!isPanning.value) return;
  panX.value = e.clientX - panStartX;
  panY.value = e.clientY - panStartY;
}

function handlePointerUp() {
  isPanning.value = false;
}

function handleWheel(e: WheelEvent) {
  if (activeSession.value.tree.length === 0) return;
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    const delta = e.deltaY > 0 ? -0.08 : 0.08;
    scale.value = Math.min(1.45, Math.max(0.45, Number((scale.value + delta).toFixed(2))));
  } else {
    panX.value -= e.deltaX;
    panY.value -= e.deltaY;
  }
}

function adjustZoom(delta: number) {
  scale.value = Math.min(1.45, Math.max(0.45, Number((scale.value + delta).toFixed(2))));
}

function triggerDecompose() {
  if (!hasValidModelConfig()) {
    emit('need-api-key');
    return;
  }
  decomposeIdea(autoImpact.value);
}

function pickInspiration(text: string) {
  activeSession.value.rawInput = text;
}

function handleHeroKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    triggerDecompose();
  }
}

function toggleBranch(id:string) {
  toggleNodeExpand(id);
  if (activeSession.value.project) nextTick(fitToView);
}

function handleCardClick(node: PositionedNode) {
  if (linkingFromId.value) {
    if (linkingFromId.value !== node.id) {
      linkingToId.value = node.id;
      confirmLink();
      return;
    }
    cancelLinking();
    return;
  }
  if (activeSession.value.project && node.hasChildren && !node.expanded) toggleBranch(node.id);
  selectNode(node.id);
  if (activeSession.value.scenario==='project') inspect(node.id);
  else cardId.value=cardId.value===node.id?null:node.id;
}

async function startEditNode(node: PositionedNode) {
  if (node.isRoot) return;
  cardId.value=null;
  editingNodeId.value = node.id;
  editText.value = node.label;
  await nextTick();
  viewportRef.value?.querySelector<HTMLInputElement>('[data-testid=rename]')?.select();
}

function commitEditNode() {
  if (!editingNodeId.value) return;
  const trimmed = editText.value.trim();
  if (trimmed) {
    updateNodeLabel(editingNodeId.value, trimmed);
  }
  editingNodeId.value = null;
}

async function openAddDialog(parentId: string | null) {
  cardId.value=null;
  addingParentId.value = parentId;
  newNodeText.value = '';
  await nextTick();
  addInputRef.value?.focus();
}

function commitAddNode() {
  if (addingParentId.value === undefined) return;
  const trimmed = newNodeText.value.trim();
  if (trimmed) {
    addNode(addingParentId.value, trimmed);
    nextTick(fitToView);
  }
  addingParentId.value = undefined;
  newNodeText.value = '';
}

function submitRefine() {
  cardId.value=null;
  void propose(refineInput.value);
}
</script>

<template>
  <div
    ref="viewportRef"
    class="relative h-full w-full overflow-hidden select-none pm-dot-grid"
    :class="isPanning ? 'cursor-grabbing' : activeSession.tree.length ? 'cursor-grab' : ''"
    @pointerdown="handlePointerDown"
    @pointermove="handlePointerMove"
    @pointerup="handlePointerUp"
    @pointerleave="handlePointerUp"
    @wheel="handleWheel"
  >
    <!-- EMPTY STATE: Clean centered hero prompt bar -->
    <div
      v-if="activeSession.tree.length === 0 && !isDecomposing"
      class="h-full w-full flex flex-col items-center justify-center p-5 overflow-y-auto"
    >
      <div data-node-interactive="true" class="w-full max-w-[650px] space-y-5 my-auto">
        <div class="text-center space-y-2">
          <h1 class="text-2xl font-semibold tracking-tight">{{ en ? 'What do you want AI to help with?' : '你想让 AI 帮你做什么？' }}</h1>
          <p class="text-sm text-[var(--text-secondary)]">{{ en ? 'Map your ideas, connect details and refine the prompt.' : '从一个想法开始，连接相关需求，逐步完善提示词。' }}</p>
        </div>
        <div class="flex justify-center flex-wrap gap-1 text-[13px]">
          <button v-for="mode in (['idea','rewrite'] as const)" :key="mode" :data-testid="mode" :class="(activeSession.scenario ?? 'idea')===mode ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'hover:bg-[var(--bg-subtle)]'" class="rounded-lg px-4 py-2" @click="activeSession.scenario=mode">{{ mode==='idea' ? (en?'New idea':'从想法开始') : (en?'Existing prompt':'优化已有提示词') }}</button>
          <button class="rounded-lg px-4 py-2 hover:bg-[var(--bg-subtle)]" data-testid="project" @click="emit('open-workspace')">{{ en?'Existing project':'从已有项目生成' }}</button>
        </div>
        <div class="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-strong)] p-3 shadow-sm focus-within:border-emerald-600">
          <textarea data-testid="input" v-model="activeSession.rawInput" :aria-label="en?'Your prompt':'输入提示词'" :placeholder="rewriting ? (en?'Paste your original prompt, including examples and variables…':'粘贴完整提示词，保留原有段落、示例和变量…') : t('canvas.heroPlaceholder')" class="p-2 w-full bg-transparent text-[15px] resize-y outline-none leading-7" :rows="rewriting?7:4" @keydown="handleHeroKeydown"/>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <button v-if="voiceSupported" @click="toggleListening" :title="t('canvas.voice')" class="p-2"><MicOff v-if="isListening" class="size-4 text-rose-600"/><Mic v-else class="size-4"/></button>
            <button v-if="!hasValidModelConfig()" class="text-amber-700 dark:text-amber-300" @click="emit('need-api-key')">{{ en?'Set up API':'配置模型 API' }}</button>
            <button data-testid="manual" class="ml-auto p-2 disabled:opacity-40" :disabled="!activeSession.rawInput.trim()" @click="startManually">{{ rewriting ? (en?'Split locally':'本地分段') : (en?'Start manually':'手动创建') }}</button>
            <button v-if="rewriting" data-testid="quick" class="p-2 text-emerald-700 dark:text-emerald-400 disabled:opacity-40" :disabled="!activeSession.rawInput.trim()" @click="optimizeOriginal">{{en?'Polish prompt':'直接润色全文'}}</button>
            <button data-testid="decompose" :disabled="!activeSession.rawInput.trim()" class="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50" @click="triggerDecompose">
              {{ rewriting ? (en?'Analyze prompt':'拆解提示词') : (en?'Create map':'生成导图') }}<ArrowRight class="size-4"/>
            </button>
          </div>
        </div>
        <label v-if="!rewriting" class="flex justify-center gap-2 items-center text-xs text-[var(--text-secondary)] cursor-pointer"><input type="checkbox" v-model="autoImpact" class="accent-emerald-700" data-testid="impact-default"/>{{en?'After AI mapping, automatically check related nodes on edits or additions (extra API call)':'AI 生成导图后，修改或新增节点时自动检查关联（额外调用 API）'}}</label>
        <p v-if="errorMessage" role="alert" class="text-center text-xs text-rose-600">{{ errorMessage }}</p>
        <div class="flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
          <template v-if="!rewriting">
            <span>{{ en?'Try an example':'试试这些想法' }}</span>
            <button v-for="item in INSPIRATIONS" :key="item.label" class="underline underline-offset-4 decoration-[var(--border-strong)] hover:text-emerald-600" @click="pickInspiration(item.text)">{{ item.label }}</button>
          </template>
          <button
            v-for="tpl in savedTemplates.slice(0, 3)"
            :key="tpl.id"
            type="button"
            class="px-3 py-1.5 rounded-full border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/30 hover:border-emerald-400 text-xs text-emerald-800 dark:text-emerald-300 transition-colors"
            @click="applyTemplate(tpl.id)"
          >
            {{ t('canvas.templatePrefix', { name: tpl.name }) }}
          </button>
        </div>
      </div>
    </div>

    <!-- LOADING OVERLAY while generating first tree -->
    <div
      v-else-if="displayedTree.length === 0 && isDecomposing"
      class="h-full w-full flex flex-col items-center justify-center px-6 gap-3"
    >
      <div class="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
        <Loader2 class="w-4 h-4 animate-spin text-emerald-600" />
        <span>{{ t('canvas.decomposing') }}</span>
      </div>
      <p
        v-if="liveThinking"
        class="max-w-md text-center text-xs text-[var(--text-secondary)] leading-relaxed"
      >
        {{ liveThinking }}
      </p>
      <button
        type="button"
        class="mt-1 h-7 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]"
        @click="stopActiveRequest"
      >
        {{ t('canvas.cancel') }}
      </button>
    </div>

    <!-- INTERACTIVE VISUAL TREE DIAGRAM CANVAS -->
    <template v-else>
      <ProjectBar v-if="activeSession.project" @focus="id => { showMatch(id); emit('inspect-node',id); }" @open="emit('open-workspace')" />
      <div v-else-if="activeSession.scenario!=='project'"
        data-node-interactive="true"
        class="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm shadow-[0_2px_12px_rgba(0,0,0,0.04)] max-w-[520px] w-[calc(100%-24px)]"
      >
        <textarea rows="1" @wheel.stop
          v-model="activeSession.rawInput"
          class="flex-1 h-7 px-2 bg-transparent text-xs text-[var(--text-primary)] focus:outline-none min-w-0"
          @keydown="handleHeroKeydown"
        />
        <button
          v-if="isDecomposing"
          type="button"
          class="h-7 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-xs text-[var(--text-primary)] flex items-center gap-1 shrink-0"
          @click="stopActiveRequest"
        >
          <Square class="w-3 h-3 fill-current" />
          <span>{{ t('canvas.stop') }}</span>
        </button>
        <button
          v-else
          type="button"
          class="h-7 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] text-xs text-[var(--text-primary)] flex items-center gap-1 shrink-0 transition-colors"
          @click="triggerDecompose"
        >
          <Sparkles class="w-3 h-3 text-emerald-600" />
          <span>{{ t('canvas.redecompose') }}</span>
        </button>
      </div>

      <!-- Canvas Node Search overlay (Ctrl+F) -->
      <div
        v-if="searchOpen"
        data-node-interactive="true"
        class="absolute top-3 right-4 z-30 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-md w-64"
      >
        <Search class="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
        <input
          ref="searchInputRef"
          v-model="searchQuery"
          type="text"
          :placeholder="t('canvas.searchPlaceholder')"
          class="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none min-w-0"
          @keydown.enter.prevent="jumpNextSearchMatch"
          @keydown.esc.prevent="closeNodeSearch"
        />
        <span
          v-if="searchQuery.trim()"
          class="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums shrink-0"
        >
          {{ searchMatches.length }}
        </span>
        <button
          type="button"
          class="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
          @click="closeNodeSearch"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- Linking mode floating bar -->
      <div
        v-if="linkingFromId"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-3 py-2 rounded-xl border border-[var(--text-primary)] bg-[var(--bg-surface)] shadow-lg flex items-center gap-2 flex-wrap max-w-[92%]"
      >
        <span class="text-xs font-medium text-[var(--text-primary)] whitespace-nowrap">
          <template v-if="linkingToId">{{linkingFromLabel}} → {{nodeById.get(linkingToId)?.label}}</template>
          <template v-else>{{ t('canvas.linkingPrefix', { name: linkingFromLabel }) }}</template>
        </span>

        <div class="flex items-center gap-1">
          <button
            v-for="rt in RELATION_TYPES"
            :key="rt"
            type="button"
            class="px-2 py-0.5 rounded-md text-[11px] border transition-colors"
            :class="
              linkingType === rt
                ? getRelationStyle(rt).badgeClass + ' font-medium'
                : 'border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            "
            :data-testid="'link-'+rt" @click="linkingType = rt"
          >
            {{ relationTitle(rt) }}
          </button>
        </div>

        <input
          v-model="linkingLabel" @keydown.enter.prevent="confirmLink"
          type="text"
          :placeholder="t('canvas.linkingLabelPlaceholder')"
          class="h-6 w-28 px-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] text-[var(--text-primary)] focus:outline-none"
        />

        <button v-if="linkingToId" class="text-xs px-2 py-1 rounded bg-emerald-700 text-white" data-testid="map-link-confirm" @click="confirmLink">{{en?'Link':'确认连线'}}</button>
        <button
          type="button"
          class="h-6 px-2 rounded text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          @click="cancelLinking"
        >
          {{ t('canvas.cancel') }}
        </button>
      </div>

      <!-- Subtle live AI thinking pill (only shown briefly while thinking/expanding) -->
      <div
        v-if="liveThinking"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 shadow-sm text-[11.5px] text-[var(--text-secondary)] flex items-center gap-2 max-w-lg truncate"
      >
        <Loader2 class="w-3 h-3 animate-spin text-emerald-600 shrink-0" />
        <span class="truncate">{{ liveThinking }}</span>
      </div>

      <!-- Error banner -->
      <div
        v-if="errorMessage"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-600"
      >
        {{ errorMessage }}
      </div>

      <!-- Pannable + Zoomable Tree Layer -->
      <div
        class="absolute top-0 left-0 origin-top-left will-change-transform"
        :class="isPanning ? '' : 'transition-transform duration-200 ease-out'"
        :style="{
          transform: `translate(${panX}px, ${panY}px) scale(${scale})`,
          width: `${layout.width}px`,
          height: `${layout.height}px`,
        }"
      >
        <!-- SVG Bezier Curves (Tree hierarchy + Cross-node complex relations) -->
        <svg
          class="absolute inset-0 pointer-events-none overflow-visible"
          :width="layout.width"
          :height="layout.height"
        >
          <defs>
            <marker
              v-for="rt in RELATION_TYPES"
              :id="`arrow-${rt}`"
              :key="rt"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" :fill="getRelationStyle(rt).stroke" />
            </marker>
            <marker
              id="arrow-custom"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" :fill="DEFAULT_RELATION_STYLE.stroke" />
            </marker>
          </defs>

          <path
            v-for="edge in layout.edges"
            :key="edge.id"
            :d="edge.path"
            fill="none"
            :stroke="edge.active ? ['#059669','#0284c7','#8b5cf6','#d97706','#e11d48'][edge.branchIndex%5] : 'var(--tree-edge-muted)'"
            :stroke-width="edge.active ? 1.75 : 1.25"
            :stroke-dasharray="edge.active ? undefined : '4 4'"
            stroke-linecap="round"
          />

          <!-- Cross-node relation arcs -->
          <path
            v-for="rel in visibleRelationArcs" data-testid="map-edge"
            :key="rel.id"
            :d="rel.path"
            fill="none"
            :stroke="getRelationStyle(rel.type).stroke"
            :stroke-width="
              selectedNodeId && (rel.fromId === selectedNodeId || rel.toId === selectedNodeId)
                ? 2.1
                : 1.4
            "
            :stroke-opacity="
              !selectedNodeId || rel.fromId === selectedNodeId || rel.toId === selectedNodeId
                ? rel.active
                  ? 0.85
                  : 0.35
                : 0.22
            "
            :stroke-dasharray="getRelationStyle(rel.type).dashed ? '5 4' : undefined"
            :marker-end="`url(#arrow-${RELATION_STYLES[rel.type] ? rel.type : 'custom'})`"
            :marker-start="rel.type === 'sync' || rel.type === 'conflict' ? `url(#arrow-${RELATION_STYLES[rel.type] ? rel.type : 'custom'})` : undefined"
            stroke-linecap="round"
          />
        </svg>

        <!-- Cross-node relation midpoint pills -->
        <div :title="rel.label"
          v-for="rel in visibleRelationArcs"
          :key="`badge-${rel.id}`" @click.stop="goTo(rel.fromId)"
          data-node-interactive="true"
          class="group/rel cursor-pointer absolute -translate-x-1/2 -translate-y-1/2 z-10 px-1.5 py-0.5 rounded-full border text-[10px] leading-none flex items-center gap-1 whitespace-nowrap shadow-sm transition-opacity"
          :class="[
            getRelationStyle(rel.type).badgeClass,
            !selectedNodeId || rel.fromId === selectedNodeId || rel.toId === selectedNodeId
              ? rel.active
                ? 'opacity-95'
                : 'opacity-45'
              : 'opacity-25 hover:opacity-95',
          ]"
          :style="{ left: `${rel.labelX}px`, top: `${rel.labelY}px` }"
        >
          <span class="font-medium">{{ relationTitle(rel.type) }}</span>
          <span v-if="rel.label && (rel.fromId===selectedNodeId || rel.toId===selectedNodeId)" class="opacity-80 truncate max-w-20" :title="rel.label">· {{ rel.label }}</span>
          <button
            type="button"
            class="hidden group-hover/rel:inline-flex items-center justify-center ml-0.5 hover:opacity-70"
            title="删除这条关系"
            @click.stop="deleteRelation(rel.id)"
          >
            <X class="w-2.5 h-2.5" />
          </button>
        </div>

        <!-- Visual Tree Nodes -->
        <div
          v-for="node in layout.nodes"
          :key="node.id"
          data-node-interactive="true"
          class="group absolute flex items-center"
          :style="{
            left: `${node.x}px`,
            top: `${node.y}px`,
            width: `${node.width}px`,
            height: `${node.height}px`,
          }"
        >
          <!-- ROOT NODE -->
          <div
            v-if="node.isRoot"
            class="w-full h-full rounded-xl bg-[var(--text-primary)] text-[var(--bg-surface)] px-3.5 flex items-center justify-between gap-2 shadow-[0_4px_14px_rgba(0,0,0,0.12)] transition-all"
            :class="dropTargetId === node.id ? 'ring-2 ring-emerald-400 scale-[1.03]' : ''"
            @dragover="onNodeDragOver($event, node)"
            @dragleave="onNodeDragLeave(node)"
            @drop="onNodeDrop($event, node)"
          >
            <button type="button" class="min-w-0 text-left" @click.stop="emit('generate-prompt')">
              <span class="block text-[13.5px] font-semibold truncate">{{ node.label }}</span>
              <span class="block text-[10px] tabular-nums truncate">
                {{ treeCounts.checked }}/{{ treeCounts.total }} {{ en?'selected':'已勾选' }}
              </span>
            </button>
            <button
              type="button"
              class="w-5 h-5 rounded-md bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition-colors"
              title="新增一级模块" data-testid="map-add-root"
              @click.stop="openAddDialog(null)"
            >
              <Plus class="w-3.5 h-3.5" />
            </button>
          </div>

          <!-- MODULE / FEATURE NODE CARD -->
          <div
            v-else
            :inert="previewTree.length > 0"
            draggable="true" :data-node-id="node.id" :title="en?'Drag to move • Shift + drag to link':'拖动调整层级 · Shift + 拖动建立关系'"
            class="relative w-full h-full rounded-xl border px-3 py-1.5 flex items-center gap-2.5 cursor-pointer transition-all"
            :class="[
              node.checked
                ? 'bg-[var(--bg-surface)] border-[var(--text-primary)] shadow-[0_2px_8px_rgba(0,0,0,0.05)]'
                : 'bg-[var(--bg-surface)]/75 border-[var(--border-hairline)] opacity-60 hover:opacity-95 hover:border-[var(--border-strong)]',
              affected.has(node.id) ? 'ring-4 ring-amber-300' : related.has(node.id) && selectedNodeId!==node.id ? 'ring-2 ring-sky-400/50' : '',
              selectedNodeId === node.id ? 'ring-2 ring-emerald-500/50 border-emerald-600' : '',
              expandingNodeId === node.id ? 'ring-2 ring-emerald-500/40' : '',
              searchMatchIds.has(node.id) ? 'ring-2 ring-amber-400' : '',
              dropTargetId === node.id ? 'ring-2 ring-emerald-500 border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30 scale-[1.03]' : '',
              draggingNodeId === node.id ? 'opacity-40' : '',
            ]"
            @click.stop="handleCardClick(node)"
            @dblclick.stop="startEditNode(node)"
            @dragstart="onNodeDragStart($event, node)"
            @dragover="onNodeDragOver($event, node)"
            @dragleave="onNodeDragLeave(node)"
            @drop="onNodeDrop($event, node)"
            @dragend="onNodeDragEnd"
          >
            <!-- Independent checkbox with generous low-zoom click hit-target -->
            <button
              type="button"
              class="p-1.5 -m-1.5 shrink-0 flex items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)]/70 transition-colors"
              :title="node.checked ? '取消勾选此模块' : '勾选纳入总提示词'"
              @click.stop="toggleNodeCheck(node.id)"
            >
              <span
                class="w-4 h-4 rounded-md flex items-center justify-center border transition-colors"
                :class="
                  node.checked
                    ? 'bg-[var(--text-primary)] border-[var(--text-primary)] text-[var(--bg-surface)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-canvas)]'
                "
              >
                <Check v-if="node.checked" class="w-2.5 h-2.5 stroke-[2.8]" />
              </span>
            </button>

            <!-- Label & dedicated prompt preview -->
            <div class="min-w-0 flex-1">
              <input
                v-if="editingNodeId === node.id"
                data-testid="rename"
                v-model="editText"
                type="text"
                class="w-full h-6 px-1 rounded border border-[var(--text-primary)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none"
                @click.stop
                @blur="commitEditNode"
                @keydown.enter.prevent="commitEditNode"
                @keydown.esc.prevent="editingNodeId = null"
              />
              <template v-else>
                <div class="flex items-center gap-1.5 min-w-0">
                  <LockKeyhole v-if="nodeById.get(node.id)?.decision === 'locked'" class="w-3 h-3 shrink-0 text-[var(--text-secondary)]" />
                  <span
                    v-else-if="node.depth === 1"
                    class="w-1.5 h-1.5 rounded-full shrink-0"
                    :class="BRANCH_DOTS[node.branchIndex % BRANCH_DOTS.length]"
                  />
                  <span
                    class="text-[12.5px] truncate"
                    :class="node.depth === 1 ? 'font-semibold text-[var(--text-primary)]' : 'font-medium text-[var(--text-primary)]'"
                  >
                    {{ node.label }}
                  </span>
                  <span
                    v-if="nodeById.get(node.id)?.sourceState" class="text-[10px] shrink-0 font-medium text-emerald-600 dark:text-emerald-400"
                  >{{ sourceBadge(node.id) }}</span>
                  <span v-if="warnings.has(node.id)" class="shrink-0 text-rose-600 text-[11px]">{{en?'Check':'需核对'}}</span>
                  <span v-else-if="nodeById.get(node.id)?.clarification?.status==='pending'" class="shrink-0 text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950 rounded-md px-1 text-[10px]">{{en?'Question':'待确认'}}</span>
                  <span v-else-if="nodeById.get(node.id)?.clarification?.status==='answered'" class="shrink-0 text-emerald-600 text-[10px]">{{en?'Answered':'已确认'}}</span>
                  <span v-else-if="!node.checked" class="shrink-0 text-[10px]">{{en?'Optional':'可选'}}</span>
                  <span v-if="score(node.id)!==null" class="text-[11px] font-medium tabular-nums text-emerald-600 shrink-0">{{ score(node.id) }}/100</span>
                </div>
                <div
                  class="text-[10.5px] text-[var(--text-muted)] truncate leading-tight mt-0.5"
                  :title="node.prompt || node.note"
                >
                  {{ node.prompt || node.note || t('canvas.emptyPromptHint') }}
                </div>
              </template>
            </div>

            <!-- Right-edge collapse/expand pill (when node has children) -->
            <button
              v-if="node.hasChildren"
              type="button"
              :class="node.left ? '-left-2.5':'-right-2.5'" class="absolute top-1/2 -translate-y-1/2 z-10 h-5 min-w-[20px] px-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[10px] font-mono text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)] flex items-center justify-center shadow-sm"
              :title="node.expanded ? '收起子分支' : '展开子分支'"
              @click.stop="toggleBranch(node.id)"
            >
              {{ node.expanded ? '−' : node.childCount }}
            </button>

            <!-- Zero-gap hover bridge + always-visible toolbar on selected node -->
            <div
              v-if="!linkingFromId && cardId!==node.id" class="absolute bottom-full right-0 pb-1.5 z-30 transition-opacity"
              :class="
                expandingNodeId === node.id || selectedNodeId === node.id
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
              "
              @click.stop
            >
              <div class="flex items-center gap-0.5 px-1 py-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-md">
                <button
                  type="button"
                  class="h-5 px-1.5 rounded text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] flex items-center gap-0.5 whitespace-nowrap"
                  :title="en?'Edit prompt':'编辑提示词'" @click="inspect(node.id)"
                >
                  <ListChecks class="w-3 h-3" />
                  {{ en?'Prompt':'提示词' }}
                </button>
                <button
                  type="button"
                  :disabled="busy || protectedPath(activeSession.tree,node.id)"
                  class="h-5 px-1.5 rounded text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 flex items-center gap-0.5 whitespace-nowrap"
                  :title="en?'Suggest child nodes':'细分为子节点'"
                  @click="splitNode(node.id)"
                >
                  <Loader2
                    v-if="expandingNodeId === node.id"
                    class="w-3 h-3 animate-spin"
                  />
                  <Sparkles v-else class="w-3 h-3" />
                  <span>{{ t('canvas.expandBtn') }}</span>
                </button>

                <button
                  type="button"
                  class="h-5 px-1.5 rounded text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center gap-0.5 whitespace-nowrap"
                  :title="t('canvas.linkTitle')"
                  @click="startLinking(node.id)"
                >
                  <Link2 class="w-3 h-3" />
                  <span>{{ t('canvas.linkBtn') }}</span>
                </button>

                <button
                  type="button"
                  class="h-5 w-5 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  title="手动添加子项 (Tab)"
                  @click="openAddDialog(node.id)"
                >
                  <Plus class="w-3 h-3" />
                </button>

                <button
                  type="button"
                  class="h-5 w-5 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-subtle)]"
                  title="删除节点 (Delete)"
                  @click="deleteNode(node.id)"
                >
                  <Trash2 class="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-if="!linkingFromId && !isDecomposing" data-node-interactive="true" class="absolute top-[68px] left-4 z-20 flex flex-wrap gap-2 text-xs">
        <button data-testid="map-layout" class="map-chip" @click="toggleLayout">{{mapMode?(en?'Mind map':'思维导图'):(en?'Tree':'层级树')}} ⇄</button>
        <button class="map-chip inline-flex gap-1.5 items-center" data-testid="impact-toggle" :aria-pressed="impactEnabled" :title="en?'Extra API call on edits or additions. Sends selected, unlocked fragments.':'修改或新增后额外调用 API，发送勾选、未锁定的节点片段。'" @click="impact.toggle"><span class="size-2 rounded-full" :class="impactEnabled?'bg-emerald-500':'bg-zinc-400'"/>{{en?'Auto check':'自动检查关联'}} · {{impactEnabled?(en?'On':'开'):(en?'Off':'关')}}</button>
        <button v-if="questions.length" data-testid="map-questions" class="map-chip text-amber-700 dark:text-amber-300" @click="nextQuestion">{{en?'Questions':'待确认'}} · {{questions.length}}</button>
        <button v-if="issues.length" class="map-chip text-rose-600" @click="goTo(issues[0].from.id)">{{en?'Check links':'关系待核对'}} · {{issues.length}}</button>
      </div>
      <div v-if="impactState!=='idle' && !linkingFromId && !isDecomposing" class="absolute left-4 top-[112px] z-30 flex gap-2 items-center text-xs map-chip max-w-[90%]" data-node-interactive="true" data-testid="impact-status" aria-live="polite" :title="impactDetail">
        <template v-if="impactState==='checking'"><Loader2 class="size-4 animate-spin"/>{{en?'Checking related nodes…':'正在检查关联…'}}</template>
        <button v-else-if="impactState==='ready'" class="text-emerald-700 dark:text-emerald-300 font-semibold" data-testid="impact-review" :disabled="busy" @click="reviewImpact">{{en?'Review suggestions':'查看关联建议'}} · {{impacts.length}} → <span class="font-normal">{{impactTargets.size}} {{en?'nodes':'个节点'}}</span></button>
        <button v-else-if="impactState==='failed'" class="text-rose-600" data-testid="impact-retry" @click="impact.retry">{{en?'Check failed · Retry':'关联检查失败 · 重试'}}</button>
        <span v-else>{{en?'No changes suggested':'暂无关联建议'}} · {{impactDetail}}</span>
        <button data-testid="impact-dismiss" :aria-label="en?'Dismiss':'关闭关联检查'" @click="impact.reset"><X class="size-4"/></button>
      </div>
      <MapCard v-if="card && position && !linkingFromId && !previewTree.length" :key="card.id" :node="card" :issues="issues" :busy="busy" :style="cardStyle"
        @check-impact="impact.inspect(card.id)" @close="cardId=null" @inspect="inspect(card.id)" @connect="startLinking(card.id)" @go="goTo"
        @ask="text=>propose(text,card!.id)" @expand="splitNode(card.id)"
        @recommend="propose(en?'Recommend a single choice for the pending question.':'推荐一个选项，写入本段建议稿。',card.id,true)" />
      <div v-if="pending" data-node-interactive="true" class="absolute top-4 z-40 right-3 map-chip flex gap-2 items-center text-xs"><Loader2 class="animate-spin size-4"/>{{en?'Preparing suggestions':'正在整理建议'}}<button data-testid="map-stop" @click="cancel">{{en?'Stop':'停止'}}</button></div>
      <dialog v-if="changes.length" ref="reviewDialog" data-node-interactive="true" class="map-review" data-testid="map-review" @keydown.stop @wheel.stop @cancel.prevent="cancel">
        <div class="flex items-center gap-2"><h2 class="font-semibold text-base flex-1">{{reviewed.length?(en?'Related nodes':'关联建议'):scope?nodeById.get(scope)?.label:(en?'Whole map':'整张导图')}} · {{en?'Review changes':'确认修改'}}</h2><button @click="cancel"><X class="size-4"/></button></div>
        <p v-if="reviewed.length" class="my-2 text-xs text-[var(--text-secondary)]">{{en?'The original change is saved. Only checked suggestions will be applied.':'原节点已保存。只会应用勾选的关联建议，放弃不会撤销原修改。'}}</p>
        <p v-else class="my-2 text-xs text-[var(--text-secondary)]">{{en?'Only selected edits will be applied. Omitted branches stay on the map.':'仅应用勾选的建议。取消勾选分支会保留原节点和连线。'}}</p>
        <label v-for="(c,i) in changes" :key="i" class="flex gap-3 items-start py-3 cursor-pointer border-t border-[var(--border-hairline)]">
          <input v-model="chosen" type="checkbox" :value="i" class="accent-emerald-700 mt-1" data-testid="map-pick"/>
          <span class="flex-1 min-w-0">
            <b>{{en?c.kind:({answer:'建议回答',edit:'修改',add:'新增',omit:'取消勾选',question:'追问',link:'连线'})[c.kind]}} · {{nodeById.get(c.id)?.label || rootTitle}}</b>
            <span v-if="reviewed[i]" class="block my-1 text-amber-700 dark:text-amber-300" data-testid="impact-reason"><template v-if="c.kind==='edit'">{{en?'Based on ':'依据「'}}{{reviewed[i].evidence || nodeById.get(reviewed[i].sourceId)?.label}}{{en?' · ':'」 · '}}</template>{{reviewed[i].reason}}</span>
            <span v-if="c.kind==='edit'||c.kind==='answer'" class="block text-[var(--text-secondary)] line-through">{{nodeById.get(c.id)?.prompt}}</span>
            <span v-if="c.kind==='add'" class="block font-medium">{{c.label}}</span>
            <span v-if="c.kind==='edit'||c.kind==='add'||c.kind==='answer'" class="block whitespace-pre-wrap text-emerald-700 dark:text-emerald-300">{{c.prompt}}</span>
            <span v-if="c.kind==='link'"> {{relationTitle(c.type)}} {{c.type==='sync'||c.type==='conflict'?'↔':'→'}} {{nodeById.get(c.to)?.label}} · {{c.label}}</span>
            <span v-if="c.kind==='question'" class="block">{{c.clarification.question}} {{c.clarification.options.join(' / ')}}<small class="block text-[var(--text-secondary)]">{{en?'Accept to open this question. No answer will be selected.':'采用后打开问题，由你选择答案。'}}</small></span>
          </span>
        </label>
        <div class="sticky bottom-0 bg-[var(--bg-surface)] flex justify-end gap-3 py-3">
          <button data-testid="map-discard" @click="cancel">{{en?'Discard':'放弃'}}</button>
          <button data-testid="map-apply" class="px-4 py-2 rounded-lg text-white bg-emerald-700 disabled:opacity-40" :disabled="!chosen.length" @click="acceptChanges">{{en?'Apply':'采用所选'}} · {{chosen.length}}</button>
        </div>
      </dialog>

      <!-- Inline add-node quick modal -->
      <div
        v-if="addingParentId !== undefined"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-30 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-lg p-2.5 flex items-center gap-2"
      >
        <input
          ref="addInputRef" data-testid="map-add-input"
          v-model="newNodeText"
          type="text"
          :placeholder="addingParentId === null ? t('canvas.addModulePlaceholder') : t('canvas.addChildPlaceholder')"
          class="flex-1 h-7 px-2 bg-transparent text-xs text-[var(--text-primary)] focus:outline-none"
          @keydown.enter.prevent="commitAddNode"
          @keydown.esc.prevent="addingParentId = undefined"
        />
        <button
          type="button"
          class="h-7 px-2.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] text-xs"
          @click="commitAddNode"
        >
          {{ t('canvas.add') }}
        </button>
      </div>

      <!-- Responsive Bottom Dock (never overlaps even when wide A/B drawer is open) -->
      <div
        data-node-interactive="true"
        class="absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none"
      >
        <!-- Left: Zoom, Undo/Redo, Search, Expand/Collapse & Relations -->
        <div
          class="pointer-events-auto max-w-full overflow-x-auto flex items-center gap-0.5 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm shadow-sm text-xs text-[var(--text-secondary)] shrink-0"
        >
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.zoomOut')"
            @click="adjustZoom(-0.1)"
          >
            <Minus class="w-3.5 h-3.5" />
          </button>
          <span class="px-1 font-mono text-[11px] tabular-nums">
            {{ Math.round(scale * 100) }}%
          </span>
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.zoomIn')"
            @click="adjustZoom(0.1)"
          >
            <Plus class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.fitView')"
            @click="fitToView"
          >
            <Maximize2 class="w-3.5 h-3.5" />
          </button>
          <span class="w-px h-4 bg-[var(--border-hairline)] mx-0.5" />
          <button
            type="button"
            :disabled="!canUndo"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] disabled:opacity-30 flex items-center justify-center"
            data-testid="map-undo" :title="t('canvas.undo')"
            @click="undo"
          >
            <Undo2 class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            :disabled="!canRedo"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] disabled:opacity-30 flex items-center justify-center"
            :title="t('canvas.redo')"
            @click="redo"
          >
            <Redo2 class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.searchNodes')"
            @click="openNodeSearch"
          >
            <Search class="w-3.5 h-3.5" />
          </button>
          <span class="w-px h-4 bg-[var(--border-hairline)] mx-0.5" />
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.expandAll')"
            @click="setAllExpanded(true); nextTick(fitToView)"
          >
            <ChevronsUpDown class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.collapseAll')"
            @click="setAllExpanded(false); nextTick(fitToView)"
          >
            <ChevronsDownUp class="w-3.5 h-3.5" />
          </button>
          <span class="w-px h-4 bg-[var(--border-hairline)] mx-0.5" />
          <button
            type="button"
            class="h-7 px-2 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center gap-1 text-[11px] whitespace-nowrap"
            :class="relationViewMode === 'hidden' ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'"
            :title="t('canvas.relationsToggleTitle')"
            @click="cycleRelationView"
          >
            <Link2 class="w-3 h-3" />
            <span>
              {{
                relationViewMode === 'all'
                  ? t('canvas.relationsAll', { count: activeSession.relations.length })
                  : relationViewMode === 'selected'
                    ? t('canvas.relationsSelected')
                    : t('canvas.relationsHidden')
              }}
            </span>
          </button>
        </div>

        <button v-if="activeSession.project" class="pointer-events-auto hidden lg:flex gap-2 items-center text-xs bg-[var(--bg-surface)] rounded-xl border border-[var(--border-hairline)] px-3 h-9" @click="openNodeSearch">
          <Search class="size-3.5"/>{{ locale === 'zh' ? '搜索功能或文件' : 'Find feature or file' }}
        </button>
        <div v-else-if="activeSession.scenario!=='project'"
          class="pointer-events-auto flex items-center gap-1.5 pl-3 pr-1.5 h-9 flex-1 min-w-[240px] max-w-[360px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm shadow-sm focus-within:border-[var(--border-strong)]"
        >
          <input
            data-testid="map-global" v-model="refineInput"
            type="text"
            :placeholder="en?'Ask AI to revise the whole map…':'告诉 AI 怎么改整张导图…'"
            class="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            @keydown.enter.prevent="submitRefine"
          />
          <button
            type="button"
            data-testid="map-global-send" :disabled="!refineInput.trim() || busy"
            class="h-6 w-6 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] disabled:opacity-25 flex items-center justify-center shrink-0"
            @click="submitRefine"
          >
            <ArrowUp class="w-3.5 h-3.5" />
          </button>
        </div>

        <!-- Right: Primary Generate Prompt CTA -->
        <div class="pointer-events-auto flex items-center gap-2 shrink-0 ml-auto">
          <button class="map-chip text-xs" :disabled="!treeCounts.checked" @click="copyFinalPrompt">{{en?'Copy':'复制'}}</button>
          <button
            type="button"
            data-testid="preview" :disabled="treeCounts.checked === 0"
            class="h-9 px-4 rounded-xl bg-[var(--text-primary)] text-[var(--bg-surface)] hover:opacity-90 disabled:opacity-35 shadow-[0_4px_16px_rgba(0,0,0,0.14)] text-xs font-medium flex items-center gap-2 transition-opacity whitespace-nowrap"
            @click="emit('generate-prompt')"
          >
            <Sparkles class="w-3.5 h-3.5 text-emerald-400" />
            <span>{{ en?'Preview':'预览成稿' }}</span>
            <span class="px-1.5 py-0.5 rounded-md bg-white/15 text-[10.5px] tabular-nums">
              {{ t('canvas.checkedCount', { count: treeCounts.checked }) }}
            </span>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
<style scoped>
.map-chip{background:var(--bg-surface);padding:8px 12px;border:1px solid var(--border-hairline);border-radius:10px;box-shadow:0 2px 10px #13182008;cursor:pointer}
.map-chip:hover{border-color:var(--border-strong)}
.map-review{margin:auto;width:min(92vw,540px);max-height:78vh;overflow:auto;padding:20px 20px 0;background:var(--bg-surface);color:var(--text-primary);border:1px solid var(--border-strong);border-radius:16px;cursor:default;overflow-wrap:anywhere;font-size:13px;user-select:text}
.map-review::backdrop{background:#13182042}
</style>
