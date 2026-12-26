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
import { allNodes, nodePath, getRelationLabel, type RelationType } from '@promptree/core';
import ProjectBar from './ProjectBar.vue';
import { useSession } from '@/composables/useSession';
import { useVoiceInput } from '@/composables/useVoiceInput';
import {
  computeHorizontalTreeLayout,
  computeRelationArcs,
  type PositionedNode,
} from '@/utils/treeLayout';

const emit = defineEmits<{
  (e: 'generate-prompt'): void;
  (e: 'inspect-node', nodeId: string): void;
  (e: 'need-api-key'): void;
  (e: 'open-workbench'): void;
  (e: 'open-workspace'): void;
}>();

const {
  activeSession,
  savedTemplates,
  selectedNodeId,
  treeCounts,
  isDecomposing, previewTree,
  expandingNodeId,
  isComposing,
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
  refineTreeWithAi,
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
  const state = taskById.value.get(id)?.sourceState;
  return state && (locale.value === 'zh' ? {new:'新增', changed:'变更',missing:'可能移除',review:'待核对'} : {new:'New',changed:'Changed',missing:'Missing?',review:'Review'})[state];
}
const taskById = computed(() => new Map(allNodes(activeSession.value.tree).map(n => [n.id, n])));
const acceptedCount = computed(() => [...taskById.value.values()].filter(n => n.checked && n.status === 'accepted').length);
const taskLabels = computed(() => locale.value === 'zh'
  ? { running: '执行中', blocked: '受阻', review: '待验收', accepted: '已验收', todo: '待办', excluded: '已排除', undecided: '待定' }
  : { running: 'Running', blocked: 'Blocked', review: 'Review', accepted: 'Accepted', todo: 'To do', excluded: 'Excluded', undecided: 'Undecided' }
);

function taskBadge(id: string) {
  const node = taskById.value.get(id);
  if (node?.decision === 'undecided' || node?.decision === 'excluded') return taskLabels.value[node.decision];
  return node?.status && node.status !== 'todo' ? taskLabels.value[node.status] : '';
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
const editInputRef = ref<HTMLInputElement | null>(null);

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
const layout = computed(() =>
  computeHorizontalTreeLayout(rootTitle.value, displayedTree.value)
);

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
  linkingFromId.value = nodeId;
  linkingLabel.value = '';
  if (relationViewMode.value === 'hidden') relationViewMode.value = 'all';
}

function cancelLinking() {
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

watch(() => activeSession.value.id, () => { closeNodeSearch(); nextTick(fitToView); });

onMounted(async () => {
  window.addEventListener('keydown', handleCanvasKeydown);
  if (viewportRef.value && typeof ResizeObserver !== 'undefined') {
    lastViewportWidth = viewportRef.value.clientWidth;
    resizeObserver = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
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
  decomposeIdea();
}

function pickInspiration(text: string) {
  activeSession.value.rawInput = text;
  triggerDecompose();
}

function handleHeroKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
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
      addRelation(linkingFromId.value, node.id, linkingType.value, linkingLabel.value);
    }
    cancelLinking();
    return;
  }
  if (activeSession.value.project && node.hasChildren && !node.expanded) toggleBranch(node.id);
  selectNode(node.id);
  emit('inspect-node', node.id);
}

async function startEditNode(node: PositionedNode) {
  if (node.isRoot) return;
  editingNodeId.value = node.id;
  editText.value = node.label;
  await nextTick();
  editInputRef.value?.focus();
  editInputRef.value?.select();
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
  }
  addingParentId.value = undefined;
  newNodeText.value = '';
}

