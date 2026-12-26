<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { X, ArrowUp, Link2, Lock, Unlock, Check, Sparkles, ArrowRight, Pencil } from 'lucide-vue-next';
import { getRelationLabel, nodePath, protectedPath, type FeatureNode, type TreeIssue } from '@promptree/core';
import { useSession } from '@/composables/useSession';
import { useI18n } from '@/composables/useI18n';
const props = defineProps<{ node: FeatureNode; issues: TreeIssue[]; busy: boolean }>();
const emit = defineEmits<{
  close: [];
  inspect: [];
  connect: [];
  go: [id: string];
  ask: [text: string];
  expand: [];
  recommend: [];
  checkImpact: [];
}>();
const {
  activeSession: s,
  pushUndoSnapshot,
  committedNodes,
  updateNodePrompt,
  deleteRelation,
  notify,
} = useSession();
const { locale } = useI18n();
const en = computed(() => locale.value === 'en');
const path = computed(() => nodePath(s.value.tree, props.node.id));
const locked = computed(() => protectedPath(s.value.tree, props.node.id));
const links = computed(() => s.value.relations.filter((r) => [r.fromId, r.toId].includes(props.node.id)));
const q = computed(() => props.node.clarification);
const choices = ref<string[]>([]),
  custom = ref(''),
  instruction = ref('');
const edit = ref(false),
  draft = ref('');
const relationName = (type: string) => (en.value ? type : getRelationLabel(type));
const title = (id: string) => nodePath(s.value.tree, id).at(-1)?.label;
const answer = computed(() =>
  [...choices.value, custom.value.trim()].filter(Boolean).join(en.value ? ', ' : '、')
);
watch(q, () => {
  choices.value = [];
  custom.value = '';
});
function choose(option: string) {
  if (choices.value.includes(option)) choices.value = choices.value.filter((v) => v !== option);
  else if (q.value?.multiple) choices.value.push(option);
  else {
    choices.value = [option];
    custom.value = '';
  }
}
function mark() {
  s.value.treeDirty = true;
  s.value.updatedAt = Date.now();
}
function resolve(status: 'skipped' | 'answered' | 'pending') {
  const n = props.node,
    question = n.clarification;
  if (!question || locked.value || (status === 'answered' && !answer.value)) return;
  pushUndoSnapshot();
  if (status === 'answered') {
    n.originalPrompt ??= n.prompt;
    const prefix = n.prompt.trim() === n.label.trim() ? '' : n.prompt.trimEnd() + '\n';
    n.prompt = prefix + n.label + (en.value ? ': ' : '：') + answer.value;
    for (const parent of path.value) parent.checked = true;
    question.answer = answer.value;
    notify(en.value ? 'Answer added to prompt' : '已将回答加入提示词');
  }
  question.status = status;
  if (status === 'answered') committedNodes();
  mark();
}
function toggleLock() {
  if (locked.value && props.node.decision !== 'locked') return;
  pushUndoSnapshot();
  props.node.decision = locked.value ? 'auto' : 'locked';
  mark();
}
function save() {
  if (!draft.value.trim() || locked.value) return;
  updateNodePrompt(props.node.id, draft.value.trim());
  edit.value = false;
}
function submit() {
  if (instruction.value.trim() && !props.busy && !locked.value) emit('ask', instruction.value.trim());
}
</script>
<template>
  <div
    class="map-card"
    data-testid="map-card"
    data-node-interactive="true"
    @wheel.stop
    @pointerdown.stop
    @click.stop
  >
    <div class="row">
      <strong class="truncate flex-1">{{ node.label }}</strong>
      <button
        v-if="!locked || node.decision === 'locked'"
        data-testid="map-lock"
        :title="en ? 'Lock or unlock branch' : '锁定或解锁分支'"
        @click="toggleLock"
      >
        <Lock v-if="locked" /><Unlock v-else />
      </button>
      <button data-testid="map-close" :aria-label="en ? 'Close' : '关闭卡片'" @click="emit('close')">
        <X />
      </button>
    </div>
    <div v-if="edit">
      <textarea
        v-model="draft"
        rows="4"
        data-testid="map-edit"
        @keydown.ctrl.enter="save"
        @keydown.esc.stop="edit = false"
      />
      <div class="row">
        <button @click="edit = false">{{ en ? 'Cancel' : '取消' }}</button
        ><button class="primary" data-testid="map-save" @click="save">{{ en ? 'Save' : '保存' }}</button>
      </div>
    </div>
    <div v-else class="row">
      <p class="excerpt flex-1">{{ node.prompt }}</p>
      <button
        v-if="!locked"
        data-testid="map-pencil"
        :aria-label="en ? 'Edit' : '编辑本段'"
        @click="
          draft = node.prompt;
          edit = true;
        "
      >
        <Pencil />
      </button>
    </div>
    <div v-if="q?.status === 'pending' && !locked" class="question">
      <b>{{ q.question }}</b>
      <div class="row">
        <button
          v-for="opt in q.options"
          :key="opt"
          data-testid="map-choice"
          :aria-pressed="choices.includes(opt)"
          @click="choose(opt)"
        >
          {{ opt }}
        </button>
      </div>
      <input
        v-model="custom"
        data-testid="map-custom"
        :placeholder="en ? 'Your answer' : '自定义回答'"
        @input="!q.multiple && (choices = [])"
        @keydown.enter.prevent="resolve('answered')"
      />
      <div class="row">
        <button @click="resolve('skipped')">{{ en ? 'Skip' : '跳过' }}</button>
        <button :disabled="busy" data-testid="map-recommend" @click="emit('recommend')">
          {{ en ? 'Ask AI' : '让 AI 建议' }}
        </button>
        <button
          data-testid="map-confirm"
          :disabled="!answer"
          class="primary ml-auto"
          @click="resolve('answered')"
        >
          <Check />{{ en ? 'Confirm' : '确认' }}
        </button>
      </div>
    </div>
    <button v-if="q?.status === 'skipped' && !locked" @click="resolve('pending')">
      {{ en ? 'Reopen question' : '重新回答问题' }}
    </button>
    <div v-if="links.length" class="links">
      <div
        v-for="rel in links"
        :key="rel.id"
        class="row"
        :class="{ issue: issues.some((i) => i.relation.id === rel.id) }"
      >
        <button
          class="flex-1"
          data-testid="map-neighbor"
          @click="emit('go', node.id === rel.fromId ? rel.toId : rel.fromId)"
        >
          <Link2 />{{ title(rel.fromId) }} {{ rel.type === 'sync' || rel.type === 'conflict' ? '↔' : '→' }}
          {{ title(rel.toId) }} · {{ relationName(rel.type) }}<ArrowRight />
        </button>
        <button
          data-testid="map-unlink"
          :disabled="locked || protectedPath(s.tree, rel.fromId) || protectedPath(s.tree, rel.toId)"
          :aria-label="en ? 'Remove link' : '删除关系'"
          @click="deleteRelation(rel.id)"
        >
          <X />
        </button>
        <span
          v-for="issue in issues.filter((i) => i.relation.id === rel.id)"
          :key="issue.type"
          class="w-full pl-6 text-rose-600 dark:text-rose-300"
          >{{
            (en
              ? {
                  conflict: 'Both alternatives selected',
                  cycle: 'Circular dependency',
                  depends: 'Required node unchecked',
                }
              : { conflict: '互斥的节点已同时勾选', cycle: '存在循环依赖', depends: '依赖的节点尚未勾选' })[
              issue.type
            ]
          }}</span
        >
        <small v-if="rel.label">{{ rel.label }}</small>
      </div>
    </div>
    <p v-if="locked" class="excerpt">{{ en ? 'Protected branch' : '此分支已保护' }}</p>
    <template v-else>
      <div class="row controls">
        <button data-testid="map-link" @click="emit('connect')"><Link2 />{{ en ? 'Link' : '连线' }}</button>
        <button :disabled="busy" data-testid="map-split" @click="emit('expand')">
          {{ en ? 'Split' : '细分' }}
        </button>
        <button
          v-if="!q || q.status === 'skipped'"
          :disabled="busy"
          data-testid="map-ask"
          @click="
            emit(
              'ask',
              en ? 'Return one clarification question with options.' : '只提出一个关键澄清问题，给出可选答案。'
            )
          "
        >
          {{ en ? 'Ask' : '追问' }}
        </button>
        <button data-testid="map-inspect" class="ml-auto" @click="emit('inspect')">
          <Sparkles />{{ en ? 'Polish & score' : '润色与评分' }}
        </button>
      </div>
      <button v-if="node.checked" data-testid="impact-once" :disabled="busy" @click="emit('checkImpact')">
        <Link2 />{{ en ? 'Check related nodes with AI' : '用 AI 检查关联节点' }}
      </button>
      <form class="row local" @submit.prevent="submit">
        <input
          v-model="instruction"
          data-testid="map-local"
          :placeholder="en ? 'Ask AI to revise this node' : '告诉 AI 怎么改这个节点…'"
        />
        <button
          class="primary"
          data-testid="map-send"
          :disabled="busy || !instruction.trim()"
          :aria-label="en ? 'Suggest changes' : '生成建议'"
        >
          <ArrowUp />
        </button>
      </form>
    </template>
    <button v-if="locked" data-testid="map-inspect" @click="emit('inspect')">
      {{ en ? 'View prompt' : '查看提示词' }}
    </button>
  </div>
