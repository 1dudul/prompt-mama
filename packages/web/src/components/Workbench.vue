<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { Check, CircleCheck, CircleDashed, Copy, Folder, ListChecks, Search, TriangleAlert, X } from 'lucide-vue-next';
import {
  allNodes, impactOf, readyTasks, nodePath, protectedPath, type Decision, type FeatureNode, type TaskStatus, type validateTree,
} from '@promptree/core';
import { useSession } from '@/composables/useSession';
import { useI18n } from '@/composables/useI18n';

const props = defineProps<{
  initialTab: 'tasks' | 'issues' | 'queue';
  pendingPrompt: boolean;
  issues: ReturnType<typeof validateTree>;
}>();
const emit = defineEmits<{ close: []; generate: []; 'open-mcp': []; 'open-workspace': [] }>();
const {
  activeSession: session, selectedNodeInfo, selectNode, addNode, deleteRelation, toggleNodeCheck,
  updateTask, statusToast, isDecomposing, copyNodePrompt,
} = useSession();
const { locale } = useI18n();
const tr = (zh: string, en: string) => locale.value === 'zh' ? zh : en;
const desktop = Boolean(window.promptree?.isElectron);
const statuses = computed<Record<TaskStatus, string>>(() => ({
  todo: tr('待执行', 'To do'), running: tr('执行中', 'Running'), blocked: tr('受阻', 'Blocked'),
  review: tr('待验收', 'In review'), accepted: tr('已验收', 'Accepted'),
}));
const decisions = computed<Record<Decision, string>>(() => ({
  auto: tr('交给 AI', 'AI discretion'), locked: tr('锁定需求', 'Locked'),
  excluded: tr('明确排除', 'Excluded'), undecided: tr('待讨论', 'Undecided'),
}));
const guidance = computed<Record<Decision, string>>(() => ({
  auto: tr('允许 AI 调整此项，可在画布中勾选。', 'AI can revise this item. Select it on the canvas to include it.'),
  locked: tr('保留此项。修改规格前请先解锁。', 'This item stays included. Unlock to edit its spec.'),
  excluded: tr('此分支不参与执行，请先更改决策再启用。', 'This branch is excluded. Change the decision to enable it.'),
  undecided: tr('此分支暂缓执行，等待你的决定。', 'This branch is on hold until you decide.'),
}));
const tabs = computed(() => [
  { id: 'tasks', title: tr('模块', 'Modules'), count: nodes.value.length },
  { id: 'issues', title: tr('需求检查', 'Checks'), count: props.issues.length },
  { id: 'queue', title: tr('可领取任务', 'Ready tasks'), count: ready.value.length },
] as const);
const dialog = ref<HTMLDialogElement>();
const detail = ref<HTMLElement>();
const tab = ref(props.initialTab);
const query = ref('');
const newTask = ref('');
const note = ref('');
const feedback = ref('');
const nodes = computed(() => allNodes(session.value.tree));
const selected = computed(() => nodes.value.filter(n => n.checked));
const accepted = computed(() => selected.value.filter(n => n.status === 'accepted').length);
const ready = computed(() => readyTasks(session.value.tree, session.value.relations));
const active = computed(() => selectedNodeInfo.value?.node ?? nodes.value[0]);
const decision = computed(() => active.value?.decision ?? 'auto');
const guardian = computed(() => active.value && nodePath(session.value.tree, active.value.id).slice(0, -1).find(n => !editAllowed(n)));
const matches = computed(() => {
  const q = query.value.trim().toLowerCase();
  return nodes.value.filter(n => !q || [n.label, n.assignee, n.id, ...(n.files ?? [])].some(s => s?.toLowerCase().includes(q)));
});
const impacted = computed(() => active.value ? impactOf(session.value.tree, session.value.relations, active.value.id) : []);
const impactedFiles = computed(() => [...new Set(impacted.value.flatMap(n => n.files ?? []))]);

onMounted(() => dialog.value?.showModal());

function inspect(node: FeatureNode) {
  note.value = '';
  query.value = '';
  selectNode(node.id);
  tab.value = 'tasks';
  void nextTick(() => detail.value?.scrollTo(0, 0));
}

function startTask() {
  const label = newTask.value.trim();
  if (!label || isDecomposing.value) return;
  if (!session.value.rawInput) session.value.rawInput = label;
  session.value.title = session.value.rawInput.slice(0, 30);
  addNode(null, label);
  inspect(session.value.tree[0]);
}

