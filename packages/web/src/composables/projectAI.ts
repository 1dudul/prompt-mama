import type { ProjectAssistant, ProjectLink } from '@promptree/core';
import { sharedLlmClient } from '@/utils/transport';
import { useSettings } from './useSettings';

export const assistants: ProjectAssistant[] = ['codex', 'claude', 'model'];
export function assistantName(id: ProjectAssistant) {
  const {settings} = useSettings();
  if (id === 'model') return (settings.locale === 'en' ? 'API · ' : '设置模型 · ') + settings.model.model;
  return id === 'claude' ? 'Claude Code' : 'Codex';
}

export function assistantDestination(id: ProjectAssistant) {
  const name = assistantName(id);
  if (id !== 'model') return name;
  try { return name + ' · ' + new URL(useSettings().settings.model.baseUrl).origin; }
  catch { return name; }
}

export function projectAssistant(project?: ProjectLink): ProjectAssistant {
  return project?.mode === 'local' ? project.editor ?? 'codex' : project?.mode ?? 'codex';
}

let active: AbortController | undefined;
export function stopProjectAI() { active?.abort(); }

export async function askProjectAI(provider: ProjectAssistant, root: string, prompt: string, revision?: string) {
  const bridge = window.promptree;
  if (!bridge || active) throw new Error('Project assistant unavailable');
  const { settings, hasValidModelConfig } = useSettings();
  const controller = new AbortController();
  const {signal} = controller;
  active = controller;
  try {
    if (provider === 'model') {
      if (!hasValidModelConfig()) throw new Error(settings.locale === 'en' ? 'Configure a model in Settings.' : '请先在设置中配置模型。');
      if (revision !== settings.modelRevision) throw new Error(settings.locale === 'en'
        ? 'Model changed. Select the model again to confirm.' : '模型已更换，请在树上方重新选择模型以确认。');
      const output = await sharedLlmClient.stream({...settings.model}, [{role:'user',content:prompt}], {signal,onChunk:()=>{}});
      signal.throwIfAborted();
      if (revision !== settings.modelRevision) throw new Error('Model changed · 模型已更换，请重试');
      if (!output.trim()) throw new Error('Empty model response · 请检查模型是否支持流式输出');
      return output;
    }
    signal.addEventListener('abort', () => bridge.stopProjectCli(), {once:true});
    const response = await bridge.runProjectCli(provider,root,prompt);
    signal.throwIfAborted();
    return response;
  } finally { active = undefined; }
}
