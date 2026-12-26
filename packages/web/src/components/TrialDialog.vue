<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { Check, Copy, Play, RotateCcw, Square, X } from 'lucide-vue-next';
import {
  applyPromptVariables, extractPromptVariables, inspectAnswer, rubric, suggestTrialRules,
  trialTemplates, type SessionRecord,
} from '@promptree/core';
import { useSettings } from '@/composables/useSettings';
import type { Proposal } from '@/composables/useOptimizer';
import { sharedLlmClient } from '@/utils/transport';

const props = defineProps<{ item: Proposal; session: SessionRecord; stale: boolean }>();
const emit = defineEmits<{ close: []; decide: [useRevision: boolean] }>();
const { settings, hasValidModelConfig } = useSettings();
const en = computed(() => settings.locale === 'en');
const dialog = ref<HTMLDialogElement>();
const { before, after, id } = props.item;
const pair = trialTemplates(props.session, before.text, after.text, id);
const names = [...new Set([pair.a, pair.b].flatMap(extractPromptVariables))];
const values = reactive<Record<string, string>>(Object.create(null));
const sample = ref('');
const rules = reactive(suggestTrialRules(pair.a));
const prompts = computed(() => [pair.a, pair.b].map(text => {
  const resolved = applyPromptVariables(text, values);
  return sample.value.trim() ? resolved + '\n\n' + (en.value ? 'Input' : '输入材料') + '\n' + sample.value : resolved;
}));
const repeated = computed(() => names.filter(name => {
  if ((values[name]?.length ?? 0) < 50) return false;
  return [pair.a, pair.b].some(text => [...text.matchAll(/\{\{([^{}\r\n]+)\}\}/g)]
    .filter(match => match[1].trim() === name).length > 1);
}));
const missing = computed(() => names.some(name => !values[name]?.trim()));
const sides = [before, after];
const empty = () => ({ state: 'idle' as 'idle' | 'pending' | 'done' | 'error' | 'stopped', text: '', elapsed: 0, error: '' });
const answers = ref([empty(), empty()]);
const checks = computed(() => answers.value.map(result => inspectAnswer(result.text, rules)));
const invalidRules = computed(() => [rules.maxChars, rules.paragraphs].some(n =>
  n != null && String(n) !== '' && (!Number.isSafeInteger(n) || n < 1)
));
const done = computed(() => answers.value.every(r => r.state === 'done'));
const running = computed(() => answers.value.some(r => r.state === 'pending'));
const attempted = computed(() => answers.value.some(r => r.state !== 'idle'));
const copied = ref(-1);
const copyFailed = ref(false);
let controller: AbortController | undefined;
function stop() { controller?.abort(); }
onMounted(() => dialog.value?.showModal());
onUnmounted(stop);
watch(() => props.stale, changed => { if (changed) stop(); });
watch(prompts, () => {
  stop();
  answers.value = [empty(), empty()];
  copied.value = -1;
  copyFailed.value = false;
}, { flush: 'sync' });
async function run(indices: number[]) {
  if (missing.value || running.value || props.stale || !hasValidModelConfig()) return;
  const model = { ...settings.model };
  controller = new AbortController();
  const { signal } = controller;
  copied.value = -1;
  copyFailed.value = false;
  await Promise.all(indices.map(async i => {
    answers.value[i] = empty();
    const result = answers.value[i];
    result.state = 'pending';
    const start = performance.now();
    try {
      const text = await sharedLlmClient.stream(model, [{ role: 'user', content: prompts.value[i] }], {
        signal, onChunk(delta) { result.text += delta; },
      });
      signal.throwIfAborted();
      if (!text.trim()) throw Error(en.value ? 'Empty answer' : '没有返回回答');
      result.text = text;
      result.state = 'done';
    } catch (error) {
      result.state = signal.aborted ? 'stopped' : 'error';
      if (!signal.aborted) {
        const message = (error as Error).message;
        const status = message.match(/HTTP \d{3}/)?.[0];
        result.error = status || (en.value ? 'Check the connection and model.' : '请检查网络或模型配置。');
      }
    } finally {
      result.elapsed = (performance.now() - start) / 1000;
    }
  }));
}
async function copyAnswer(i: number) {
  copyFailed.value = false;
  try {
    const text = answers.value[i].text;
    if (window.promptree?.copyText) await window.promptree.copyText(text);
    else await navigator.clipboard.writeText(text);
    copied.value = i;
  } catch { copyFailed.value = true; }
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" data-testid="trial" aria-labelledby="trial-title" @keydown.stop @cancel.prevent="emit('close')">
      <header class="row">
        <h2 id="trial-title">{{ en ? 'A/B test' : 'A/B 试跑' }}</h2>
        <span class="truncate flex-1">{{ item.label }} · {{ settings.model.model }}</span>
        <button data-testid="trial-close" :aria-label="en ? 'Close' : '关闭试跑'" @click="emit('close')"><X /></button>
      </header>
      <main>
        <div class="inputs">
          <label v-for="name in names" :key="name">{{ name }}
            <textarea v-model="values[name]" data-testid="trial-value" rows="1" :disabled="running"
              :placeholder="en ? 'Required for both prompts' : '两版共用，必填'" />
          </label>
          <label class="grow">{{ en ? 'Shared input' : '共用测试材料' }}
            <textarea v-model="sample" data-testid="trial-sample" :disabled="running" rows="1"
              :placeholder="en ? 'Optional, appended to both prompts' : '选填，追加到两版提示词末尾'" />
          </label>
        </div>
        <div class="row rules">
          <strong>{{ en ? 'Local checks' : '本地检查' }}</strong>
          <label>{{ en ? 'Max chars' : '最多字数' }} <input type="number" min="1" step="1" v-model.number="rules.maxChars" data-testid="trial-max" placeholder="—" /></label>
          <label>{{ en ? 'Paragraphs' : '段数' }} <input type="number" min="1" step="1" v-model.number="rules.paragraphs" data-testid="trial-paragraphs" placeholder="—" /></label>
          <label><input type="checkbox" v-model="rules.json" data-testid="trial-json" /> JSON</label>
          <small v-if="invalidRules" role="alert" class="warn">{{ en ? 'Enter positive whole numbers or clear the fields.' : '检查条件请填正整数或留空。' }}</small>
          <small v-else>{{ en ? 'Excludes whitespace. Each nonempty line counts as a paragraph.' : '不计空白，每个非空行算一段。可修改检查条件。' }}</small>
        </div>
        <p v-if="repeated.length" class="warn" data-testid="trial-repeat">
          {{ en ? 'Long input appears more than once. Review the previews before sending.' : '长材料被多次引用，发送前请核对两版预览。' }} {{ repeated.join(' / ') }}
        </p>
        <p v-if="pair.combined" class="note">{{ en ? 'Both prompts include other selected sections. Only this section changes. Scores refer to the section.' : '两版均包含其他勾选段落，仅替换本段。下方评分针对本段。' }}</p>
        <p v-if="item.warnings.length" class="warn">{{ en ? 'Check the revised wording' : '请核对可能改变的要求' }} · {{ item.warnings.join(' / ') }}</p>
        <div class="columns">
          <section v-for="(side,i) in sides" :key="i" :data-testid="'trial-side-' + i">
            <div class="row heading">
              <b>{{ i ? 'B' : 'A' }}</b><h3>{{ i ? (en ? 'Revision' : '润色稿') : (en ? 'Original' : '原文') }}</h3>
              <small class="ml-auto">{{ item.verified ? (en ? 'Separate prompt score' : '提示词复评') : (en ? 'Prompt self-rating' : '提示词自评') }}</small>
              <strong>{{ side.total }} / 100</strong>
            </div>
            <details>
              <summary>{{ en ? 'Five dimensions and feedback' : '五维评分与建议' }}</summary>
              <div class="row marks">
                <span v-for="[key,zh,us] in rubric" :key="key">{{ en ? us : zh }} <strong>{{ side.marks[key] }}</strong></span>
              </div>
              <p v-for="line in side.advice" :key="line" class="note">{{ line }}</p>
            </details>
            <pre class="prompt" data-testid="trial-prompt">{{ prompts[i] }}</pre>
            <div class="answer-block">
              <div class="row answer-heading">
                <strong>{{ en ? 'Answer' : '模型回答' }}</strong>
                <small v-if="answers[i].state === 'pending'" role="status">{{ en ? 'Generating…' : '生成中…' }}</small>
                <template v-if="answers[i].state === 'done'">
                  <small>{{ answers[i].elapsed.toFixed(1) }} s</small>
                  <button class="ml-auto" data-testid="trial-copy" @click="copyAnswer(i)">
                    <Check v-if="copied === i" /><Copy v-else />{{ copied === i ? (en ? 'Copied' : '已复制') : (en ? 'Copy answer' : '复制回答') }}
                  </button>
                </template>
              </div>
              <div v-if="answers[i].state === 'done' && !invalidRules" class="row metrics" data-testid="trial-checks">
                <span :class="{ pass: checks[i].lengthOK, warn: checks[i].lengthOK === false }">
                  {{ checks[i].chars }} {{ en ? 'chars' : '字' }}{{ rules.maxChars ? (checks[i].lengthOK ? ' ✓' : ' ×') : '' }}
                </span>
                <span :class="{ pass: checks[i].paragraphsOK, warn: checks[i].paragraphsOK === false }">
                  {{ checks[i].paragraphs }} {{ en ? 'paragraphs' : '段' }}{{ rules.paragraphs ? (checks[i].paragraphsOK ? ' ✓' : ' ×') : '' }}
                </span>
                <span v-if="rules.json" :class="checks[i].json ? 'pass' : 'warn'">JSON {{ checks[i].json ? '✓' : '×' }}</span>
              </div>
              <div v-if="['error', 'stopped'].includes(answers[i].state)" class="row warn" role="alert">
                {{ answers[i].state === 'stopped' ? (en ? 'Stopped' : '已停止') : (en ? 'Failed' : '请求失败') }} {{ answers[i].error }}
                <button data-testid="trial-retry" :disabled="running || stale" @click="run([i])"><RotateCcw />{{ en ? 'Retry this side' : '仅重试本侧' }}</button>
              </div>
              <pre v-if="answers[i].text" class="answer" data-testid="trial-answer">{{ answers[i].text }}</pre>
              <p v-else-if="answers[i].state === 'idle'" class="note">{{ en ? 'Run to see the answer here.' : '试跑后在这里查看实际回答。' }}</p>
            </div>
          </section>
        </div>
      </main>
      <footer>
        <p v-if="stale" class="warn" role="alert">{{ en ? 'Draft or model changed. Generate a new revision.' : '原稿或模型已变化，请重新生成建议。' }}</p>
        <p v-else-if="!hasValidModelConfig()" role="alert">{{ en ? 'Configure an API first.' : '请先配置 API。' }}</p>
        <p v-else-if="copyFailed" role="alert">{{ en ? 'Copy failed' : '复制失败' }}</p>
        <p v-else>{{ en ? 'Sends both previews with test values to the selected model. Closing clears test inputs and answers.' : '试跑会将两版预览及测试值发送给当前模型。关闭后清除测试输入和回答。' }}</p>
        <div class="row">
          <button v-if="running" data-testid="trial-stop" @click="stop"><Square />{{ en ? 'Stop' : '停止试跑' }}</button>
          <button v-else :class="{ primary: !done }" data-testid="trial-run" :disabled="stale || missing || invalidRules || !hasValidModelConfig()" @click="run([0,1])">
            <Play />{{ attempted ? (en ? 'Run again' : '重新试跑') : (en ? 'Run both' : '开始试跑') }} · {{ en ? '2 calls' : '2 次请求' }}
          </button>
          <template v-if="done">
            <button class="ml-auto" data-testid="trial-keep" :disabled="stale" @click="emit('decide', false)">{{ en ? 'Keep original' : '保留原文' }}</button>
            <button class="primary" data-testid="trial-accept" :disabled="stale" @click="emit('decide', true)"><Check />{{ en ? 'Accept revision' : '采用润色稿' }}</button>
          </template>
        </div>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog { margin:auto; padding:0; border:1px solid var(--border-strong); border-radius:16px; width:min(1150px,96vw); max-width:96vw; max-height:94vh; background:var(--bg-surface); color:var(--text-primary); font-size:13px; box-shadow:0 24px 90px #0002; }
dialog[open] { display:flex; flex-direction:column; }
dialog::backdrop { background:#13182066; }
header, footer { padding:14px 22px; }
header { border-bottom:1px solid var(--border-hairline); }
footer { border-top:1px solid var(--border-hairline); }
footer p { margin-bottom:10px; }
main { overflow:auto; padding:18px 22px; }
.row, .inputs { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
h2, h3, strong { font-weight:600; }
h2 { font-size:18px; }
h3 { font-size:15px; }
small, header span, footer p, summary, .note { color:var(--text-secondary); font-size:12px; }
.inputs label { flex:1 1 160px; min-width:0; font-weight:500; }
.inputs .grow { flex-grow:2; }
textarea, input[type=number], button { color:inherit; background:var(--bg-surface); border:1px solid var(--border-strong); border-radius:8px; padding:6px 10px; }
textarea { display:block; width:100%; margin-top:5px; resize:vertical; font-weight:400; }
input[type=number] { width:78px; padding:3px 6px; }
input[type=checkbox] { vertical-align:middle; accent-color:#047857; }
button { display:inline-flex; align-items:center; gap:6px; font-weight:500; }
button:hover:not(:disabled) { border-color:var(--text-secondary); }
button:disabled { opacity:.48; }
button.primary { background:#047857; border-color:transparent; color:white; }
button.primary:hover { background:#065f46; }
svg { width:15px; height:15px; }
.rules { margin:15px 0; gap:14px; }
.columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
section { border:1px solid var(--border-strong); border-radius:12px; padding:16px; min-width:0; }
.heading b { background:var(--bg-subtle); border-radius:6px; padding:3px 8px; }
section:last-child .heading b, .pass { color:var(--accent-cheap); background:var(--accent-cheap-soft); }
summary { cursor:pointer; }
details, .note, .warn { margin:9px 0; overflow-wrap:anywhere; }
.marks { margin-top:6px; font-size:12px; }
pre { white-space:pre-wrap; overflow-wrap:anywhere; font:inherit; line-height:1.8; }
.prompt { padding:10px 12px; border-radius:8px; background:var(--bg-subtle); max-height:160px; overflow:auto; }
.answer-heading { min-height:36px; margin:14px 0 6px; }
.answer { font-size:14px; }
.metrics { margin:6px 0 12px; gap:6px; font-variant-numeric:tabular-nums; }
.metrics span { padding:2px 7px; border-radius:5px; margin:0; }
.warn { color:var(--accent-expensive); background:var(--accent-expensive-soft); }
@media(min-width:761px) {
  .columns { row-gap:0; }
  section { display:grid; grid-row:span 4; grid-template-rows:subgrid; }
  .prompt { align-self:stretch; max-height:130px; }
}
@media(max-width:760px) { .columns { grid-template-columns:1fr; } header, footer, main { padding:12px; } .row { gap:6px; } }
</style>