function save(event: Event, field: 'decision' | 'status' | 'assignee' | 'criteria' | 'files') {
  const input = event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const text = input.value.trim();
  const value = field === 'criteria' || field === 'files'
    ? [...new Set(text.split(/\r?\n/).map(line => line.trim()).filter(Boolean))] : text;
  updateTask(active.value.id, { [field]: value });
  // Restore the confirmed value if another decision prevents this change.
  const current = active.value[field];
  input.value = Array.isArray(current) ? current.join('\n') : current ?? (field === 'decision' ? 'auto' : field === 'status' ? 'todo' : '');
}

function editAllowed(node: FeatureNode) {
  return !node.decision || node.decision === 'auto';
}

function statusLabel(n: FeatureNode) {
  if (!n.checked) return editAllowed(n) ? tr('未勾选', 'Not selected') : decisions.value[n.decision!];
  return statuses.value[n.status ?? 'todo'];
}

function addNote() {
  if (!note.value.trim()) return;
  updateTask(active.value.id, {}, note.value.trim());
  note.value = '';
}

async function copyHandoff(n: FeatureNode) {
  if (!desktop) {
    await copyNodePrompt(n.id);
    return;
  }
  const agent = n.assignee?.trim() || 'agent-' + n.id;
  const args = JSON.stringify({ agent, nodeId: n.id, sessionId: session.value.id });
  const payload = tr(
    '通过 promptree MCP 调用 claim_task(' + args + ')。仅在领取成功后执行该模块。用 get_node_prompt 查询模块和验收标准，完成后用 report_task 保留同一组参数，补充 status="review"、message（实现和验证结果）及 files（变更文件列表）。遇阻则报告 status="blocked"，留给我验收。',
    'Use promptree MCP to call claim_task(' + args + '). Only proceed if the claim succeeds. Read get_node_prompt for the module and criteria, implement it and use report_task with the same arguments plus status="review", message (implementation and test results) and files (changed paths). Report status="blocked" if blocked. Leave acceptance to me.',
  );
  try {
    if (window.promptree?.copyText) await window.promptree.copyText(payload);
    else await navigator.clipboard.writeText(payload);
    feedback.value = n.label + tr(' 的领取指令已复制', ' · Instructions copied');
  } catch {
    feedback.value = tr('无法写入剪贴板，请检查浏览器权限。', 'Clipboard unavailable. Check browser permissions.');
  }
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="bench-title" @keydown.stop @close="emit('close')">
    <header class="flex items-center gap-3 px-5 py-4">
      <ListChecks class="w-5 h-5 shrink-0 text-emerald-600" />
      <h2 id="bench-title" class="text-base font-semibold shrink-0">{{ tr('任务工作台', 'Task workbench') }}</h2>
      <span class="truncate hidden sm:block">{{ session.title }}</span>
      <button class="ml-auto p-1 rounded-md hover:bg-[var(--bg-subtle)]" :aria-label="tr('关闭', 'Close')" @click="dialog?.close()">
        <X class="w-4 h-4" />
      </button>
    </header>
    <nav class="flex items-center gap-4 px-5 border-b border-[var(--border-hairline)]" :aria-label="tr('工作台视图', 'Workbench views')">
      <button v-for="item in tabs" :key="item.id" :aria-pressed="tab === item.id" @click="tab = item.id">
        {{ item.title }} <span class="tabular-nums" :class="{ warn: item.id === 'issues' && item.count }">{{ item.count }}</span>
      </button>
      <div class="ml-auto hidden sm:flex gap-2 items-center tabular-nums" v-if="selected.length">
        <progress :max="selected.length" :value="accepted" :aria-label="statuses.accepted" />
        {{ statuses.accepted }} {{ accepted }}/{{ selected.length }}
      </div>
    </nav>

    <div v-if="!nodes.length" class="empty">
      <p>{{ tr('从第一个模块开始，或导入本地项目。', 'Start with one module or map a local project.') }}</p>
      <form class="flex gap-2" @submit.prevent="startTask">
        <input v-model="newTask" :aria-label="tr('模块名称', 'Module name')" :placeholder="tr('模块名称', 'Module name')" />
        <button class="action primary" :disabled="!newTask.trim() || isDecomposing">{{ tr('新建', 'Create') }}</button>
      </form>
      <button class="action" @click="emit('open-workspace')"><Folder class="w-4 h-4" />{{ tr('从已有项目建树', 'Map an existing project') }}</button>
    </div>

    <div v-else-if="tab === 'tasks'" class="modules min-h-0 flex-1">
      <aside class="flex flex-col min-h-0">
        <label class="relative px-3 py-3">
          <Search class="absolute top-[21px] left-[21px] w-3.5 h-3.5" />
          <input v-model="query" class="!pl-7" type="search" :aria-label="tr('搜索模块', 'Find modules')" :placeholder="tr('搜索模块、文件或负责人', 'Module, file or owner')" />
        </label>
        <div class="overflow-y-auto pb-3">
          <button v-for="n in matches" :key="n.id" class="row" :aria-current="n.id === active.id" @click="inspect(n)">
            <CircleCheck v-if="n.status === 'accepted' && n.checked" class="w-4 h-4 text-emerald-600" />
            <CircleDashed v-else class="w-4 h-4" :class="{ 'opacity-40': !n.checked }" />
            <span class="min-w-0">
              <b class="block truncate font-medium">{{ n.label }}</b>
              <span class="block truncate mt-0.5 text-[11px]" :class="{ warn: n.status === 'blocked' }">
                {{ statusLabel(n) }}{{ n.assignee ? ' · ' + n.assignee : '' }}
              </span>
            </span>
          </button>
          <p v-if="!matches.length" class="px-4">{{ tr('没有匹配的模块', 'No matching modules') }}</p>
        </div>
      </aside>
      <section ref="detail" class="scroll space-y-4" :key="active.id" :aria-label="active.label">
        <div>
          <span v-if="selectedNodeInfo && selectedNodeInfo.path.length > 1">{{ selectedNodeInfo.path.slice(0, -1).join(' / ') }}</span>
          <div class="flex items-center justify-between gap-3">
            <h3>{{ active.label }}</h3>
            <label class="flex items-center gap-2 shrink-0">
              <input type="checkbox" class="accent-emerald-600" :checked="active.checked" :disabled="!!guardian || !editAllowed(active)" @change="toggleNodeCheck(active.id)" />
              {{ tr('纳入执行', 'Include') }}
            </label>
          </div>
          <p class="mt-2 whitespace-pre-wrap">{{ active.prompt }}</p>
          <details v-if="active.originalPrompt && active.originalPrompt !== active.prompt" class="mt-2">
            <summary>{{ tr('初始需求', 'Original spec') }}</summary>
            <p class="whitespace-pre-wrap mt-2">{{ active.originalPrompt }}</p>
          </details>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <label>{{ tr('需求决策', 'Decision') }}
            <select :disabled="!!guardian" :value="decision" @change="save($event, 'decision')">
              <option v-for="(label, id) in decisions" :key="id" :value="id">{{ label }}</option>
            </select>
          </label>
          <label>{{ tr('执行状态', 'Status') }}
            <select :value="active.status ?? 'todo'" :disabled="!active.checked" @change="save($event, 'status')">
              <option v-for="(label, id) in statuses" :key="id" :value="id">{{ label }}</option>
            </select>
          </label>
          <button v-if="guardian" class="col-span-2 text-left underline" @click="inspect(guardian)">{{ tr('继承自上级模块，点击调整', 'Inherited. Edit parent') }} · {{ guardian.label }}</button>
          <p v-else class="col-span-2 -mt-1">{{ guidance[decision] }}</p>
          <label class="col-span-2">{{ tr('验收标准', 'Acceptance criteria') }}
            <textarea rows="3" :value="active.criteria?.join('\n')" :disabled="!!guardian || !editAllowed(active)" :placeholder="tr('每行写一项可验证的结果', 'One verifiable outcome per line')" @change="save($event, 'criteria')" />
          </label>
          <label class="col-span-2">{{ tr('负责人或 Agent 名称', 'Owner or agent name') }}
            <input :value="active.assignee" :placeholder="tr('暂未分配', 'Unassigned')" @change="save($event, 'assignee')" />
          </label>
          <label class="col-span-2">{{ tr('关联文件', 'Related files') }}
            <textarea rows="2" :value="active.files?.join('\n')" :placeholder="tr('每行一个项目相对路径', 'One project-relative path per line')" @change="save($event, 'files')" />
          </label>
        </div>
        <div class="split">
          <h4>{{ tr('变更影响', 'Change impact') }} · {{ impacted.length }}</h4>
          <div v-if="impacted.length" class="flex flex-wrap gap-1.5">
            <button v-for="n in impacted" :key="n.id" class="action" @click="inspect(n)">{{ n.label }}</button>
          </div>
          <p v-else>{{ tr('没有发现关联的受影响模块。', 'No affected modules found.') }}</p>
          <p v-if="impactedFiles.length" class="mt-2 font-mono">{{ impactedFiles.join(' · ') }}</p>
        </div>
        <div class="split">
          <h4>{{ tr('执行与修改记录', 'Activity') }}</h4>
          <form class="flex gap-2 mb-4" @submit.prevent="addNote">
            <input v-model="note" :aria-label="tr('执行备注', 'Activity note')" :placeholder="tr('记录执行结果或验收意见', 'Record results or review feedback')" />
            <button class="action" :disabled="!note.trim()">{{ tr('记录', 'Add note') }}</button>
          </form>
          <ol v-if="active.history?.length" class="space-y-3">
            <li v-for="(event, i) in [...active.history].reverse()" :key="i">
              <b>{{ event.actor }}</b> {{ new Date(event.at).toLocaleString() }} · {{ event.status ? statuses[event.status] : tr('修改', 'Edited') }}
              <p class="mt-1 whitespace-pre-wrap">{{ event.message }}</p>
              <p v-if="event.files?.length" class="font-mono">{{ event.files.join(' · ') }}</p>
            </li>
          </ol>
          <p v-else>{{ tr('暂无记录', 'No activity yet') }}</p>
        </div>
      </section>
    </div>

    <section v-else-if="tab === 'issues'" class="scroll flex-1">
      <div v-if="!issues.length" class="empty h-full">
        <CircleCheck class="w-7 h-7 text-emerald-600" />
        {{ tr('未发现缺失依赖、互斥或循环依赖。', 'No missing dependencies, conflicts or cycles found.') }}
      </div>
      <article v-for="issue in issues" :key="issue.relation.id" class="issue">
        <div class="flex items-center gap-2 warn">
          <TriangleAlert class="w-4 h-4 shrink-0" />
          <b>{{ issue.type === 'depends' ? tr('缺失依赖', 'Missing prerequisite') : issue.type === 'cycle' ? tr('循环依赖', 'Dependency cycle') : tr('互斥选项', 'Conflicting choices') }}</b>
        </div>
        <p>
          <button class="underline" @click="inspect(issue.from)">{{ issue.from.label }}</button>
          {{ issue.type === 'conflict' ? tr('与以下模块互斥', 'conflicts with') : tr('依赖', 'requires') }}
          <button class="underline" @click="inspect(issue.to)">{{ issue.to.label }}</button>
          {{ issue.relation.label ? ' · ' + issue.relation.label : '' }}
        </p>
        <div class="flex flex-wrap gap-2">
          <button v-if="issue.type === 'depends' && !protectedPath(session.tree, issue.to.id)" class="action primary" @click="toggleNodeCheck(issue.to.id)">
            {{ tr('启用依赖', 'Include prerequisite') }}
          </button>
          <template v-if="issue.type === 'conflict'">
            <button v-for="n in [issue.from, issue.to]" :key="n.id" class="action" :disabled="protectedPath(session.tree, n.id)" @click="toggleNodeCheck(n.id)">
              {{ tr('取消勾选', 'Deselect') }} · {{ n.label }}
            </button>
          </template>
          <button class="action" @click="inspect(issue.to)">{{ tr('调整决策', 'Review decision') }}</button>
          <button class="action" @click="deleteRelation(issue.relation.id)">{{ tr('移除此关系', 'Remove this link') }}</button>
        </div>
      </article>
    </section>

    <section v-else class="scroll flex-1">
      <div class="flex items-center gap-4 justify-between mb-3">
        <h3>{{ tr('交给多个 Agent 执行', 'Delegate to agents') }}</h3>
        <button class="action" @click="emit('open-mcp')">{{ tr('连接 MCP', 'Connect MCP') }}</button>
      </div>
      <p v-if="desktop">{{ tr('桌面端连接 MCP 后，将不同模块的指令分别发给 Agent。领取成功后开始执行，Agent 通过 report_task 回传结果。请在「模块」中验收，通过后解锁依赖任务和上级集成任务。', 'Connect MCP on desktop and send separate task instructions to each agent. Agents start after a successful claim and report results via report_task. Accept their work under Modules to unlock dependents and parent integration tasks.') }}</p>
      <p v-else>{{ tr('网页版可复制各模块的提示词，分发给不同 Agent，再手动更新状态与验收结果。桌面版支持通过 MCP 领取任务并回传进展。', 'On the web, copy module prompts for separate agents and update status and acceptance manually. Use the desktop app for MCP task claims and progress reports.') }}</p>
      <div class="split mt-4">
        <p v-if="!ready.length">{{ tr('暂无可领取的任务。请检查需求、执行状态与待验收模块。', 'Nothing ready. Check dependencies, task status and pending reviews.') }}</p>
        <div v-for="n in ready" :key="n.id" class="flex items-center gap-3 py-3 border-b border-[var(--border-hairline)]">
          <button class="flex-1 min-w-0 text-left" @click="inspect(n)">
            <b class="block truncate">{{ n.label }}</b>
            <span class="block truncate">{{ n.assignee || tr('未分配', 'Unassigned') }} · {{ n.id }}</span>
          </button>
          <button class="action" @click="copyHandoff(n)"><Copy class="w-3.5 h-3.5" />{{ desktop ? tr('复制领取指令', 'Copy handoff') : tr('复制提示词', 'Copy prompt') }}</button>
        </div>
      </div>
    </section>
    <footer class="flex items-center gap-3 px-5 py-3 border-t border-[var(--border-hairline)]">
      <span role="status" class="truncate">{{ statusToast || (tab === 'queue' && feedback) || tr('离开字段时自动保存', 'Changes save when you leave a field') }}</span>
      <button v-if="pendingPrompt" class="action primary ml-auto" :disabled="!selected.length" @click="emit('generate')">
        {{ issues.length ? tr('保留提醒并生成', 'Generate with warnings') : tr('生成提示词', 'Generate prompt') }}
      </button>
      <button v-else class="action primary ml-auto" @click="dialog?.close()"><Check class="w-4 h-4" />{{ tr('完成', 'Done') }}</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog {
  margin: auto;
  width: min(920px, 96vw);
  height: min(730px, 92dvh);
  border: 1px solid var(--border-hairline);
  border-radius: 14px;
  padding: 0;
  overflow: hidden;
  font-size: 12px;
  background: var(--bg-surface);
  color: var(--text-secondary);
  box-shadow: 0 16px 64px rgb(0 0 0 / 18%);
}
dialog[open] { display: flex; flex-direction: column; }
dialog::backdrop { background: rgb(0 0 0 / 34%); }
h2, h3, h4, b { color: var(--text-primary); }
h3 { font-size: 15px; font-weight: 600; }
h4 { margin-bottom: 8px; font-weight: 600; }
nav button { padding: 0 0 10px; border-bottom: 2px solid transparent; }
nav button[aria-pressed='true'] { color: var(--text-primary); border-color: var(--accent-cheap); font-weight: 600; }
progress { width: 84px; height: 6px; border-radius: 3px; overflow: hidden; accent-color: var(--accent-cheap); }
progress::-webkit-progress-bar { background: var(--border-hairline); }
progress::-webkit-progress-value { background: var(--accent-cheap); }
.modules { display: grid; grid-template-columns: 30% 1fr; grid-template-rows: minmax(0, 1fr); }
aside { border-right: 1px solid var(--border-hairline); background: var(--bg-canvas); }
.row { display: grid; grid-template-columns: 16px minmax(0, 1fr); text-align: left; gap: 10px; width: 100%; padding: 10px 16px; align-items: center; }
.row:hover, .action:hover { background: var(--bg-subtle); }
.row[aria-current='true'] { background: var(--accent-cheap-soft); box-shadow: inset 3px 0 var(--accent-cheap); }
.scroll { overflow-y: auto; min-width: 0; min-height: 0; padding: 20px 24px; overflow-wrap: anywhere; }
.empty { display: flex; flex: 1; flex-direction: column; gap: 16px; justify-content: center; align-items: center; padding: 20px; }
.split, .issue + .issue { border-top: 1px solid var(--border-hairline); padding-top: 16px; }
.issue { display: grid; gap: 12px; margin-bottom: 20px; }
.warn, .warn b { color: #a55700; }
:global(.dark) .warn, :global(.dark) .warn b { color: #fcc062; }
input:not([type=checkbox]), textarea, select {
  display: block;
  padding: 6px 9px;
  width: 100%;
  min-width: 0;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 12px;
  line-height: 18px;
}
label > textarea, label > select, label > input:not([type]) { margin-top: 4px; }
.action { display: inline-flex; gap: 6px; align-items: center; flex-shrink: 0; border: 1px solid var(--border-strong); border-radius: 6px; padding: 6px 10px; color: var(--text-primary); }
.primary { background: var(--text-primary); color: var(--bg-surface); border-color: var(--text-primary); }
.primary:hover { background: var(--text-primary); opacity: .88; }
:disabled { opacity: .6; cursor: not-allowed; }
textarea:disabled { opacity: 1; background: var(--bg-canvas); color: var(--text-secondary); }
summary { cursor: pointer; font-weight: 500; }
@media (max-width: 640px) {
  .modules { grid-template-columns: minmax(0, 1fr); grid-template-rows: min(26dvh, 175px) minmax(0, 1fr); }
  aside { border: none; border-bottom: 1px solid var(--border-hairline); }
  .scroll { padding: 14px; }
  nav { padding-inline: 12px; gap: 10px; }
  .action { max-width: 100%; }
}
</style>
