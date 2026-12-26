<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  Columns2,
  ArrowUp,
  ArrowDown,
  Copy,
  Sparkles,
  X,
  Gauge,
  Check,
  Loader2,
  Layers,
  Download,
  Bookmark,
} from 'lucide-vue-next';
import {
  allNodes,
  computeLineDiff,
  nodePath,
  protectedPath,
  rubric,
  validateTree,
  type Strategy,
} from '@promptree/core';
import { useI18n } from '@/composables/useI18n';
import { useSession } from '@/composables/useSession';
import TrialDialog from './TrialDialog.vue';
import { useOptimizer, type Proposal } from '@/composables/useOptimizer';
import { useWorkspace } from '@/composables/useWorkspace';
const props = defineProps<{ preferredTab: 'node' | 'total' }>();
const emit = defineEmits<{ close: []; 'need-api': []; tab: [value: 'node' | 'total'] }>();
const { locale } = useI18n();
const en = computed(() => locale.value === 'en');
const { workspace } = useWorkspace();
const {
  activeSession: s,
  selectedNodeInfo: info,
  currentPrompt,
  resolvedFinalPrompt,
  finalPromptTokens,
  detectedVariables,
  variableValues,
  updateNodePrompt,
  committedNodes,
  pushUndoSnapshot,
  saveVersion,
  switchVersion,
  copyFinalPrompt,
  copyNodePrompt,
  saveCurrentAsTemplate,
  exportFormattedPrompt,
  setAllChecked,
  selectNode,
  treeCounts,
} = useSession();
const {
  strategy,
  instruction,
  eligible,
  proposals,
  stale,
  progress,
  failure,
  disabled,
  run,
  rescore,
  cancel,
  accept,
  dismiss,
} = useOptimizer(() => emit('need-api'));
const node = computed(() => (props.preferredTab === 'node' ? info.value?.node : undefined));
const project = computed(() => s.value.scenario === 'project');
const files = computed(() => [
  ...new Set(allNodes(node.value ? [node.value] : []).flatMap((n) => n.files ?? [])),
]);
const attached = computed(
  () => !!s.value.project && s.value.project.root === workspace.value?.rootPath && files.value.length > 0
);
const locked = computed(() => !!node.value && protectedPath(s.value.tree, node.value.id));
const sourceOnly = computed(
  () =>
    project.value &&
    node.value?.sourceDescription !== undefined &&
    node.value.prompt === node.value.sourceDescription
);
const text = computed(() => node.value?.prompt ?? currentPrompt.value);
const review = computed(() => {
  const value = (node.value ?? s.value).quality;
  return value?.text === text.value ? value : undefined;
});
const summary = computed(() =>
  eligible.value
    .flatMap((n) =>
      n.quality && n.quality.text === n.prompt ? [{ id: n.id, label: n.label, total: n.quality.total }] : []
    )
    .sort((a, b) => a.total - b.total)
);
const policies: [Strategy, string, string][] = [
  ['polish', '深度润色', 'Polish'],
  ['structured', '结构化', 'Structured'],
  ['precise', '补齐边界', 'Clarify'],
  ['concise', '精简', 'Concise'],
  ['system', '系统提示词', 'System prompt'],
  ['user', '用户提示词', 'User prompt'],
];
const issues = computed(() => validateTree(s.value.tree, s.value.relations));
const trial = ref<Proposal>();
function decide(useRevision: boolean) {
  const item = trial.value;
  if (!item || disabled.value || stale.value) return;
  if (useRevision) accept([item]);
  else dismiss(item);
  trial.value = undefined;
}
const compareId = ref('');
const comparison = computed(() => {
  const versions = [...s.value.versions].reverse();
  const base =
    versions.find((v) => v.id === compareId.value) ?? versions.find((v) => v.content !== currentPrompt.value);
  return computeLineDiff(base?.content ?? '', currentPrompt.value);
});
const editing = ref(false);
const draft = ref('');
const body = ref<HTMLElement>();
const suggestions = ref<HTMLElement>();
watch(
  progress,
  (v) => {
    if (!v && proposals.value.length) suggestions.value?.scrollIntoView({ block: 'start' });
  },
  { flush: 'post' }
);
watch([() => node.value?.id, () => props.preferredTab], () => {
  instruction.value = '';
  editing.value = false;
  body.value?.scrollTo(0, 0);
});
let previousText: {id:string; label:string; prompt:string} | undefined;
function startTyping(){
  const n=node.value;
  previousText=n?{id:n.id,label:n.label,prompt:n.prompt}:undefined;
}
function finishTyping(){
  if(previousText && node.value?.id===previousText.id) committedNodes(previousText);
  previousText=undefined;
}
function edit(value: string) {
  if (node.value) updateNodePrompt(node.value.id, value, false);
  else draft.value = value;
}
function saveDraft() {
  if (currentPrompt.value && s.value.versions.at(-1)?.content !== currentPrompt.value)
    saveVersion(currentPrompt.value);
  saveVersion(draft.value);
  editing.value = false;
}
function unlock() {
  if (!node.value) return;
  pushUndoSnapshot();
  for (const n of nodePath(s.value.tree, node.value.id)) n.decision = 'auto';
  s.value.treeDirty = true;
}
function copy() {
  if (node.value) void copyNodePrompt(node.value.id);
  else void copyFinalPrompt();
}
function batch(scoreOnly = false) {
  const count = eligible.value.length;
  if (
    count > 1 &&
    !confirm(
      en.value
        ? 'Send ' + count + ' sections as separate API requests?'
        : '将逐段发起 ' + count + ' 次 API 请求，是否继续？'
    )
  )
    return;
  void run(scoreOnly ? 'score' : 'optimize', eligible.value);
}
function choose(id: string) {
  selectNode(id);
  emit('tab', 'node');
}
defineExpose({ optimizeOriginal: () => run('optimize', [undefined]) });
function close() {
  if (
    (proposals.value.length || editing.value || progress.value) &&
    !confirm(en.value ? 'Discard pending edits and close?' : '放弃未采用的改动并关闭？')
  )
    return;
  emit('close');
}
const siblings = computed(() => {
  if (!node.value) return [];
  return nodePath(s.value.tree, node.value.id).at(-2)?.children ?? s.value.tree;
});
const position = computed(() => (node.value ? siblings.value.indexOf(node.value) : -1));
function shift(delta: number) {
  const list = siblings.value;
  const index = position.value;
  if (locked.value || index < 0 || !list[index + delta]) return;
  pushUndoSnapshot();
  const [current] = list.splice(index, 1);
  list.splice(index + delta, 0, current);
  s.value.treeDirty = true;
  s.value.updatedAt = Date.now();
}
function revert() {
  if (node.value?.originalPrompt !== undefined) updateNodePrompt(node.value.id, node.value.originalPrompt);
}
</script>

