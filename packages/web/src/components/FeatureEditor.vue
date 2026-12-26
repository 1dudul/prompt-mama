<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { allNodes, impactOf, nodePath, type FeatureNode } from '@promptree/core';
import { FileCode2, Loader2, SquareTerminal } from 'lucide-vue-next';
import { useSession } from '@/composables/useSession';
import { useI18n } from '@/composables/useI18n';
import { useProject } from '@/composables/useProject';
const props = defineProps<{node:FeatureNode; locked:boolean}>();
const { activeSession, notify } = useSession();
const { project, label, assistant, modelChanged, connected, editing, job, issue, report, step, proposal, apply, stop, edit } = useProject();
const { locale } = useI18n();
const en = computed(() => locale.value === 'en');
const request = ref('');
const direct = ref(false);
const files = computed(() => [...new Set(allNodes([props.node]).flatMap(n => n.files ?? []))]);
const impact = computed(() => impactOf(activeSession.value.tree,activeSession.value.relations,props.node.id).map(n=>n.label));
watch([assistant,modelChanged], () => { direct.value = false; });
async function copyTask() {
  const feature = nodePath(activeSession.value.tree,props.node.id).map(n=>n.label).join(' → ');
  const lines = [feature, props.node.sourceDescription ?? props.node.prompt, ...files.value,
    ...(props.node.criteria ?? []), request.value.trim()];
  try {
    await window.promptree!.copyText(lines.filter(Boolean).join('\n'));
    notify(en.value ? 'Task copied' : '任务已复制，可粘贴到其他编程助手');
  } catch { notify(en.value ? 'Copy failed' : '复制失败'); }
}
const busy = computed(() => job.value === 'edit' && editing.value === props.node.id);
</script>

<template>
  <section class="text-xs space-y-3 text-[var(--text-secondary)] border-b border-[var(--border-hairline)] pb-4">
    <p class="leading-relaxed">{{ node.sourceDescription ?? node.prompt }}</p>
    <p v-if="node.sourceState === 'missing' || node.sourceState === 'review'" class="text-amber-600">{{ en ? 'Source changed. Check that this feature still exists.' : '源码有变动，请核对该功能是否仍然存在。' }}</p>
    <div class="max-h-28 overflow-auto space-y-1">
      <div v-for="file in files" :key="file" class="flex gap-1.5 items-start text-[11px] font-mono break-all">
        <FileCode2 class="size-3.5 shrink-0 text-emerald-600"/>{{ file }}
      </div>
    </div>
    <p v-if="impact.length">{{ en ? 'May affect' : '可能影响' }} · {{ impact.join(' · ') }}</p>
    <p v-if="!connected || locked" class="text-amber-600 break-all">{{ locked ? (en ? 'Protected feature' : '功能受保护') : (en ? 'Reconnect folder' : '请重新选择项目目录') }} · {{ project?.root }}</p>
    <template v-else>
      <div class="rounded-xl border border-[var(--border-strong)] focus-within:border-emerald-600 p-2 space-y-2">
        <textarea v-model="request" data-testid="feature-request" rows="3" class="w-full resize-y bg-transparent leading-relaxed outline-none px-1 text-[13px] text-[var(--text-primary)]" :placeholder="en ? 'What should change in this feature?' : '这个功能想怎么改？'" />
        <div class="flex items-center justify-between gap-2">
          <select v-model="direct" :disabled="!!job" class="bg-[var(--bg-surface)] text-xs p-1">
            <option :value="false">{{ en ? 'Review first' : '先看差异' }}</option>
            <option :value="true">{{ en ? 'Edit directly' : '直接修改项目' }}</option>
          </select>
          <button v-if="busy" class="flex items-center gap-2 p-2" @click="stop"><Loader2 class="size-4 animate-spin"/>{{ en ? 'Stop' : '停止' }} · {{ step || label }}</button>
          <button v-else data-testid="send-ai" :disabled="modelChanged || !!job || !request.trim() || !!proposal" class="flex min-w-0 items-center gap-2 bg-emerald-700 text-white disabled:opacity-40 rounded-lg px-3 py-2 font-medium" @click="edit(node,request,direct)">
            <SquareTerminal class="size-4 shrink-0"/><span class="truncate max-w-44">{{ en ? 'Send to ' + label : '交给 ' + label }}</span>
          </button>
        </div>
      </div>
      <div class="flex gap-3 items-start text-[11px] leading-relaxed text-[var(--text-muted)]">
        <p :title="project?.root" :class="direct || modelChanged ? 'text-amber-600' : ''">
          {{ modelChanged ? (en ? 'Confirm the changed model above the tree.' : '请在功能树上方重新确认模型。')
            : direct ? (en ? 'Sends linked source excerpts and writes matching edits immediately.' : '发送关联源码节选，匹配后直接写入，不再确认。')
            : (en ? 'Sends linked source excerpts. Review before writing.' : '发送关联源码节选，确认差异后写入。') }}
        </p>
        <button class="shrink-0 ml-auto underline underline-offset-2" :disabled="!request.trim()" @click="copyTask">{{ en ? 'Copy task' : '复制任务' }}</button>
      </div>
      <p v-if="issue && editing === node.id" role="alert" class="text-rose-500 break-all">{{ issue }}</p>
      <p v-if="report && editing === node.id" data-testid="edit-report" class="whitespace-pre-wrap break-words leading-relaxed">{{ report }}</p>
      <template v-if="proposal && proposal.nodeId === node.id">
        <div v-for="(change,index) in proposal.edits" :key="index" class="border rounded-lg overflow-hidden border-[var(--border-hairline)] text-[11px]">
          <p class="px-2 py-1 break-all">{{ change.path }}</p>
          <pre class="p-2 whitespace-pre-wrap break-all bg-red-500/10">− {{ change.before }}</pre>
          <pre class="p-2 whitespace-pre-wrap break-all bg-emerald-500/10">+ {{ change.after }}</pre>
        </div>
        <div class="flex items-center gap-3 justify-end">
          <button :disabled="!!job" @click="proposal=null; report=''; issue=''">{{ en ? 'Discard' : '放弃' }}</button>
          <button data-testid="apply-ai" :disabled="!!job" class="rounded-lg bg-emerald-700 text-white px-3 py-2 disabled:opacity-40" @click="apply">{{ en ? 'Apply changes' : '确认写入' }}</button>
        </div>
      </template>
      <button v-else-if="proposal" @click="proposal=null; report=''">{{ en ? 'Discard pending changes on another node' : '放弃其他节点尚未写入的改动' }}</button>
    </template>
  </section>
</template>
