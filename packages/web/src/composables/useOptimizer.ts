import { computed, onUnmounted, ref, watch } from 'vue';
import {
  allNodes,
  editRequest,
  nodePath,
  optimizationMessages,
  parseOptimization,
  protectedPath,
  sourceContext,
  type Action,
  type FeatureNode,
  type OptimizationInput,
  type Review,
  type Strategy,
} from '@promptree/core';
import { sharedLlmClient } from '@/utils/transport';
import { useWorkspace } from './useWorkspace';
import { useSession } from './useSession';
import { useSettings } from './useSettings';

interface Proposal {
  id?: string;
  label: string;
  original: string;
  before: Review;
  after: Review;
}

export function useOptimizer(needApi: () => void) {
  const { settings, hasValidModelConfig } = useSettings();
  const {
    activeSession: session,
    currentPrompt,
    pushUndoSnapshot,
    saveVersion,
    isDecomposing,
    expandingNodeId,
    notify,
  } = useSession();
  const { workspace, readSourceFiles } = useWorkspace();
  const en = computed(() => settings.locale === 'en');
  const strategy = ref<Strategy>('structured');
  const instruction = ref('');
  const proposals = ref<Proposal[]>([]);
  const progress = ref('');
  const failure = ref('');
  const tree = computed(() => session.value.tree);
  const nodes = computed(() => allNodes(tree.value));
  const eligible = computed(() =>
    nodes.value.filter(
      (n) =>
        n.checked &&
        n.prompt.trim() &&
        !protectedPath(tree.value, n.id) &&
        (session.value.scenario !== 'project' || n.prompt !== n.sourceDescription)
    )
  );
  const disabled = computed(() => !!progress.value || isDecomposing.value || !!expandingNodeId.value);
  let controller: AbortController | undefined;
  function cancel() {
    controller?.abort();
  }
  function reset() {
    cancel();
    proposals.value = [];
    failure.value = instruction.value = '';
  }
  watch(() => session.value.id, reset);
  onUnmounted(cancel);

  // References and edits are scoped to the current draft. A rescan or a user edit invalidates pending changes.
  const revision = computed(() =>
    JSON.stringify([
      session.value.id,
      session.value.rawInput,
      session.value.project?.syncedAt,
      nodes.value.map((n) => [n.id, n.label, n.checked, n.prompt, n.changeRequest, n.decision]),
      currentPrompt.value,
    ])
  );
  let baseline = '';
  async function run(action: Action, targets: (FeatureNode | undefined)[]) {
    if (!targets.length || disabled.value) return;
    if (!hasValidModelConfig()) return needApi();
    if (
      proposals.value.length &&
      !confirm(en.value ? 'Replace unaccepted suggestions?' : '替换尚未采用的建议？')
    )
      return;
    const s = session.value;
    const model = { ...settings.model };
    const destination = settings.modelRevision;
    const language = settings.locale;
    const style = strategy.value;
    const hint = instruction.value.trim();
    proposals.value = [];
    failure.value = '';
    baseline = revision.value;
    controller = new AbortController();
    const { signal } = controller;
    const verify = () => {
      signal.throwIfAborted();
      if (revision.value !== baseline || destination !== settings.modelRevision) {
        throw Error(en.value ? 'Draft or model changed. Try again.' : '内容或模型已变化，请重新生成。');
      }
    };
    try {
      for (const [i, node] of targets.entries()) {
        verify();
        const original = node?.prompt ?? currentPrompt.value;
        const text = action === 'change' ? (node?.changeRequest?.trim() ?? '') : original;
        if (!text.trim()) throw Error(en.value ? 'Enter a prompt first.' : '请先输入提示词。');
        const label = node?.label ?? (en.value ? 'Final prompt' : '完整提示词');
        progress.value = i + 1 + ' / ' + targets.length + ' · ' + label;
        const prior = (node ?? s).quality;
        const context: Record<string, unknown> = {
          section: node?.label,
          path: node && nodePath(s.tree, node.id).map((n) => n.label),
          goal: node && s.scenario === 'idea' ? s.rawInput : undefined,
          adjacent: node ? node.children.filter((c) => c.checked).map((c) => c.label) : undefined,
          checks: node?.criteria,
          files: node?.files,
          feedback: prior?.text === text ? prior.advice : undefined,
        };
        if (action === 'change' && node) {
          context.feature = editRequest(s, node.id, text, language);
          context.stack = s.project?.stack;
          const ws = workspace.value;
          if (ws && ws.rootPath === s.project?.root) {
            const linked = new Set(allNodes([node]).flatMap((n) => n.files ?? []));
            const files = await readSourceFiles(
              { ...ws, files: ws.files.filter((f) => linked.has(f.path)) },
              signal
            );
            context.excerpts = sourceContext(files, 18000);
          }
        }
        verify();
        const input: OptimizationInput = {
          action,
          text,
          language,
          strategy: style,
          instruction: hint,
          context,
        };
        const raw = await sharedLlmClient.stream(model, optimizationMessages(input), {
          signal,
          onChunk: () => {},
        });
        verify();
        const { before, after } = parseOptimization(raw, input, model.model);
        if (action !== 'change') (node ?? s).quality = before;
        if (after) proposals.value.push({ id: node?.id, original, label, before, after });
      }
      if (action === 'score') notify(en.value ? 'Evaluation complete' : '评分完成');
    } catch (err) {
      if (!signal.aborted) failure.value = (err as Error).message;
    } finally {
      progress.value = '';
      controller = undefined;
    }
  }
  function dismiss(item: Proposal) {
    proposals.value = proposals.value.filter((p) => p !== item);
  }
  function accept(items: Proposal[]) {
    if (disabled.value || !items.length) return;
    if (baseline !== revision.value) {
      failure.value = en.value ? 'Draft changed. Request fresh suggestions.' : '原稿已变化，请重新优化。';
      return;
    }
    const s = session.value;
    if (items.some((p) => p.id)) pushUndoSnapshot();
    for (const p of items) {
      if (p.id) {
        const node = nodes.value.find((n) => n.id === p.id);
        if (!node || protectedPath(s.tree, node.id) || node.prompt !== p.original) continue;
        node.originalPrompt ??= node.prompt;
        node.prompt = p.after.text;
        node.quality = p.after;
        s.treeDirty = true;
        s.updatedAt = Date.now();
      } else {
        if (s.versions.at(-1)?.content !== p.original) saveVersion(p.original);
        if (
          s.scenario === 'rewrite' &&
          s.tree.length === 1 &&
          !s.tree[0].children.length &&
          s.tree[0].prompt === p.original &&
          !protectedPath(s.tree, s.tree[0].id)
        ) {
          pushUndoSnapshot();
          const only = s.tree[0];
          only.originalPrompt ??= only.prompt;
          only.prompt = p.after.text;
          only.quality = p.after;
        }
        saveVersion(p.after.text, 'refined');
        s.quality = p.after;
      }
      dismiss(p);
    }
    baseline = revision.value;
    failure.value = '';
    notify(en.value ? 'Revision applied' : '已采用优化结果');
  }
  return {
    strategy,
    instruction,
    eligible,
    proposals,
    progress,
    failure,
    disabled,
    run,
    cancel,
    accept,
    dismiss,
  };
}
