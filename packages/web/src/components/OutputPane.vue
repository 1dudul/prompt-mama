<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  ArrowUp,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FolderSymlink,
  GitBranchPlus,
  Link2,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-vue-next';
import {
  computeLineDiff, protectedPath,
  findNodePath,
  getRelationLabel,
  listExportAdapters,
  type ExportFormat,
} from '@promptree/core';
import FeatureEditor from './FeatureEditor.vue';
import { useSession } from '@/composables/useSession';
import { useWorkspace } from '@/composables/useWorkspace';
import { useI18n } from '@/composables/useI18n';
import { renderSafeMarkdown } from '@/utils/markdown';

const props = defineProps<{
  preferredTab?: 'node' | 'total';
}>();

defineEmits<{
  (e: 'close'): void;
}>();

const {
  activeSession,
  selectedNodeInfo,
  variableValues,
  detectedVariables,
  currentPrompt, resolvedFinalPrompt,
  treeCounts,
  expandingNodeId,
  enrichingNodeId,
  isComposing,
  finalPromptTokens,
  selectNode,
  toggleNodeCheck,
  updateNodePrompt,
  deleteRelation,
  expandNodeWithAi,
  enrichNodePromptWithAi,
  copyNodePrompt,
  switchVersion,
  instantAssemblePrompt,
  composePrompt,
  exportFormattedPrompt,
  saveCurrentAsTemplate,
  copyFinalPrompt,
} = useSession();

const { workspace } = useWorkspace();
const { t, locale } = useI18n();

const activeTab = ref<'node' | 'total'>(props.preferredTab ?? 'node');
const totalSubMode = ref<'preview' | 'edit' | 'diff'>('preview');
const diffBaseId = ref<string>('__prev__');
const exportMenuOpen = ref(false);
const exportAdapters = computed(() => listExportAdapters());
const nodeRefineInput = ref('');
const justCopied = ref(false);
const justCopiedNode = ref(false);

function handleExport(format: ExportFormat) {
  exportMenuOpen.value = false;
  exportFormattedPrompt(format);
}

const diffBaseText = computed(() => {
  const s = activeSession.value;
  if (diffBaseId.value === '__raw__') return s.rawInput;
  if (diffBaseId.value === '__prev__') {
    const idx = s.versions.findIndex((v) => v.id === s.activeVersionId);
    if (idx > 0) return s.versions[idx - 1].content;
    return s.rawInput;
  }
  return s.versions.find((v) => v.id === diffBaseId.value)?.content ?? s.rawInput;
});

const diffResult = computed(() =>
  computeLineDiff(diffBaseText.value, currentPrompt.value)
);

const selectedNodeRelations = computed(() => {
  if (!selectedNodeInfo.value) return [];
  const nodeId = selectedNodeInfo.value.node.id;
  return (activeSession.value.relations ?? [])
    .filter((r) => r.fromId === nodeId || r.toId === nodeId)
    .map((r) => {
      const isOutgoing = r.fromId === nodeId;
      const peerId = isOutgoing ? r.toId : r.fromId;
      const peerLabel =
        findNodePath(activeSession.value.tree, peerId)?.node.label ?? 'Unknown';
      return {
        ...r,
        isOutgoing,
        peerId,
        peerLabel,
      };
    });
});

async function submitNodeRefine() {
  if (!selectedNodeInfo.value || !nodeRefineInput.value.trim()) return;
  const text = nodeRefineInput.value.trim();
  nodeRefineInput.value = '';
  await enrichNodePromptWithAi(selectedNodeInfo.value.node.id, text);
}

watch(() => selectedNodeInfo.value?.node.id, id => { if (id && activeSession.value.project) activeTab.value = 'node'; });

watch(
  () => props.preferredTab,
  (tab) => {
    if (tab) activeTab.value = tab;
  }
);

const readOnly = computed(() => !!selectedNodeInfo.value &&
  protectedPath(activeSession.value.tree, selectedNodeInfo.value.node.id));
const editablePrompt = computed({
  get: () => currentPrompt.value,
  set: (content: string) => {
    activeSession.value.finalPrompt = content;
    activeSession.value.treeDirty = false;
  },
});
const previewHtml = computed(() =>
  renderSafeMarkdown(resolvedFinalPrompt.value)
);

async function handleCopyTotal(withWorkspaceHint = false) {
  await copyFinalPrompt(withWorkspaceHint);
  justCopied.value = true;
  setTimeout(() => {
    justCopied.value = false;
  }, 1500);
}