async function submitRefine() {
  const text = refineInput.value.trim();
  if (!text || isDecomposing.value) return;
  refineInput.value = '';
  await refineTreeWithAi(text);
  await nextTick();
  fitToView();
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
      class="h-full w-full flex flex-col items-center justify-center px-6"
    >
      <div class="w-full max-w-lg space-y-5">
        <h1 class="text-center text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          {{ t('canvas.heroTitle') }}
        </h1>

        <div
          class="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_4px_24px_rgba(0,0,0,0.04)] p-2 flex items-center gap-2 focus-within:border-[var(--border-strong)] transition-colors"
        >
          <input
            v-model="activeSession.rawInput"
            type="text"
            :placeholder="t('canvas.heroPlaceholder')"
            class="min-w-0 flex-1 h-10 px-3 bg-transparent text-[14.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            @keydown="handleHeroKeydown"
          />

          <button
            v-if="voiceSupported"
            type="button"
            class="h-9 w-9 rounded-xl flex items-center justify-center transition-colors shrink-0"
            :class="
              isListening
                ? 'bg-rose-50 text-rose-600'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
            "
            :title="t('canvas.voice')"
            @click="toggleListening"
          >
            <MicOff v-if="isListening" class="w-4 h-4" />
            <Mic v-else class="w-4 h-4" />
          </button>

          <button
            type="button"
            :disabled="!activeSession.rawInput.trim()"
            class="h-10 px-4 rounded-xl bg-[var(--text-primary)] text-[var(--bg-surface)] hover:opacity-90 disabled:opacity-30 text-xs font-medium flex items-center gap-1.5 shrink-0 transition-opacity"
            @click="triggerDecompose"
          >
            <span>{{ t('canvas.generateTree') }}</span>
            <ArrowRight class="w-3.5 h-3.5" />
          </button>
        </div>

        <div v-if="!hasValidModelConfig()" class="flex items-center justify-center">
          <button
            type="button"
            class="px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-[11.5px] text-amber-800 hover:bg-amber-100 transition-colors"
            @click="emit('need-api-key')"
          >
            {{ t('canvas.missingApiBanner') }}
          </button>
        </div>

        <p v-if="errorMessage" class="text-center text-xs text-rose-600">
          {{ errorMessage }}
        </p>

        <!-- Quick examples + user saved templates -->
        <div class="flex items-center justify-center gap-2 flex-wrap">
          <button
            type="button"
            class="px-3 py-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            @click="emit('open-workspace')"
          >
            {{ locale === 'zh' ? '从已有项目建树' : 'Map an existing project' }}
          </button>
          <button
            v-for="item in INSPIRATIONS"
            :key="item.label"
            type="button"
            class="px-3 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            @click="pickInspiration(item.text)"
          >
            {{ item.label }}
          </button>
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
      <div v-else
        data-node-interactive="true"
        class="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm shadow-[0_2px_12px_rgba(0,0,0,0.04)] max-w-[520px] w-[calc(100%-24px)]"
      >
        <input
          v-model="activeSession.rawInput"
          type="text"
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
          {{ t('canvas.linkingPrefix', { name: linkingFromLabel }) }}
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
            @click="linkingType = rt"
          >
            {{ getRelationLabel(rt) }}
          </button>
        </div>

        <input
          v-model="linkingLabel"
          type="text"
          :placeholder="t('canvas.linkingLabelPlaceholder')"
          class="h-6 w-28 px-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] text-[var(--text-primary)] focus:outline-none"
        />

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
            :stroke="edge.active ? 'var(--tree-edge-active)' : 'var(--tree-edge-muted)'"
            :stroke-width="edge.active ? 1.75 : 1.25"
            :stroke-dasharray="edge.active ? undefined : '4 4'"
            stroke-linecap="round"
          />

          <!-- Cross-node relation arcs -->
          <path
            v-for="rel in visibleRelationArcs"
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
        <div
          v-for="rel in visibleRelationArcs"
          :key="`badge-${rel.id}`"
          data-node-interactive="true"
          class="group/rel absolute -translate-x-1/2 -translate-y-1/2 z-10 px-1.5 py-0.5 rounded-full border text-[10px] leading-none flex items-center gap-1 whitespace-nowrap shadow-sm transition-opacity"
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
          <span class="font-medium">{{ getRelationLabel(rel.type) }}</span>
          <span v-if="rel.label" class="opacity-80">· {{ rel.label }}</span>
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
            <button type="button" class="min-w-0 text-left" @click.stop="emit('open-workbench')">
              <span class="block text-[13.5px] font-semibold truncate">{{ node.label }}</span>
              <span class="block text-[10px] tabular-nums truncate">
                <template v-if="activeSession.project">{{ taskById.size }} {{ locale === 'zh' ? '个节点' : 'nodes' }}</template>
                <template v-else>{{ taskLabels.accepted }} {{ acceptedCount }}/{{ treeCounts.checked }}</template>
              </span>
            </button>
            <button
              type="button"
              class="w-5 h-5 rounded-md bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition-colors"
              title="新增一级模块"
              @click.stop="openAddDialog(null)"
            >
              <Plus class="w-3.5 h-3.5" />
            </button>
          </div>

          <!-- MODULE / FEATURE NODE CARD -->
          <div
            v-else
            :inert="previewTree.length > 0"
            draggable="true"
            class="relative w-full h-full rounded-xl border px-3 py-1.5 flex items-center gap-2.5 cursor-pointer transition-all"
            :class="[
              node.checked
                ? 'bg-[var(--bg-surface)] border-[var(--text-primary)] shadow-[0_2px_8px_rgba(0,0,0,0.05)]'
                : 'bg-[var(--bg-surface)]/75 border-[var(--border-hairline)] opacity-60 hover:opacity-95 hover:border-[var(--border-strong)]',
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
                ref="editInputRef"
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
                  <LockKeyhole v-if="taskById.get(node.id)?.decision === 'locked'" class="w-3 h-3 shrink-0 text-[var(--text-secondary)]" />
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
                    v-if="taskById.get(node.id)?.sourceState" class="text-[10px] shrink-0 font-medium text-emerald-600 dark:text-emerald-400"
                  >{{ sourceBadge(node.id) }}</span>
                  <span
                    v-else-if="taskBadge(node.id)"
                    class="shrink-0 text-[10px] font-medium"
                    :class="taskById.get(node.id)?.status === 'blocked' || taskById.get(node.id)?.status === 'review'
                      ? 'text-amber-800 dark:text-amber-300' : 'text-[var(--text-secondary)]'"
                  >{{ taskBadge(node.id) }}</span>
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
              class="absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 h-5 min-w-[20px] px-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[10px] font-mono text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)] flex items-center justify-center shadow-sm"
              :title="node.expanded ? '收起子分支' : '展开子分支'"
              @click.stop="toggleBranch(node.id)"
            >
              {{ node.expanded ? '−' : node.childCount }}
            </button>

            <!-- Zero-gap hover bridge + always-visible toolbar on selected node -->
            <div
              class="absolute bottom-full right-0 pb-1.5 z-30 transition-opacity"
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
                  :title="locale === 'zh' ? '任务工作台' : 'Task workbench'"
                  @click="selectNode(node.id); emit('open-workbench')"
                >
                  <ListChecks class="w-3 h-3" />
                  {{ locale === 'zh' ? '任务' : 'Task' }}
                </button>
                <button
                  type="button"
                  :disabled="Boolean(expandingNodeId)"
                  class="h-5 px-1.5 rounded text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 flex items-center gap-0.5 whitespace-nowrap"
                  title="AI 继续向右细分出子功能"
                  @click="expandNodeWithAi(node.id)"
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

      <!-- Inline add-node quick modal -->
      <div
        v-if="addingParentId !== undefined"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-30 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-lg p-2.5 flex items-center gap-2"
      >
        <input
          ref="addInputRef"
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
          class="pointer-events-auto flex items-center gap-0.5 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm shadow-sm text-xs text-[var(--text-secondary)] shrink-0"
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
            :title="t('canvas.undo')"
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
        <div v-else
          class="pointer-events-auto hidden md:flex items-center gap-1.5 pl-3 pr-1.5 h-9 flex-1 min-w-[240px] max-w-[360px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm shadow-sm focus-within:border-[var(--border-strong)]"
        >
          <input
            v-model="refineInput"
            type="text"
            :placeholder="t('canvas.refinePlaceholder')"
            class="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            @keydown.enter.prevent="submitRefine"
          />
          <button
            type="button"
            :disabled="!refineInput.trim() || isDecomposing"
            class="h-6 w-6 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] disabled:opacity-25 flex items-center justify-center shrink-0"
            @click="submitRefine"
          >
            <ArrowUp class="w-3.5 h-3.5" />
          </button>
        </div>

        <!-- Right: Primary Generate Prompt CTA -->
        <div class="pointer-events-auto flex items-center gap-2 shrink-0 ml-auto">
          <button
            type="button"
            :disabled="treeCounts.checked === 0 || isComposing"
            class="h-9 px-4 rounded-xl bg-[var(--text-primary)] text-[var(--bg-surface)] hover:opacity-90 disabled:opacity-35 shadow-[0_4px_16px_rgba(0,0,0,0.14)] text-xs font-medium flex items-center gap-2 transition-opacity whitespace-nowrap"
            @click="emit('generate-prompt')"
          >
            <Loader2 v-if="isComposing" class="w-3.5 h-3.5 animate-spin" />
            <Sparkles v-else class="w-3.5 h-3.5 text-emerald-400" />
            <span>{{ isComposing ? t('canvas.generatingPrompt') : t('canvas.generatePrompt') }}</span>
            <span class="px-1.5 py-0.5 rounded-md bg-white/15 text-[10.5px] tabular-nums">
              {{ t('canvas.checkedCount', { count: treeCounts.checked }) }}
            </span>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