</template>
<style scoped>
.map-card {
  position: absolute;
  width: min(336px, calc(100% - 20px));
  max-height: calc(100% - 166px);
  overflow: auto;
  z-index: 25;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 16px;
  padding: 14px;
  box-shadow: 0 10px 38px #142c2421;
  cursor: default;
  user-select: text;
  font-size: 12px;
  display: grid;
  gap: 10px;
  overflow-wrap: anywhere;
}
.row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  min-width: 0;
}
strong {
  font-size: 15px;
}
svg {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}
button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 7px;
  padding: 5px 7px;
  text-align: left;
}
button:hover {
  background: var(--bg-subtle);
}
button:disabled {
  opacity: 0.45;
}
button.primary {
  color: white;
  background: #047857;
}
.excerpt {
  white-space: pre-wrap;
  max-height: 85px;
  overflow: auto;
  color: var(--text-secondary);
  line-height: 1.7;
}
.question {
  background: var(--bg-subtle);
  padding: 11px;
  border-radius: 10px;
  display: grid;
  gap: 9px;
}
.question .row:first-of-type button,
.controls button {
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
}
.question button[aria-pressed='true'] {
  color: var(--accent-cheap);
  border-color: currentColor !important;
}
.issue {
  color: var(--accent-expensive);
}
.links {
  border-block: 1px solid var(--border-hairline);
  padding: 5px 0;
}
.links small {
  width: 100%;
  margin-left: 24px;
  color: var(--text-secondary);
}
input,
textarea {
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 7px;
  width: 100%;
  min-width: 0;
}
.local {
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  padding: 4px;
}
.local input {
  border: 0;
  flex: 1;
}
.controls button {
  padding: 5px 6px;
}
.controls button:hover,
.question button:hover {
  background: var(--bg-subtle);
  border-color: var(--text-secondary);
}
.question button[aria-pressed='true'] {
  background: #04785718;
}
</style>