async function handleCopyNode() {
  if (!selectedNodeInfo.value) return;
  await copyNodePrompt(selectedNodeInfo.value.node.id);
  justCopiedNode.value = true;
  setTimeout(() => {
    justCopiedNode.value = false;
  }, 1500);
}
</script>

<template>
  <div class="h-full min-h-0 overflow-hidden flex flex-col bg-[var(--bg-surface)] min-w-0">
    <!-- Minimal 2-Tab Header -->
    <div
      class="h-11 px-5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0"
    >
      <div class="flex items-center gap-5 text-xs">
        <button
          type="button"
          class="h-11 border-b-2 transition-colors"
          :class="
            activeTab === 'node'
              ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-medium'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          "
          @click="activeTab = 'node'"
        >
          {{ activeSession.project ? (locale === 'zh' ? '修改功能' : 'Edit feature') : t('drawer.tabNode') }}
        </button>

        <button
          type="button"
          class="h-11 border-b-2 transition-colors"
          :class="
            activeTab === 'total'
              ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-medium'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          "
          @click="activeTab = 'total'"
        >
          {{ t('drawer.tabTotal') }}
        </button>
      </div>

      <button
        type="button"
        class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="t('drawer.close')"
        @click="$emit('close')"
      >
        <X class="w-3.5 h-3.5" />
      </button>
    </div>

    <!-- TAB 1: Selected Module / Node Dedicated Prompt -->
    <div v-if="activeTab === 'node'" class="flex-1 min-h-0 flex flex-col overflow-hidden">
      <template v-if="selectedNodeInfo">
        <div class="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-1 text-[11px] text-[var(--text-muted)] flex-wrap">
                <template v-for="(seg, i) in selectedNodeInfo.path" :key="i">
                  <ChevronRight v-if="i > 0" class="w-3 h-3 shrink-0" />
                  <span>{{ seg }}</span>
                </template>
              </div>
              <h3 class="mt-1 text-[15px] font-semibold text-[var(--text-primary)]">
                {{ selectedNodeInfo.node.label }}
              </h3>
            </div>

            <label class="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer shrink-0 pt-1">
              <input
                type="checkbox"
                :disabled="readOnly" :checked="selectedNodeInfo.node.checked"
                class="rounded accent-[var(--text-primary)]"
                @change="toggleNodeCheck(selectedNodeInfo.node.id)"
              />
              <span>{{ t('drawer.enableNode') }}</span>
            </label>
          </div>

          <FeatureEditor v-if="activeSession.project" :key="selectedNodeInfo.node.id" :node="selectedNodeInfo.node" :locked="readOnly" />

          <component :is="activeSession.project ? 'details' : 'div'" class="space-y-2">
          <summary v-if="activeSession.project" class="text-xs cursor-pointer text-[var(--text-secondary)]">{{ locale === 'zh' ? '编辑节点提示词' : 'Edit module prompt' }}</summary>
          <div class="space-y-1.5">
            <div class="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
              <span>{{ t('drawer.nodePromptHint') }}</span>
              <Loader2
                v-if="enrichingNodeId === selectedNodeInfo.node.id"
                class="w-3.5 h-3.5 animate-spin text-emerald-600"
              />
            </div>

            <textarea
              :readonly="readOnly" :value="selectedNodeInfo.node.prompt"
              rows="7"
              :placeholder="t('drawer.nodePromptPlaceholder')"
              class="w-full p-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] focus:bg-[var(--bg-surface)] focus:border-[var(--border-strong)] text-[13px] leading-relaxed text-[var(--text-primary)] resize-y focus:outline-none transition-colors"
              @change="
                updateNodePrompt(
                  selectedNodeInfo.node.id,
                  ($event.target as HTMLTextAreaElement).value
                )
              "
            />
          </div>

          <div class="space-y-2.5">
            <div class="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                :disabled="readOnly || Boolean(enrichingNodeId)"
                class="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5 disabled:opacity-40 transition-colors"
                @click="enrichNodePromptWithAi(selectedNodeInfo.node.id)"
              >
                <Loader2
                  v-if="enrichingNodeId === selectedNodeInfo.node.id"
                  class="w-3.5 h-3.5 animate-spin text-emerald-600"
                />
                <Sparkles v-else class="w-3.5 h-3.5 text-emerald-600" />
                <span>{{ t('drawer.enrichNode') }}</span>
              </button>

              <button
                type="button"
                :disabled="readOnly || Boolean(expandingNodeId)"
                class="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5 disabled:opacity-40 transition-colors"
                @click="expandNodeWithAi(selectedNodeInfo.node.id)"
              >
                <Loader2
                  v-if="expandingNodeId === selectedNodeInfo.node.id"
                  class="w-3.5 h-3.5 animate-spin text-emerald-600"
                />
                <GitBranchPlus v-else class="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>{{ t('drawer.expandSubmodule') }}</span>
              </button>
            </div>

            <div
              class="flex items-center gap-1.5 pl-3 pr-1.5 h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] focus-within:border-[var(--border-strong)] focus-within:bg-[var(--bg-surface)] transition-colors"
            >
              <input
                v-model="nodeRefineInput"
                type="text"
                :placeholder="t('drawer.nodeRefinePlaceholder', { name: selectedNodeInfo.node.label })"
                class="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                @keydown.enter.prevent="submitNodeRefine"
              />
              <button
                type="button"
                :disabled="readOnly || !nodeRefineInput.trim() || Boolean(enrichingNodeId)"
                class="h-5 w-5 rounded bg-[var(--text-primary)] text-[var(--bg-surface)] disabled:opacity-25 flex items-center justify-center"
                @click="submitNodeRefine"
              >
                <ArrowUp class="w-3 h-3" />
              </button>
            </div>
          </div>

          </component>
          <div v-if="selectedNodeRelations.length > 0" class="pt-1 space-y-1.5">
            <div class="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
              <Link2 class="w-3 h-3" />
              <span>{{ t('drawer.nodeRelations', { count: selectedNodeRelations.length }) }}</span>
            </div>
            <div class="space-y-1">
              <div
                v-for="rel in selectedNodeRelations"
                :key="rel.id"
                class="px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 flex items-center justify-between gap-2 text-xs"
              >
                <button
                  type="button"
                  class="flex items-center gap-1.5 min-w-0 text-left hover:underline"
                  @click="selectNode(rel.peerId)"
                >
                  <span class="px-1.5 py-0.2 rounded bg-[var(--bg-subtle)] text-[10.5px] font-medium text-[var(--text-secondary)] shrink-0">
                    {{ rel.isOutgoing ? '→' : '←' }} {{ getRelationLabel(rel.type) }}
                  </span>
                  <span class="font-medium text-[var(--text-primary)] truncate">
                    {{ rel.peerLabel }}
                  </span>
                  <span v-if="rel.label" class="text-[11px] text-[var(--text-muted)] truncate">
                    · {{ rel.label }}
                  </span>
                </button>
                <button
                  type="button"
                  class="text-[var(--text-muted)] hover:text-rose-500 shrink-0"
                  @click="deleteRelation(rel.id)"
                >
                  <X class="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          <div v-if="selectedNodeInfo.node.children.length > 0" class="pt-2 space-y-2">
            <div class="text-[11.5px] font-medium text-[var(--text-muted)]">
              {{ t('drawer.childPrompts') }}
            </div>
            <div class="space-y-1.5">
              <button
                v-for="child in selectedNodeInfo.node.children"
                :key="child.id"
                type="button"
                class="w-full text-left p-2.5 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-canvas)]/60 hover:bg-[var(--bg-surface)] transition-colors space-y-1"
                @click="selectNode(child.id)"
              >
                <div class="flex items-center justify-between gap-2">
                  <span
                    class="text-xs font-medium"
                    :class="child.checked ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] line-through'"
                  >
                    {{ child.label }}
                  </span>
                  <ChevronRight class="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                </div>
                <p class="text-[11.5px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                  {{ child.prompt }}
                </p>
              </button>
            </div>
          </div>
        </div>

        <footer
          class="px-5 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between gap-2 shrink-0"
        >
          <button
            type="button"
            class="h-8 px-3.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] hover:opacity-90 text-xs font-medium flex items-center gap-1.5 transition-opacity"
            @click="handleCopyNode"
          >
            <Check v-if="justCopiedNode" class="w-3.5 h-3.5" />
            <Copy v-else class="w-3.5 h-3.5" />
            <span>{{ justCopiedNode ? t('drawer.copiedNode') : t('drawer.copyNodePrompt') }}</span>
          </button>

          <button
            type="button"
            :disabled="isComposing || treeCounts.checked === 0"
            class="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5 transition-colors"
            @click="activeTab = 'total'; composePrompt()"
          >
            <Sparkles class="w-3.5 h-3.5 text-emerald-600" />
            <span>{{ t('drawer.composeAll') }}</span>
          </button>
        </footer>
      </template>

      <div
        v-else
        class="flex-1 flex items-center justify-center p-8 text-xs text-[var(--text-muted)] text-center"
      >
        {{ t('drawer.emptyNodeHint') }}
      </div>
    </div>

    <!-- TAB 2: Full Combined Prompt -->
    <div v-else class="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div
        class="px-5 py-2 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 text-xs shrink-0"
      >
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="px-2 py-0.5 rounded text-[11.5px] transition-colors"
            :class="
              totalSubMode === 'preview'
                ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            "
            @click="totalSubMode = 'preview'"
          >
            {{ t('drawer.preview') }}
          </button>
          <button
            type="button"
            class="px-2 py-0.5 rounded text-[11.5px] transition-colors"
            :class="
              totalSubMode === 'edit'
                ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            "
            @click="totalSubMode = 'edit'"
          >
            {{ t('drawer.edit') }}
          </button>
          <button
            type="button"
            class="px-2 py-0.5 rounded text-[11.5px] transition-colors"
            :class="
              totalSubMode === 'diff'
                ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            "
            @click="totalSubMode = 'diff'"
          >
            {{ t('drawer.diff') }}
          </button>
        </div>

        <div class="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
          <button
            v-if="activeSession.tree.length > 0 && !isComposing"
            type="button"
            :disabled="treeCounts.checked === 0"
            class="h-6 px-2 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[var(--text-primary)] flex items-center gap-1 transition-colors"
            @click="instantAssemblePrompt()"
          >
            <RefreshCw class="w-3 h-3" />
            <span>{{ t('drawer.instantAssemble') }}</span>
          </button>

          <button
            v-if="activeSession.tree.length > 0 && !isComposing"
            type="button"
            :disabled="treeCounts.checked === 0"
            class="h-6 px-2 rounded-md bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--border-hairline)] flex items-center gap-1 transition-colors"
            @click="composePrompt()"
          >
            <Sparkles class="w-3 h-3 text-emerald-600" />
            <span>{{ t('drawer.aiPolish') }}</span>
          </button>

          <span v-if="isComposing" class="inline-flex items-center gap-1 text-emerald-600">
            <Loader2 class="w-3 h-3 animate-spin" />
            <span>{{ t('drawer.polishing') }}</span>
          </span>

          <span v-if="finalPromptTokens > 0">{{ finalPromptTokens }} tok</span>

          <select
            v-if="activeSession.versions.length > 1"
            :value="activeSession.activeVersionId"
            class="h-6 px-1.5 rounded bg-[var(--bg-subtle)] text-[11px] text-[var(--text-primary)] focus:outline-none max-w-[100px]"
            @change="switchVersion(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="ver in activeSession.versions" :key="ver.id" :value="ver.id">
              {{ ver.label }}
            </option>
          </select>
        </div>
      </div>

      <!-- Detected {{variable}} slots bar -->
      <div
        v-if="detectedVariables.length > 0 && totalSubMode !== 'diff'"
        class="px-5 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 flex items-center gap-2 flex-wrap shrink-0"
      >
        <span class="text-[11px] text-[var(--text-muted)] shrink-0">{{ t('drawer.varFill') }}</span>
        <div
          v-for="varName in detectedVariables"
          :key="varName"
          class="flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px]"
        >
          <span class="font-mono text-emerald-700 dark:text-emerald-400">{{ varName }}</span>
          <input
            v-model="variableValues[varName]"
            type="text"
            :placeholder="t('drawer.varPlaceholder', { name: varName })"
            class="w-24 bg-transparent text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        </div>
      </div>

      <!-- Mounted workspace injection toggle -->
      <div
        v-if="workspace && totalSubMode !== 'diff'"
        class="px-5 py-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50 flex items-center justify-between gap-2 text-[11px] shrink-0"
      >
        <span class="text-[var(--text-muted)] truncate">
          {{ t('drawer.mountedWorkspace') }}<span class="font-mono text-[var(--text-secondary)]">{{ workspace.name }}</span>
        </span>
        <label class="inline-flex items-center gap-1.5 text-[var(--text-secondary)] cursor-pointer shrink-0">
          <input
            v-model="activeSession.includeWorkspaceContext"
            type="checkbox"
            class="rounded accent-[var(--text-primary)]"
          />
          <span>{{ t('drawer.injectWorkspace') }}</span>
        </label>
      </div>

      <div v-if="totalSubMode === 'preview'" class="flex-1 overflow-y-auto px-5 py-4">
        <div
          v-if="currentPrompt"
          class="pm-prose max-w-[70ch]"
          v-html="previewHtml"
        />
        <div
          v-else
          class="h-full flex items-center justify-center text-xs text-[var(--text-muted)] text-center"
        >
          {{ t('drawer.emptyTotalHint') }}
        </div>
      </div>

      <textarea
        v-else-if="totalSubMode === 'edit'"
        v-model="editablePrompt"
        class="flex-1 w-full px-5 py-4 bg-transparent font-mono text-[13px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none focus:outline-none"
      />

      <!-- Diff View -->
      <div v-else class="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div
          class="px-5 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 flex items-center justify-between gap-2 text-[11.5px] shrink-0"
        >
          <div class="flex items-center gap-2">
            <span class="text-[var(--text-muted)]">{{ t('drawer.diffBase') }}</span>
            <select
              v-model="diffBaseId"
              class="h-6 px-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-primary)] focus:outline-none"
            >
              <option value="__prev__">{{ t('drawer.diffPrev') }}</option>
              <option value="__raw__">{{ t('drawer.diffRaw') }}</option>
              <option
                v-for="ver in activeSession.versions"
                :key="ver.id"
                :value="ver.id"
              >
                {{ ver.label }}
              </option>
            </select>
          </div>

          <div class="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            <span class="text-emerald-600 dark:text-emerald-400">+{{ diffResult.added }}</span>
            <span class="text-rose-600 dark:text-rose-400">-{{ diffResult.removed }}</span>
          </div>
        </div>

        <div class="flex-1 overflow-y-auto font-mono text-[12px] leading-relaxed">
          <div
            v-for="(line, idx) in diffResult.lines"
            :key="idx"
            class="px-4 py-0.5 flex items-start gap-2.5 whitespace-pre-wrap break-all"
            :class="
              line.type === 'add'
                ? 'bg-emerald-50/90 text-emerald-950 dark:bg-emerald-950/35 dark:text-emerald-200'
                : line.type === 'remove'
                  ? 'bg-rose-50/90 text-rose-950 dark:bg-rose-950/35 dark:text-rose-200'
                  : 'text-[var(--text-secondary)]'
            "
          >
            <span class="w-4 shrink-0 select-none text-center opacity-70">
              {{ line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ' }}
            </span>
            <span class="flex-1 min-w-0">{{ line.text || ' ' }}</span>
          </div>
        </div>
      </div>

      <footer
        class="px-5 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between gap-2 shrink-0"
      >
        <div class="flex items-center gap-1.5 relative">
          <button
            type="button"
            :disabled="!currentPrompt.trim()"
            class="h-8 px-4 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] hover:opacity-90 disabled:opacity-30 text-xs font-medium flex items-center gap-1.5 transition-opacity"
            title="Ctrl + Shift + C"
            @click="handleCopyTotal(false)"
          >
            <Check v-if="justCopied" class="w-3.5 h-3.5" />
            <Copy v-else class="w-3.5 h-3.5" />
            <span>{{ justCopied ? t('drawer.copied') : t('drawer.copyTotal') }}</span>
          </button>

          <div class="relative">
            <button
              type="button"
              :disabled="!currentPrompt.trim() && activeSession.tree.length === 0"
              class="h-8 px-2 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] disabled:opacity-30 flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              :title="t('drawer.exportMulti')"
              @click="exportMenuOpen = !exportMenuOpen"
            >
              <Download class="w-3.5 h-3.5" />
              <ChevronDown class="w-3 h-3" />
            </button>

            <div
              v-if="exportMenuOpen"
              class="absolute bottom-full left-0 mb-1.5 w-48 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-lg py-1 z-30 text-xs"
            >
              <button
                v-for="adapter in exportAdapters"
                :key="adapter.id"
                type="button"
                class="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                :title="adapter.description"
                @click="handleExport(adapter.id)"
              >
                {{ adapter.label }}
              </button>
            </div>
          </div>

          <button
            type="button"
            :disabled="!currentPrompt.trim() && activeSession.tree.length === 0"
            class="h-8 w-8 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] disabled:opacity-30 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            :title="t('drawer.saveTemplate')"
            @click="saveCurrentAsTemplate()"
          >
            <BookmarkPlus class="w-3.5 h-3.5" />
          </button>

          <button
            v-if="workspace"
            type="button"
            :disabled="!currentPrompt.trim()"
            class="h-8 w-8 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] disabled:opacity-30 flex items-center justify-center text-[var(--text-secondary)]"
            :title="t('drawer.copyWithWorkspace')"
            @click="handleCopyTotal(true)"
          >
            <FolderSymlink class="w-3.5 h-3.5" />
          </button>
        </div>
      </footer>
    </div>
  </div>
</template>