<template>
  <section class="studio flex h-full flex-col text-xs">
    <div class="bar border-b border-[var(--border-hairline)] px-4 py-3">
      <button data-testid="node-tab" :disabled="!info" :class="{ active: node }" @click="emit('tab', 'node')">
        {{ en ? 'Section' : '节点提示词' }}
      </button>
      <button data-testid="total-tab" :class="{ active: !node }" @click="emit('tab', 'total')">
        {{ en ? 'Final prompt' : '完整提示词' }}
      </button>
      <button class="ml-auto" :aria-label="en ? 'Close' : '关闭'" @click="close"><X /></button>
    </div>
    <div ref="body" class="min-h-0 flex-1 overflow-auto">
      <section class="part">
        <template v-if="node">
          <p v-if="info && info.path.length > 1" class="muted">{{ info.path.slice(0, -1).join(' / ') }}</p>
          <div class="bar">
            <h2 class="mr-auto">{{ node.label }}</h2>
            <template v-if="!project && !locked && siblings.length > 1">
              <button
                data-testid="up"
                :disabled="position <= 0"
                :title="en ? 'Move up' : '上移'"
                @click="shift(-1)"
              >
                <ArrowUp />
              </button>
              <button
                data-testid="down"
                :disabled="position >= siblings.length - 1"
                :title="en ? 'Move down' : '下移'"
                @click="shift(1)"
              >
                <ArrowDown />
              </button>
            </template>
            <button v-if="locked" @click="unlock">{{ en ? 'Unlock' : '解锁分支' }}</button>
            <span v-if="!node.checked" class="text-amber-600">{{
              en ? 'Excluded from preview' : '未勾选，成稿不包含此段'
            }}</span>
          </div>
          <template v-if="project && node.sourceDescription">
            <p v-if="node.prompt !== node.sourceDescription" class="muted">{{ node.sourceDescription }}</p>
            <p v-if="node.sourceState" class="text-amber-600">
              {{ en ? 'Source changed. Check your instructions.' : '来源已变化，请核对修改要求。' }}
            </p>
            <p class="max-h-20 overflow-auto font-mono text-[11px] break-all">{{ files.join(' · ') }}</p>
            <textarea
              data-testid="request"
              :disabled="locked"
              v-model="node.changeRequest"
              rows="3"
              :placeholder="en ? 'What should change?' : '希望这个功能怎么改？'"
            />
            <p class="muted">
              {{
                attached
                  ? en
                    ? 'Includes excerpts of linked files. Your project stays read-only.'
                    : '将发送关联源码节选。项目始终只读。'
                  : en
                    ? 'Uses saved descriptions and paths only.'
                    : '仅使用已保存的描述和路径。'
              }}
            </p>
            <button
              data-testid="change"
              class="primary"
              :disabled="locked || disabled || !node.changeRequest?.trim()"
              @click="run('change', [node])"
            >
              <Sparkles />{{ en ? 'Draft change prompt' : '生成修改提示词' }}
            </button>
          </template>
          <div class="bar">
            <strong>{{
              sourceOnly ? (en ? 'Observed behavior' : '当前行为') : en ? 'Section text' : '本段内容'
            }}</strong>
            <button
              v-if="node.originalPrompt && node.originalPrompt !== node.prompt"
              :disabled="locked"
              class="ml-auto"
              @click="revert"
            >
              {{ en ? 'Restore original' : '还原原文' }}
            </button>
          </div>
          <textarea
            data-testid="section-text" :key="node.id" @focus="startTyping" @change="finishTyping"
            :value="node.prompt"
            :disabled="locked"
            rows="5"
            @input="edit(($event.target as HTMLTextAreaElement).value)"
          />
          <ul v-if="node.criteria?.length" class="muted list-disc pl-4">
            <li v-for="c in node.criteria" :key="c">{{ c }}</li>
          </ul>
        </template>
        <template v-else>
          <div class="bar">
            <h2>{{ en ? 'Live preview' : '实时预览' }}</h2>
            <span class="muted">{{ finalPromptTokens }} tokens</span>
            <button
              class="ml-auto"
              v-if="!editing && currentPrompt"
              @click="
                draft = currentPrompt;
                editing = true;
              "
            >
              {{ en ? 'Edit' : '编辑成稿' }}
            </button>
          </div>
          <details v-if="s.scenario === 'rewrite'">
            <summary>{{ en ? 'Compare with original' : '对照原始提示词' }}</summary>
            <pre>{{ s.rawInput }}</pre>
          </details>
          <details v-if="s.versions.some((v) => v.content !== currentPrompt)">
            <summary>{{ en ? 'Compare with saved version' : '对比历史版本' }}</summary>
            <select v-model="compareId" class="my-2 w-full">
              <option value="">{{ en ? 'Latest different version' : '最近一次不同的版本' }}</option>
              <option v-for="v in s.versions" :key="v.id" :value="v.id">{{ v.label }}</option>
            </select>
            <div class="change">
              <div v-for="(line, i) in comparison.lines" :key="i" :class="line.type">
                {{ line.type === 'add' ? '+ ' : line.type === 'remove' ? '− ' : '  ' }}{{ line.text }}
              </div>
            </div>
          </details>
          <template v-if="editing">
            <textarea v-model="draft" rows="10" data-testid="final-edit" />
            <div class="bar">
              <button :disabled="!draft.trim()" @click="saveDraft">
                {{ en ? 'Save version' : '保存版本' }}</button
              ><button @click="editing = false">{{ en ? 'Cancel' : '取消' }}</button>
            </div>
          </template>
          <pre v-else-if="currentPrompt" data-testid="final" class="max-h-[32vh] overflow-auto">{{
            resolvedFinalPrompt
          }}</pre>
          <p v-else class="muted">
            {{
              project
                ? en
                  ? 'Select a feature, describe the change and accept the draft.'
                  : '点击功能节点，描述修改要求，采用建议后在这里查看成稿。'
                : en
                  ? 'Check sections on the tree.'
                  : '请先勾选要组合的节点。'
            }}
          </p>
          <div v-for="key in detectedVariables" :key="key" class="bar">
            <label>{{ key }}</label
            ><input
              class="flex-1 min-w-0"
              v-model="variableValues[key]"
              :placeholder="en ? 'Value for copy' : '复制时替换的值'"
            />
          </div>
          <p v-if="detectedVariables.length" class="muted">
            {{ en ? 'API reviews use placeholders, not their values.' : '优化和评分使用变量占位符。' }}
          </p>
          <div v-for="warning in issues" :key="warning.relation.id" class="text-amber-600">
            {{ warning.type }} · {{ warning.from.label }} → {{ warning.to.label }}
          </div>
          <div class="bar">
            <button @click="setAllChecked(true)">{{ en ? 'Select all' : '全选' }}</button
            ><button @click="setAllChecked(false)">{{ en ? 'Clear selection' : '清空勾选' }}</button>
            <span class="muted ml-auto">{{ treeCounts.checked }} / {{ treeCounts.total }}</span>
          </div>
          <div class="bar" v-if="s.versions.length">
            <select
              class="flex-1 min-w-0"
              :value="s.treeDirty ? '' : s.activeVersionId"
              @change="switchVersion(($event.target as HTMLSelectElement).value)"
            >
              <option value="" disabled>{{ en ? 'Version history' : '历史版本' }}</option>
              <option v-for="v in [...s.versions].reverse()" :key="v.id" :value="v.id">{{ v.label }}</option>
            </select>
            <button @click="s.treeDirty = true">{{ en ? 'Use tree' : '恢复树预览' }}</button>
          </div>
        </template>
      </section>
      <section v-if="!editing" class="part">
        <div class="bar">
          <h2>{{ en ? 'Optimize & evaluate' : '优化与评分' }}</h2>
          <select
            class="ml-auto"
            v-model="strategy"
            data-testid="strategy"
            :aria-label="en ? 'Optimization template' : '优化模板'"
          >
            <option v-for="[key, cn, us] in policies" :key="key" :value="key">{{ en ? us : cn }}</option>
          </select>
        </div>
        <p v-if="strategy === 'polish'" class="muted">
          {{ en ? 'Clarify the task and how to check the result. Keep the original voice and constraints.' : '保留原有语气与限制，补清任务目标和判断结果好坏的标准。' }}
        </p>
        <p v-if="s.scenario === 'rewrite' && eligible.length > 1" class="muted">
          {{ en ? 'Section requests include context from other selected, editable sections.' : '逐段处理和单段请求会附带其他已选、可编辑段落的上下文。' }}
        </p>
        <input
          v-model="instruction"
          data-testid="hint"
          class="w-full"
          :placeholder="
            en
              ? 'Optional revision, e.g. keep it under 200 words'
              : '补充优化要求，如保留术语、控制在 200 字以内'
          "
        />
        <div class="bar">
          <button
            class="primary"
            data-testid="optimize"
            :disabled="locked || disabled || !text.trim()"
            @click="run('optimize', [node])"
          >
            <Sparkles />{{
              node ? (en ? 'Optimize section' : '优化本段') : en ? 'Optimize prompt' : '优化全文'
            }}
          </button>
          <button data-testid="score" :disabled="disabled || !text.trim()" @click="run('score', [node])">
            <Gauge />{{ en ? 'Score' : '评分' }}
          </button>
        </div>
        <div class="bar">
          <button data-testid="batch" :disabled="disabled || !eligible.length" @click="batch()">
            <Layers />{{ en ? 'Optimize selected' : '逐段优化' }} · {{ eligible.length }}
          </button>
          <button data-testid="score-all" :disabled="disabled || !eligible.length" @click="batch(true)">
            {{ en ? 'Score selected' : '逐段评分' }}
          </button>
        </div>
        <details v-if="summary.length && !node" data-testid="scores" open>
          <summary>
            {{ en ? 'Section scores · lowest first' : '分段得分 · 低分优先' }} {{ summary.length }} /
            {{ eligible.length }}
          </summary>
          <div class="mt-2 grid gap-1 max-h-36 overflow-auto">
            <button v-for="item in summary" :key="item.id" @click="choose(item.id)">
              <span class="mr-auto truncate">{{ item.label }}</span
              ><b class="tabular-nums">{{ item.total }} / 100</b>
            </button>
          </div>
        </details>
        <p v-if="project" class="muted">
          {{ en ? 'Batch actions include edited prompts only.' : '批量处理仅包含已撰写并勾选的修改提示词。' }}
        </p>
        <div v-if="progress" role="status" class="bar">
          <Loader2 class="animate-spin" />{{ progress }}
          <button class="ml-auto" @click="cancel">{{ en ? 'Stop' : '停止' }}</button>
        </div>
        <p v-if="failure" role="alert" class="text-rose-600">{{ failure }}</p>
        <template v-if="review">
          <div class="bar">
            <strong data-testid="rating" class="text-base tabular-nums">{{ review.total }} / 100</strong
            ><span class="muted">{{ review.model }} · {{ review.source === 'score' ? (en ? 'Separate score' : '单独评分') : (en ? 'Model estimate' : '模型估分') }}</span>
          </div>
          <div
            v-for="[id, cn, us] in rubric"
            :key="id"
            class="grid grid-cols-[92px_1fr_44px] items-center gap-2"
          >
            <span>{{ en ? us : cn }}</span>
            <div class="rounded bg-[var(--bg-subtle)] overflow-hidden">
              <div class="h-1.5 bg-emerald-600" :style="{ width: review.marks[id] * 5 + '%' }" />
            </div>
            <span class="tabular-nums text-right">{{ review.marks[id] }}/20</span>
          </div>
          <p v-for="line in review.advice" :key="line" class="muted">{{ line }}</p>
          <button
            :disabled="disabled || locked"
            @click="
              instruction = review.advice.join(' ');
              run('optimize', [node]);
            "
          >
            {{ en ? 'Use feedback for next pass' : '按建议继续优化' }}
          </button>
        </template>
      </section>
      <section ref="suggestions" v-if="proposals.length" class="part" data-testid="suggestions">
        <div class="bar">
          <h2>{{ en ? 'Proposed revisions' : '待采用建议' }} · {{ proposals.length }}</h2>
          <button
            class="ml-auto"
            v-if="proposals.length > 1 && !proposals.some(p => p.warnings.length)"
            :disabled="disabled"
            data-testid="accept-all"
            @click="accept(proposals)"
          >
            {{ en ? 'Accept all' : '全部采用' }}
          </button>
        </div>
        <article v-for="p in proposals" :key="p.id ?? 'total'" class="space-y-2 py-2">
          <div class="bar">
            <strong>{{ p.label }}</strong>
            <span class="muted" data-testid="score-source">{{ p.verified ? (en ? 'Separate scores' : '单独复评') : (en ? 'Self-rated' : '生成时自评') }}</span>
            <span class="ml-auto tabular-nums">{{ p.before.total }} → {{ p.after.total }} / 100</span>
          </div>
          <p v-if="p.reason" class="muted" data-testid="reason">{{ p.reason }}</p>
          <p v-if="p.warnings.length" data-testid="constraint-warning" class="rounded-md bg-amber-50 px-3 py-2 text-amber-900">
            {{ en ? 'Check changed or missing wording before accepting individually' : '下列原文表述可能已改变或遗漏，请逐条核对后采用' }} · {{ p.warnings.join(' / ') }}
          </p>
          <p v-if="p.after.total < p.before.total" class="muted">
            {{ en ? 'The revision scored lower. Check the differences before accepting.' : '新稿分数下降，请查看分项和差异后再决定是否采用。' }}
          </p>
          <div class="change">
            <div
              v-for="(line, i) in computeLineDiff(p.before.text, p.after.text).lines"
              :key="i"
              :class="line.type"
            >
              {{ line.type === 'add' ? '+ ' : line.type === 'remove' ? '− ' : '  ' }}{{ line.text }}
            </div>
          </div>
          <p v-if="p.verified" class="muted">{{ en ? 'Same model, separate calls. Only the two texts were scored, without section context.' : '同一模型分别评分，未附带其他段落、历史建议或对方版本。' }}</p>
          <details>
            <summary>{{ en ? 'Scores & feedback' : '查看分项与建议' }}</summary>
            <p v-for="[id, cn, us] in rubric" :key="id">
              {{ en ? us : cn }} · {{ p.before.marks[id] }} → {{ p.after.marks[id] }}
            </p>
            <p>{{ p.before.advice.join(' ') }}</p>
            <p>{{ p.after.advice.join(' ') }}</p>
          </details>
          <div class="bar">
            <button data-testid="compare" :disabled="disabled" @click="trial = p">
              <Columns2 />{{ en ? 'A/B test' : 'A/B 试跑' }}
            </button>
            <button v-if="!p.verified" data-testid="rescore" :disabled="disabled" @click="rescore(p)">
              <Gauge />{{ en ? 'Score separately · 2 calls' : '单独复评 · 2 次请求' }}
            </button>
            <button class="primary" data-testid="accept" :disabled="disabled" @click="accept([p])">
              <Check />{{ en ? 'Accept' : '采用' }}</button
            ><button :disabled="disabled" @click="dismiss(p)">{{ en ? 'Discard' : '放弃' }}</button
            ><button v-if="p.id" @click="choose(p.id)">{{ en ? 'Locate' : '查看节点' }}</button>
          </div>
        </article>
      </section>
    </div>
    <div class="bar p-3 border-t border-[var(--border-hairline)]">
      <button class="primary" data-testid="copy" :disabled="!text.trim() || editing" @click="copy">
        <Copy />{{ node ? (en ? 'Copy section' : '复制本段') : en ? 'Copy prompt' : '复制成稿' }}
      </button>
      <button v-if="node" @click="emit('tab', 'total')">{{ en ? 'Preview' : '预览成稿' }}</button>
      <template v-else>
        <button :disabled="!text.trim() || editing" @click="exportFormattedPrompt()"><Download />MD</button
        ><button :disabled="editing" @click="exportFormattedPrompt('json')">JSON</button>
        <button :disabled="editing" @click="saveCurrentAsTemplate()">
          <Bookmark />{{ en ? 'Template' : '存为模板' }}
        </button>
      </template>
    </div>
  </section>
  <TrialDialog v-if="trial" :item="trial" :session="s" :stale="stale || disabled"
    @close="trial = undefined" @decide="decide" />
