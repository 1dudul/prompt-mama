<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  FileText,
  FolderOpen,
  GitBranch,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-vue-next';
import { assistants, assistantName, assistantDestination, askProjectAI } from '@/composables/projectAI';
import { useProject } from '@/composables/useProject';
import { useWorkspace } from '@/composables/useWorkspace';
import { useI18n } from '@/composables/useI18n';
import { useSession } from '@/composables/useSession';
import { useSettings } from '@/composables/useSettings';
import { sharedLlmClient } from '@/utils/transport';
import {
  initializeSource, mapRequest, revisions, sourceContext, type ProjectLink,
  buildLocalProjectTree, buildProjectAnalysis, isSourceFile, parseProjectAnalysis,
} from '@promptree/core';

const { locale, t } = useI18n();
const { settings, hasValidModelConfig } = useSettings();
const { job, stop, finish } = useProject();
const { importProjectTree } = useSession();
const en = computed(() => locale.value === 'en');

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const {
  workspace,
  isElectron,
  isScanning,
  scanError,
  includedFileCount,
  estimatedContextTokens,
  pickWorkspaceElectron,
  rescanWorkspace,
  loadFromBrowserFiles,
  toggleFileInclusion,
  readSourceFiles,
  readingFiles,
  clearWorkspace,
} = useWorkspace();

const fileQuery = ref('');
const folderInputRef = ref<HTMLInputElement | null>(null);
const mapping = ref<'local' | 'ai' | 'live' | null>(null);
const mapError = ref('');
const sourceCount = computed(() => workspace.value?.files.filter(f => isSourceFile(f.path)).length ?? 0);
const excerptCount = computed(() => workspace.value?.files.filter(f => f.included && f.content?.trim()).length ?? 0);
let controller: AbortController | undefined;

watch([() => props.open, workspace], () => {
  controller?.abort();
  fileQuery.value = '';
  mapError.value = '';
});

async function generateTree(mode: 'local' | 'ai' | 'live') {
  const ctx = workspace.value;
  if (!ctx || job.value || mapping.value || isScanning.value || readingFiles.value) return;
  job.value = 'map';
  mapping.value = mode;
  mapError.value = '';
  controller = new AbortController();
  const signal = controller.signal;
  try {
    let result, project: ProjectLink | undefined;
    const provider = settings.projectAssistant;
    const modelRevision = provider === 'model' ? settings.modelRevision : undefined;
    if (mode !== 'ai') {
      const fresh = isElectron.value ? await window.promptree!.rescanWorkspace(ctx.rootPath) : ctx;
      if (!fresh) throw new Error('Project unavailable');
      const sources = await readSourceFiles(fresh,signal);
      signal.throwIfAborted();
      if (mode === 'live') {
        const paths = sources.filter(f => f.content?.trim()).map(f=>f.path);
        signal.addEventListener('abort', stop, {once:true});
        const response = await askProjectAI(provider,ctx.rootPath,mapRequest(paths,locale.value) + sourceContext(sources),modelRevision);
        signal.removeEventListener('abort',stop);
        result = parseProjectAnalysis(response,paths);
        if (result.nodes.reduce((n,x)=>n+x.children.length,0)>10) {
          result.nodes.forEach((node,i) => { node.expanded = i === 0; });
        }
      } else result = buildLocalProjectTree(sources,locale.value);
      if (isElectron.value) {
        initializeSource(result.nodes);
        project = {root:ctx.rootPath, mode:mode === 'local' ? 'local' : provider,
          editor:mode === 'local' ? provider : undefined, modelRevision, revisions:revisions(fresh),syncedAt:Date.now()};
      }
    } else {
      if (!hasValidModelConfig()) {
        throw new Error(en.value ? 'Set up a model in Settings first.' : '请先在设置里配置模型。');
      }
      const { messages, paths } = buildProjectAnalysis(ctx.files, locale.value);
      if (!paths.length) throw new Error(en.value ? 'Select readable files.' : '请勾选有可读内容的文件。');
      const output = await sharedLlmClient.stream(settings.model, messages, { signal, onChunk: () => {} });
      result = parseProjectAnalysis(output, paths);
    }
    if (signal.aborted || ctx !== workspace.value) return;
    if (!result.nodes.length) {
      throw new Error(en.value
        ? 'No features with matching source paths. Select relevant files and retry.'
        : '未找到有文件依据的功能，请勾选相关源码后重试。');
    }
    const title = ctx.name + (en.value ? ' · Project map' : ' · 项目地图');
    const goal = en.value
      ? 'Review existing behavior in ' + ctx.name + '. Verify against source files before proposing changes.'
      : '梳理 ' + ctx.name + ' 的现有功能。先对照源文件核实，再提出修改建议。';
    importProjectTree(title, project ? ctx.name : goal, result.nodes, result.relations, project);
    emit('close');
  } catch (err) {
    if (!signal.aborted) mapError.value = err instanceof Error ? err.message : String(err);
  } finally {
    mapping.value = null;
    controller = undefined;
    finish();
  }
}

