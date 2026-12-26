import { computed, onUnmounted, ref, shallowRef, watch, type ComputedRef } from 'vue';
import {
  impactContext,
  impactMessages,
  parseImpacts,
  type ImpactSource,
  type ImpactSuggestion,
} from '@promptree/core';
import { sharedLlmClient } from '@/utils/transport';
import { useSession } from './useSession';
import { useSettings } from './useSettings';

export function useImpact(revision: ComputedRef<string>, needApi: () => void) {
  const { activeSession: s, impactEvent, notify } = useSession();
  const { settings, hasValidModelConfig } = useSettings();
  const en = computed(() => settings.locale === 'en');
  const enabled = computed(
    () => !!s.value.impactModelRevision && s.value.impactModelRevision === settings.modelRevision
  );
  const suggestions = shallowRef<ImpactSuggestion[]>([]);
  const state = ref<'idle' | 'checking' | 'ready' | 'failed' | 'clear'>('idle');
  const detail = ref('');
  let controller: AbortController | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  let pendingSources: ImpactSource[] = [];
  let baseline = '';
  function reset() {
    clearTimeout(timer);
    controller?.abort();
    controller = undefined;
    pendingSources = [];
    suggestions.value = [];
    state.value = 'idle';
    detail.value = '';
  }
  function toggle() {
    if (!enabled.value && !hasValidModelConfig()) return needApi();
    reset();
    s.value.impactModelRevision = enabled.value ? undefined : settings.modelRevision;
  }
  function schedule(sources: ImpactSource[], manual = false) {
    reset();
    if (!sources.length) return;
    if (!hasValidModelConfig())
      return manual ? needApi() : notify(en.value ? 'Set up API to check links' : '请先配置 API 再检查关联');
    pendingSources = sources;
    baseline = revision.value;
    state.value = 'checking';
    timer = setTimeout(
      async () => {
        if (revision.value !== baseline) return reset();
        const request = (controller = new AbortController());
        try {
          const context = impactContext(s.value, sources);
          if (!context) {
            state.value = 'clear';
            detail.value = en.value ? 'No other eligible nodes' : '无其他可检查的节点';
            return;
          }
          const raw = await sharedLlmClient.stream({ ...settings.model }, impactMessages(context, en.value), {
            signal: request.signal,
            jsonObject: true,
            onChunk: () => {},
          });
          if (request.signal.aborted || baseline !== revision.value) return;
          suggestions.value = parseImpacts(raw, s.value, context);
          state.value = suggestions.value.length ? 'ready' : 'clear';
          detail.value =
            (en.value ? 'Checked ' : '已检查 ') +
            (context.nodes.length - context.sources.length) +
            (en.value ? ' other nodes' : ' 个候选节点') +
            (context.omitted ? (en.value ? ' · omitted ' : ' · 超出长度限制，未检查 ') + context.omitted : '');
        } catch (error) {
          if (!request.signal.aborted) {
            state.value = 'failed';
            detail.value = (error as Error).message.slice(0, 150);
          }
        } finally {
          if (request === controller) controller = undefined;
        }
      },
      manual ? 0 : 650
    );
  }
  // An edit supersedes pending suggestions. Coalesce rapid additions using the earliest before image.
  watch([revision, impactEvent], ([, event], [, previous]) => {
    if (!enabled.value || event === previous || !event || event.sessionId !== s.value.id) {
      reset();
      return;
    }
    const merged = new Map<string, ImpactSource>();
    const earlier = state.value === 'checking' ? pendingSources.filter((x) => !x.manual) : [];
    for (const x of [...earlier, ...event.changes]) if (!merged.has(x.id)) merged.set(x.id, x);
    schedule([...merged.values()]);
  });
  watch(() => s.value.id, reset, { flush: 'sync' });
  onUnmounted(reset);
  function take() {
    if (baseline !== revision.value) {
      reset();
      return [];
    }
    const result = suggestions.value;
    reset();
    return result;
  }
  return {
    enabled,
    state,
    detail,
    suggestions,
    reset,
    take,
    toggle,
    inspect: (id: string) => schedule([{ id, manual: true }], true),
    retry: () => schedule(pendingSources, true),
  };
}
