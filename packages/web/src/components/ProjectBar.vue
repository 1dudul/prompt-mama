<script setup lang="ts">
import { computed, ref } from 'vue';
import { FolderGit2, Loader2, Pause, Play, RefreshCw, Square } from 'lucide-vue-next';
import { allNodes } from '@promptree/core';
import { useSession } from '@/composables/useSession';
import { useProject } from '@/composables/useProject';
import { useI18n } from '@/composables/useI18n';
const { project, connected, job, stop, refresh, issue } = useProject();
const { locale } = useI18n();
const en = computed(() => locale.value === 'en');
const expanded = ref(false);
const {activeSession} = useSession();
const updates = computed(() => allNodes(activeSession.value.tree).filter(n=> n.sourceState && n.files?.some(p=>project.value?.changes?.includes(p))));
defineEmits<{ open: []; focus: [id:string] }>();
const status = computed(() => {
  if (!connected.value) return en.value ? 'Reconnect project' : '重新连接目录';
  if (job.value === 'edit') return en.value ? 'Codex working…' : 'Codex 处理中…';
  if (job.value === 'refresh') return en.value ? 'Syncing…' : '同步中…';
  if (project.value?.paused) return en.value ? 'Paused' : '已暂停';
  return en.value ? 'Watching' : '监听中';
});
</script>

<template>
  <div v-if="project" data-node-interactive="true" class="absolute top-3 left-1/2 -translate-x-1/2 z-20 w-max max-w-[94%] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-sm text-xs text-[var(--text-secondary)]" @wheel.stop>
    <div class="flex items-center gap-2 px-3 h-10">
      <button class="flex items-center gap-2 min-w-0" :title="project.root" @click="$emit('open')">
        <FolderGit2 class="size-4 shrink-0"/><span class="truncate max-w-36 font-medium">{{ project.mode === 'codex' ? 'Codex' : (en ? 'Local' : '本地建树') }}</span>
      </button>
      <Loader2 v-if="job" class="size-3.5 animate-spin"/>
      <span v-else class="size-1.5 rounded-full" :class="connected && !project.paused ? 'bg-emerald-500' : 'bg-amber-500'" />
      <button data-testid="sync-status" class="whitespace-nowrap" @click="connected ? expanded = !expanded : $emit('open')">{{ status }}</button>
      <button class="text-[11px] tabular-nums rounded-md px-2 py-1 bg-[var(--bg-subtle)]" @click="expanded = !expanded">
        {{ new Date(project.syncedAt).toLocaleTimeString() }} · {{ project.changes?.length ?? 0 }} {{ en ? 'files' : '个变更' }}
      </button>
      <template v-if="connected">
        <button v-if="job && job !== 'apply'" :title="en ? 'Stop' : '停止'" @click="stop"><Square class="size-3.5"/></button>
        <template v-else>
          <button data-testid="pause" :title="project.paused ? (en ? 'Resume' : '继续同步') : (en ? 'Pause' : '暂停同步')" @click="project.paused = !project.paused">
            <Play v-if="project.paused" class="size-3.5"/><Pause v-else class="size-3.5"/>
          </button>
          <button :title="en ? 'Check now' : '立即检查'" @click="refresh(true)"><RefreshCw class="size-3.5"/></button>
        </template>
      </template>
    </div>
    <div v-if="expanded || issue" class="border-t border-[var(--border-hairline)] p-3 max-h-48 overflow-auto space-y-1 max-w-md">
      <p v-if="issue" role="alert" class="text-rose-500 break-all">{{ issue }}</p>
      <template v-if="expanded">
        <p>{{ en ? 'Last update · click a feature to edit it' : '最近同步的文件 · 点击树节点可修改功能' }}</p>
        <button v-for="n in updates" :key="n.id" class="block text-emerald-600 hover:underline" @click="expanded = false; $emit('focus',n.id)">{{ n.label }} ↗</button>
        <p v-for="file in project.changes" :key="file" class="font-mono text-[11px] break-all">{{ file }}</p>
      </template>
    </div>
  </div>
</template>
