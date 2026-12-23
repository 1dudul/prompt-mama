<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  FileText,
  FolderOpen,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-vue-next';
import { useWorkspace } from '@/composables/useWorkspace';
import { useI18n } from '@/composables/useI18n';

const { t } = useI18n();

defineProps<{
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
  clearWorkspace,
} = useWorkspace();

const fileQuery = ref('');
const folderInputRef = ref<HTMLInputElement | null>(null);

const filteredFiles = computed(() => {
  if (!workspace.value) return [];
  const q = fileQuery.value.trim().toLowerCase();
  if (!q) return workspace.value.files.slice(0, 120);
  return workspace.value.files
    .filter((f) => f.path.toLowerCase().includes(q))
    .slice(0, 120);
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
          class="px-5 h-12 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3"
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
                :disabled="isScanning"
                class="h-8 px-3 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] text-xs font-medium flex items-center gap-1.5"
                @click="handlePickFolder"
              >
                <FolderOpen class="w-3.5 h-3.5" />
                <span>{{ workspace ? t('ws.switch') : t('ws.pick') }}</span>
              </button>

              <button
                v-if="workspace && isElectron"
                type="button"
                :disabled="isScanning"
                class="h-8 w-8 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)]"
                title="重新扫描"
                @click="rescanWorkspace"
              >
                <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin': isScanning }" />
              </button>

              <button
                v-if="workspace"
                type="button"
                class="h-8 w-8 rounded-lg border border-[var(--border-hairline)] hover:border-rose-400 flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500"
                title="卸载"
                @click="clearWorkspace"
              >
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>

            <span v-if="workspace" class="text-[11.5px] text-[var(--text-muted)] tabular-nums">
              {{ includedFileCount }} 文件 · ~{{ estimatedContextTokens }} tok
            </span>
          </div>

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

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <pre
                class="h-60 overflow-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]"
              >{{ workspace.treeText }}</pre>

              <div class="flex flex-col space-y-2">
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
          </template>

          <div
            v-else
            class="py-10 text-center text-xs text-[var(--text-muted)]"
          >
            {{ t('ws.empty') }}
          </div>
        </div>

        <div
          class="px-5 py-3 border-t border-[var(--border-hairline)] flex items-center justify-end"
        >
          <button
            type="button"
            class="h-8 px-4 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] text-xs font-medium"
            @click="emit('close')"
          >
            {{ t('settings.done') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
