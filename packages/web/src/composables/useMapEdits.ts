import { computed, ref, watch, onUnmounted } from 'vue';
import {
  allNodes,
  mapMessages,
  parseMapChanges,
  applyMapChanges,
  type MapChange,
  type ImpactSuggestion,
} from '@promptree/core';
import { sharedLlmClient } from '@/utils/transport';
import { useSession } from './useSession';
import { useSettings } from './useSettings';
import { useImpact } from './useImpact';

export function useMapEdits(needApi: () => void) {
  const {
    activeSession: s,
    pushUndoSnapshot,
    committedNodes,
    notify,
    isDecomposing,
    expandingNodeId,
  } = useSession();
  const { settings, hasValidModelConfig } = useSettings();
  const changes = ref<MapChange[]>([]);
  const chosen = ref<number[]>([]);
  const pending = ref(false);
  const busy = computed(() => pending.value || isDecomposing.value || !!expandingNodeId.value);
  const scope = ref<string | null>(null);
  const revision = computed(() =>
    JSON.stringify([
      settings.modelRevision,
      s.value.id,
      s.value.rawInput,
      s.value.relations,
      allNodes(s.value.tree).map((n) => [
        n.id,
        n.label,
        n.prompt,
        n.checked,
        n.decision,
        n.clarification,
        n.children.map((c) => c.id),
      ]),
    ])
  );
  const impact = useImpact(revision, needApi);
  const reviewed = ref<ImpactSuggestion[]>([]);
  let baseline = '';
  let request: AbortController | undefined;
  const en = computed(() => settings.locale === 'en');
  function cancel() {
    request?.abort();
    request = undefined;
    pending.value = false;
    reviewed.value = [];
    changes.value = [];
    chosen.value = [];
  }
  watch(() => s.value.id, cancel);
  onUnmounted(cancel);
  function check() {
    if (revision.value === baseline) return true;
    notify(en.value ? 'Map or model changed. Request new suggestions.' : '导图或模型已变化，请重新生成建议');
    cancel();
    return false;
  }
  async function propose(text: string, id: string | null = null, recommend = false) {
    if (busy.value || !text.trim() || changes.value.length) return;
    if (!hasValidModelConfig()) return needApi();
    scope.value = id;
    const controller = (request = new AbortController());
    pending.value = true;
    baseline = revision.value;
    try {
      const messages = mapMessages(s.value, text.trim(), id, en.value, recommend);
      const raw = await sharedLlmClient.stream({ ...settings.model }, messages, {
        signal: controller.signal,
        jsonObject: true,
        onChunk: () => {},
      });
      if (controller.signal.aborted || !check()) return;
      const valid = parseMapChanges(raw, s.value, id, recommend);
      if (!valid.length) return notify(en.value ? 'No applicable changes' : '没有可应用的建议，原稿已保留');
      changes.value = valid;
      chosen.value = valid.map((_, i) => i);
    } catch (error) {
      if (!controller.signal.aborted) notify((error as Error).message.slice(0, 150));
    } finally {
      if (request === controller) {
        pending.value = false;
        request = undefined;
      }
    }
  }
  function reviewImpact() {
    if (busy.value || changes.value.length) return;
    const items = impact.take();
    if (!items.length) return;
    baseline = revision.value;
    scope.value = null;
    reviewed.value = items;
    changes.value = items.map((i) => i.change);
    // An inferred consequence is never a confirmed user decision.
    chosen.value = [];
  }
  function apply() {
    if (!chosen.value.length || busy.value || !check()) return false;
    pushUndoSnapshot();
    applyMapChanges(
      s.value,
      changes.value.filter((_, i) => chosen.value.includes(i))
    );
    if (!reviewed.value.length) committedNodes();
    s.value.treeDirty = true;
    s.value.updatedAt = Date.now();
    notify(en.value ? 'Selected changes applied' : '已应用所选建议');
    cancel();
    return true;
  }
  return { changes, chosen, pending, busy, scope, cancel, propose, apply, impact, reviewed, reviewImpact };
}