const filteredFiles = computed(() => {
  if (!workspace.value) return [];
  const q = fileQuery.value.trim().toLowerCase();
  return workspace.value.files.filter((f) => f.path.toLowerCase().includes(q));
});

async function handlePickFolder() {
  if (isElectron.value) {
    await pickWorkspaceElectron();
  } else {
    folderInputRef.value?.click();
  }
}

function handleBrowserFolderChange(e: Event) {
  const input = e.target as HTMLInputElement;
  if (input.files && input.files.length > 0) {
    loadFromBrowserFiles(input.files);
    input.value = '';
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 bg-black/25 backdrop-blur-[1px] flex items-center justify-center p-4"
      @click.self="emit('close')"
    >
      <div
        class="w-full max-w-2xl max-h-[80vh] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl flex flex-col overflow-hidden"
      >
        <div
          class="px-5 h-12 shrink-0 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3"
        >
          <span class="text-[13px] font-medium text-[var(--text-primary)]">{{ t('ws.title') }}</span>
          <button
            type="button"
            class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            @click="emit('close')"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <input
          ref="folderInputRef"
          type="file"
          webkitdirectory
          directory
          multiple
          class="hidden"
          @change="handleBrowserFolderChange"
        />

        <div class="flex-1 overflow-y-auto p-5 space-y-4">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2">
              <button
                type="button"
                :disabled="isScanning || !!mapping"
                class="h-8 px-3 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] text-xs font-medium flex items-center gap-1.5"
                @click="handlePickFolder"
              >
                <FolderOpen class="w-3.5 h-3.5" />
                <span>{{ workspace ? t('ws.switch') : t('ws.pick') }}</span>
              </button>

              <button
                v-if="workspace && isElectron"
                type="button"
                :disabled="isScanning || !!mapping"
                class="h-8 w-8 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)]"
                :title="en ? 'Rescan' : '重新扫描'"
                @click="rescanWorkspace"
              >
                <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin': isScanning }" />
              </button>

              <button
                v-if="workspace"
                type="button"
                class="h-8 w-8 rounded-lg border border-[var(--border-hairline)] hover:border-rose-400 flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500"
                :disabled="isScanning || !!mapping"
                :title="en ? 'Remove workspace' : '卸载'"
                @click="clearWorkspace"
              >
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>

            <span v-if="workspace" class="text-[11.5px] text-[var(--text-muted)] tabular-nums">
              {{ includedFileCount }} / {{ workspace.files.length }} {{ en ? 'files selected' : '个文件已勾选' }} · ~{{ estimatedContextTokens }} tok
            </span>
          </div>

          <p v-if="mapError" role="alert" class="text-xs text-rose-600 break-words">{{ mapError }}</p>
          <p v-if="scanError" class="text-xs text-rose-600">{{ scanError }}</p>

          <template v-if="workspace">
            <div class="flex items-center gap-1.5 flex-wrap text-[11px]">
              <span class="font-mono text-[var(--text-secondary)] truncate max-w-full">
                {{ workspace.rootPath }}
              </span>
              <span
                v-for="tech in workspace.detectedStack"
                :key="tech"
                class="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
              >
                {{ tech }}
              </span>
            </div>

            <section v-if="isElectron" class="rounded-xl p-4 border border-emerald-600/25 bg-emerald-500/5 space-y-2">
              <div class="flex items-center gap-3 justify-between">
                <h3 class="text-[13px] font-semibold">{{ en ? 'Live feature tree' : '实时功能树' }}</h3>
                <select v-model="settings.projectAssistant" data-testid="map-assistant" :disabled="!!job" :aria-label="en ? 'Project assistant' : '项目助手'" class="bg-[var(--bg-surface)] h-8 rounded-lg border border-[var(--border-hairline)] px-2 max-w-[42%] ml-auto">
                  <option v-for="id in assistants" :key="id" :value="id">{{ assistantName(id) }}</option>
                </select>
                <button data-testid="live-map" :disabled="!!job || isScanning || !!readingFiles || !sourceCount" @click="generateTree('live')"
                  class="flex gap-2 items-center rounded-lg text-xs px-3 h-8 bg-emerald-700 text-white disabled:opacity-50">
                  <Sparkles class="size-3.5"/>{{ en ? 'Build feature tree' : '生成功能树' }} · {{ sourceCount }}
                </button>
              </div>
              <p class="text-xs leading-relaxed text-[var(--text-secondary)]">{{ en ? 'The selected assistant receives excerpts of all scanned source files, regardless of the checkboxes below. Automatic updates may use your quota. You can pause them.' : '所选助手将收到扫描到的全部源码文件节选，不受下方勾选限制。自动同步可能消耗额度，可暂停。' }}</p>
              <p v-if="settings.projectAssistant === 'model' && hasValidModelConfig()" class="text-xs break-all">{{ assistantDestination('model') }}</p>
              <p v-if="settings.projectAssistant === 'model' && !hasValidModelConfig()" class="text-xs text-amber-600">{{ en ? 'Configure a model in Settings first.' : '请先在设置中配置模型。' }}</p>
            </section>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <pre
                class="hidden md:block h-60 overflow-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]"
              >{{ workspace.treeText }}</pre>

              <div class="flex flex-col space-y-2 min-w-0">
                <div class="relative">
                  <Search
                    class="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2"
                  />
                  <input
                    v-model="fileQuery"
                    type="text"
                    :placeholder="t('ws.filter')"
                    class="w-full h-8 pl-8 pr-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
                  />
                </div>

                <div
                  class="h-[200px] overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-hairline)]"
                >
                  <label
                    v-for="file in filteredFiles"
                    :key="file.path"
                    class="px-2.5 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-subtle)] cursor-pointer text-xs"
                  >
                    <input
                      type="checkbox"
                      :checked="file.included"
                      :disabled="!!mapping || isScanning"
                      class="rounded accent-[var(--text-primary)] shrink-0"
                      @change="toggleFileInclusion(file.path)"
                    />
                    <FileText class="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span class="font-mono text-[11px] truncate text-[var(--text-primary)]">
                      {{ file.path }}
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <section class="border-t border-[var(--border-hairline)] pt-4 space-y-3 text-xs text-[var(--text-secondary)]">
              <h3 class="font-semibold text-[13px] text-[var(--text-primary)]">
                {{ en ? 'Create a project map in a new session' : '从代码建树 · 新建会话' }}
              </h3>
              <div class="flex items-center flex-wrap gap-2">
                <button type="button" class="map-action" :disabled="!!job || isScanning || !!readingFiles || !sourceCount" @click="generateTree('local')">
                  <GitBranch class="size-3.5" />{{ en ? 'Map locally' : '本地建树' }} · {{ sourceCount }}
                </button>
                <p class="flex-1 min-w-[190px]">{{ en ? 'Scan all detected source files for symbols and imports on this device.' : '在本机分析扫描到的全部源文件，按目录整理符号与引用关系。' }}</p>
              </div>
              <div class="flex items-center flex-wrap gap-2">
                <button type="button" class="map-action" :disabled="!!job || isScanning || !!readingFiles || !excerptCount" @click="generateTree('ai')">
                  <Sparkles class="size-3.5 text-[var(--accent-cheap)]" />{{ en ? 'Infer with AI' : 'AI 归纳' }} · {{ excerptCount }}
                </button>
                <p class="flex-1 min-w-[190px] break-words">{{ en ? 'Send selected excerpts and relative paths to the configured model to infer features.' : '将勾选文件的内容片段和相对路径发送给当前模型，归纳现有功能。' }}</p>
              </div>

            </section>
          </template>

          <div
            v-else
            class="py-10 text-center text-xs text-[var(--text-muted)]"
          >
            {{ t('ws.empty') }}
          </div>
        </div>

        <div
          class="px-5 py-3 shrink-0 border-t border-[var(--border-hairline)] flex items-center justify-end gap-3"
        >
          <span v-if="mapping" role="status" class="text-xs flex items-center gap-2 text-[var(--text-secondary)]">
            <RefreshCw class="size-3.5 animate-spin" /> {{ en ? 'Mapping project…' : '正在生成项目地图…' }}
          </span>
          <button
            type="button"
            class="h-8 px-4 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] text-xs font-medium"
            @click="mapping ? controller?.abort() : emit('close')"
          >
            {{ mapping ? (en ? 'Cancel' : '取消') : t('settings.done') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.map-action {
  @apply inline-flex justify-center items-center gap-1.5 h-8 w-36 rounded-lg border font-medium disabled:opacity-50;
  border-color: var(--border-strong);
  color: var(--text-primary);
}
.map-action:enabled:hover { background: var(--bg-subtle); }
</style>
