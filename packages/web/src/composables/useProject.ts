import { computed, onUnmounted, ref, watch } from 'vue';
import {
  allNodes, applyFeaturePatch, buildLocalProjectTree, compareSources, editRequest,
  extractJsonObject, mergeLocalMap, protectedPath, refreshRequest, revisions, sourceContext,
  type ProjectAssistant, type FeatureNode, type WorkspaceContext,
} from '@promptree/core';
import { askProjectAI, assistantName, projectAssistant, stopProjectAI } from './projectAI';
import { useSettings } from './useSettings';
import { useWorkspace } from './useWorkspace';
import { useSession } from './useSession';
import { useI18n } from './useI18n';

interface Edit { path: string; before: string; after: string }
const job = ref<'map' | 'refresh' | 'edit' | 'apply' | ''>('');
const step = ref('');
const issue = ref('');
const editing = ref('');
const report = ref('');
const proposal = ref<{nodeId: string; edits: Edit[]; revisions: Record<string,string>} | null>(null);
let pending = false;

export function useProject() {
  const {activeSession, invalidateGraphHistory, notify} = useSession();
  const {workspace,readSourceFiles} = useWorkspace();
  const {locale} = useI18n();
  const en = computed(() => locale.value === 'en');
  const project = computed(() => activeSession.value.project);
  const connected = computed(() => !!window.promptree && !!project.value?.root && project.value.root === workspace.value?.rootPath);
  const bridge = window.promptree;

  const { settings, hasValidModelConfig } = useSettings();
  const assistant = computed(() => projectAssistant(project.value));
  const label = computed(() => assistantName(assistant.value));
  const modelChanged = computed(() => assistant.value === 'model' && project.value?.modelRevision !== settings.modelRevision);
  const stop = stopProjectAI;
  function chooseAssistant(provider: ProjectAssistant) {
    const link = project.value;
    if (!link || job.value || proposal.value) return;
    if (provider === 'model' && !hasValidModelConfig()) {
      notify(en.value ? 'Configure a model in Settings first.' : '请先在设置中配置模型。');
      return;
    }
    if (link.mode === 'local') link.editor = provider;
    else link.mode = provider;
    link.modelRevision = provider === 'model' ? settings.modelRevision : undefined;
    settings.projectAssistant = provider;
    issue.value = report.value = editing.value = '';
  }
  function finish() {
    job.value = '';
    step.value = '';
    if (pending) { pending = false; setTimeout(() => void refresh(), 350); }
  }

  async function refresh(force = false) {
    const session = activeSession.value, link = session.project;
    if (!bridge || !link || !connected.value || (link.paused && !force)) return;
    if (job.value) { pending = true; return; }
    job.value = 'refresh';
    if (force || !editing.value) issue.value = '';
    const valid = () => activeSession.value === session && connected.value && (!link.paused || force);
    try {
      const ctx = await bridge.rescanWorkspace(link.root);
      if (!ctx) throw new Error(en.value ? 'Project unavailable' : '项目不可用，请检查目录');
      if (!valid()) return;
      const next = revisions(ctx), delta = compareSources(link.revisions,next);
      if (!delta.changed.length) {
        if (force) notify(en.value ? 'Already current' : '已是最新');
        return;
      }
      if (link.mode === 'local') {
        const files = await readSourceFiles(ctx,new AbortController().signal);
        if (!valid()) return;
        mergeLocalMap(session,delta,buildLocalProjectTree(files,locale.value));
      } else {
        const affected = new Set(delta.changed);
        for (const n of allNodes(session.tree)) {
          if (n.files?.some(p => delta.changed.includes(p))) n.files.forEach(p => affected.add(p));
        }
        const sources = await readSourceFiles({...ctx,files:ctx.files.filter(f=>affected.has(f.path))},new AbortController().signal);
        if (!valid()) return;
        const prompt = refreshRequest(session.tree,delta,Object.keys(next),locale.value) + sourceContext(sources);
        const response = await askProjectAI(link.mode,link.root,prompt,link.modelRevision);
        if (!valid()) return;
        applyFeaturePatch(session.tree,delta,Object.keys(next),response);
      }
      const selected = new Set(workspace.value?.files.filter(f=>f.included).map(f=>f.path));
      for (const file of ctx.files) {
        file.included = selected.has(file.path);
        if (file.included && file.content === undefined) file.content = await bridge.readWorkspaceFile(link.root,file.path) ?? undefined;
      }
      if (!valid()) return;
      workspace.value = ctx;
      invalidateGraphHistory();
      link.changes = delta.changed;
      link.revisions = next;
      session.updatedAt = link.syncedAt = Date.now();
      session.treeDirty = true;
      notify(en.value ? 'Project map updated' : '功能树已同步');
    } catch (e) {
      if (session === activeSession.value) { issue.value = String(e); link.paused = true; }
    } finally { finish(); }
  }

  async function edit(node: FeatureNode, request: string, direct: boolean) {
    const session = activeSession.value, link = session.project;
    if (!bridge || job.value || !link || !connected.value || !request.trim()) return;
    const valid = () => activeSession.value === session && connected.value;
    job.value = 'edit';
    editing.value = node.id;
    issue.value = report.value = '';
    proposal.value = null;
    try {
      const ctx = await bridge.rescanWorkspace(link.root);
      if (!ctx || !valid()) throw new Error('Project unavailable');
      const files = new Set(allNodes([node]).flatMap(n=>n.files ?? []));
      const subset: WorkspaceContext = {...ctx,files:ctx.files.filter(f => files.has(f.path) && f.size <= 81920)};
      const sources = (await readSourceFiles(subset,new AbortController().signal)).filter(f => f.content);
      if (!valid()) return;
      const prompt = editRequest(session,node.id,request,locale.value);
      if (!sources.length) throw new Error(en.value ? 'No linked source files up to 80 KB.' : '没有可用的关联源码文件（单个文件上限 80 KB）。');
      const response = await askProjectAI(projectAssistant(link),link.root,
        'Preview only. No tools, shell or file writes. Generate proposed code replacements from supplied source text only. Respond as JSON {"summary":"...","edits":[{"path":"exact relative path","before":"unique exact original substring","after":"replacement"}]}. Use small non-overlapping literal ranges including whitespace. If insufficient evidence return empty edits with reason. Do not claim verification. The following describes the requested change: ' +
        prompt + sourceContext(sources,110000,true),link.modelRevision);
      if (!valid()) return;
      const result = extractJsonObject(response);
      if (!Array.isArray(result?.edits)) throw new Error('Invalid AI response · 请重试');
      const edits: Edit[] = result.edits.map(item => {
        if (!item || typeof item.before !== 'string' || !item.before.trim() || typeof item.after !== 'string' ||
          !sources.some(f => f.path === item.path)) throw new Error('Invalid edit target · 修改超出节点范围');
        return {path:item.path,before:item.before,after:item.after};
      });
      report.value = String(result.summary ?? '');
      if (edits.length) {
        proposal.value = {nodeId:node.id,edits,revisions:revisions(subset)};
        if (direct) await writeProposal();
      }
    } catch (e) { if (valid()) issue.value = String(e); }
    finally { finish(); }
  }

  async function writeProposal() {
    const plan = proposal.value, session = activeSession.value;
    if (!bridge || !plan || !connected.value || !session.project || protectedPath(session.tree,plan.nodeId)) return;
    const current = allNodes(session.tree).find(n => n.id === plan.nodeId);
    if (!current) return;
    const linked = new Set(allNodes([current]).flatMap(n => n.files ?? []));
    if (!plan.edits.every(e => linked.has(e.path))) throw new Error('Source links changed · 请重新生成改动');
    job.value = 'apply';
    try {
      await bridge.applyEdits(session.project.root,JSON.parse(JSON.stringify(plan.edits)),{...plan.revisions});
      proposal.value = null;
      report.value = (en.value ? 'Applied · verify in your project' : '已写入，请在项目中验证') + '\n' + [...new Set(plan.edits.map(e=>e.path))].join(' · ');
      issue.value = '';
      pending = true;
    } catch (e) { issue.value = String(e); }
  }

  async function apply() {
    if (job.value) return;
    try { await writeProposal(); } catch (e) { issue.value = String(e); }
    finally { finish(); }
  }

  function monitor() {
    if (!bridge) return;
    const offStep = bridge.onProjectCliStep(s => { step.value = s; });
    const off = bridge.onProjectChange(root => { if (project.value?.root === root) void refresh(); });
    const timer = setInterval(() => { if (!job.value) void refresh(); },45000);
    watch([activeSession, () => workspace.value?.rootPath, () => project.value?.paused], async ([session],prev) => {
      if (prev[0] !== session || !connected.value) {
        if (job.value === 'refresh') stop();
        issue.value = report.value = editing.value = '';
        proposal.value = null;
      }
      const link = session.project;
      try {
        await bridge.watchProject(link && connected.value && !link.paused ? link.root : '');
        if (link && connected.value && !link.paused) { issue.value = ''; void refresh(); }
      } catch (e) { issue.value = String(e); }
    }, {immediate:true});
    onUnmounted(() => { off(); offStep(); clearInterval(timer); void bridge.watchProject(''); });
  }
  return {project, assistant, label, modelChanged, chooseAssistant, connected, job, step, stop, finish, refresh, issue, editing, report, edit, proposal, apply, monitor};
}