</template>
<style scoped>
.studio {
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.part {
  padding: 16px;
  border-bottom: 1px solid var(--border-hairline);
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}
.muted {
  color: var(--text-secondary);
}
h2 {
  font-size: 15px;
  font-weight: 600;
}
button,
select,
input,
textarea {
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 6px 10px;
  background: var(--bg-surface);
  color: var(--text-primary);
}
textarea {
  resize: vertical;
  font-size: 13px;
  line-height: 1.8;
}
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  transition: background 0.16s;
}
button:hover:not(:disabled),
button.active {
  background: var(--bg-subtle);
  border-color: var(--text-secondary);
}
button:disabled {
  opacity: 0.45;
}
button.primary {
  background: #047857;
  color: white;
  border-color: transparent;
}
button.primary:hover:not(:disabled) {
  background: #065f46;
}
button:active:not(:disabled) {
  transform: translateY(1px);
}
svg {
  height: 14px;
  width: 14px;
}
pre,
.change {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  font-size: 13px;
  line-height: 1.8;
}
.change div,
pre {
  padding: 6px 10px;
  background: var(--bg-subtle);
  border-radius: 6px;
}
.change .add {
  background: var(--accent-cheap-soft);
  color: var(--accent-cheap);
}
.change .remove {
  background: var(--accent-expensive-soft);
  text-decoration: line-through;
}
summary {
  cursor: pointer;
  color: var(--text-secondary);
}
</style>
