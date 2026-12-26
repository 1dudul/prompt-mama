import { computed, onUnmounted, ref, watch } from 'vue';
import {
  allNodes,
  applyFeaturePatch,
  buildLocalProjectTree,
  compareSources,
  mergeLocalMap,
  refreshRequest,
  revisions,
  sourceContext,
} from '@promptree/core';
import { sharedLlmClient } from '@/utils/transport';
import { useSettings } from './useSettings';
import { useWorkspace } from './useWorkspace';
import { useSession } from './useSession';
import { useI18n } from './useI18n';

const job = ref<'map' | 'refresh' | ''>('');
const issue = ref('');
let controller: AbortController | undefined;
let pending = false;

export function useProject() {
  const { activeSession, invalidateGraphHistory, notify } = useSession();
  const { workspace, readSourceFiles } = useWorkspace();
  const { locale } = useI18n();
  const en = computed(() => locale.value === 'en');
  const project = computed(() => activeSession.value.project);
  const connected = computed(
    () => !!window.promptree && !!project.value?.root && project.value.root === workspace.value?.rootPath
  );
  const bridge = window.promptree;

  const { settings, hasValidModelConfig } = useSettings();
  function stop() {
    controller?.abort();
  }
  function finish() {
    job.value = '';
    controller = undefined;
    if (pending) {
      pending = false;
      setTimeout(() => void refresh(), 350);
    }
  }

  async function refresh(force = false) {
    const session = activeSession.value,
      link = session.project;
    if (!bridge || !link || !connected.value || (link.paused && !force)) return;
    if (job.value) {
      pending = true;
      return;
    }
    job.value = 'refresh';
    issue.value = '';
    controller = new AbortController();
    const { signal } = controller;
    const valid = () =>
      !signal.aborted && activeSession.value === session && connected.value && (!link.paused || force);
    try {
      const ctx = await bridge.rescanWorkspace(link.root);
      if (!ctx) throw new Error(en.value ? 'Project unavailable' : '项目不可用，请检查目录');
      if (!valid()) return;
      const next = revisions(ctx),
        delta = compareSources(link.revisions, next);
      if (!delta.changed.length) {
        if (force) notify(en.value ? 'Already current' : '已是最新');
        return;
      }
      if (link.mode === 'local') {
        const files = await readSourceFiles(ctx, signal);
        if (!valid()) return;
        mergeLocalMap(session, delta, buildLocalProjectTree(files, locale.value));
      } else {
        const affected = new Set(delta.changed);
        for (const n of allNodes(session.tree)) {
          if (n.files?.some((p) => delta.changed.includes(p))) n.files.forEach((p) => affected.add(p));
        }
        const sources = await readSourceFiles(
          { ...ctx, files: ctx.files.filter((f) => affected.has(f.path)) },
          signal
        );
        if (!valid()) return;
        const prompt =
          refreshRequest(session.tree, delta, Object.keys(next), locale.value) + sourceContext(sources);
        if (!hasValidModelConfig() || link.modelRevision !== settings.modelRevision) {
          throw Error(en.value ? 'Model changed. Reconnect API sync.' : '模型已变更，请重新确认同步。');
        }
        const response = await sharedLlmClient.stream(
          { ...settings.model },
          [{ role: 'user', content: prompt }],
          { signal, onChunk: () => {} }
        );
        if (link.modelRevision !== settings.modelRevision) throw Error('Model changed · 请重新确认模型');
        if (!valid()) return;
        applyFeaturePatch(session.tree, delta, Object.keys(next), response);
      }
      const selected = new Set(workspace.value?.files.filter((f) => f.included).map((f) => f.path));
      for (const file of ctx.files) {
        file.included = selected.has(file.path);
        if (file.included && file.content === undefined)
          file.content = (await bridge.readWorkspaceFile(link.root, file.path)) ?? undefined;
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
      if (session === activeSession.value) {
        issue.value = String(e);
        link.paused = true;
      }
    } finally {
      finish();
    }
  }

  function monitor() {
    if (!bridge) return;
    const off = bridge.onProjectChange((root) => {
      if (project.value?.root === root) void refresh();
    });
    const timer = setInterval(() => {
      if (!job.value) void refresh();
    }, 45000);
    watch(
      [activeSession, () => workspace.value?.rootPath, () => project.value?.paused],
      async ([session], prev) => {
        if (prev[0] !== session || !connected.value) {
          if (job.value === 'refresh') stop();
          issue.value = '';
        }
        const link = session.project;
        try {
          await bridge.watchProject(link && connected.value && !link.paused ? link.root : '');
          if (link && connected.value && !link.paused) {
            issue.value = '';
            void refresh();
          }
        } catch (e) {
          issue.value = String(e);
        }
      },
      { immediate: true }
    );
    onUnmounted(() => {
      off();
      stop();
      clearInterval(timer);
      void bridge.watchProject('');
    });
  }
  return { project, connected, job, stop, finish, refresh, issue, monitor };
}
