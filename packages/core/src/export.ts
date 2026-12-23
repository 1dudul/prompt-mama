import type {
  ExportAdapter,
  ExportFormat,
  ExportPromptOutput,
  ExportPromptPayload,
  FeatureNode,
  NodeRelation,
} from './types.js';

const VAR_REGEX = /\{\{\s*([^{}\r\n]+?)\s*\}\}/g;

/**
 * Extract unique `{{variable}}` placeholder names in order of appearance.
 */
export function extractPromptVariables(prompt: string): string[] {
  if (!prompt) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const match of prompt.matchAll(VAR_REGEX)) {
    const name = match[1].trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      result.push(name);
    }
  }
  return result;
}

/**
 * Replace `{{variable}}` placeholders using user-provided values.
 * Unfilled variables keep their original `{{variable}}` token.
 */
export function applyPromptVariables(
  prompt: string,
  values: Record<string, string>
): string {
  if (!prompt) return '';
  return prompt.replace(VAR_REGEX, (full, rawName: string) => {
    const key = rawName.trim();
    const val = values[key];
    return typeof val === 'string' && val.trim().length > 0 ? val : full;
  });
}

function sanitizeFileBase(title: string): string {
  const cleaned = (title || 'prompt')
    .trim()
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return cleaned || 'prompt';
}

const adapterRegistry = new Map<string, ExportAdapter>();

/**
 * Register a custom export adapter (or override an existing one).
 * Enables zero-friction extensibility for new IDE / Agent rule formats.
 */
export function registerExportAdapter(adapter: ExportAdapter): void {
  adapterRegistry.set(adapter.id, adapter);
}

export function listExportAdapters(): ExportAdapter[] {
  return Array.from(adapterRegistry.values());
}

// Register built-in production adapters
registerExportAdapter({
  id: 'markdown',
  label: 'Markdown (.md)',
  description: '通用 Markdown 规格书',
  render: (p) => ({
    filename: `${sanitizeFileBase(p.title)}.md`,
    mime: 'text/markdown;charset=utf-8',
    content: `${p.finalPrompt.trim()}\n`,
  }),
});

registerExportAdapter({
  id: 'cursor-mdc',
  label: 'Cursor Rules (.mdc)',
  description: '带 Frontmatter 的 Cursor 规则文件',
  render: (p) => {
    const desc = (p.rawInput || p.title || 'Project spec')
      .replace(/\s+/g, ' ')
      .replace(/"/g, '\\"')
      .slice(0, 120);
    return {
      filename: `${sanitizeFileBase(p.title)}.mdc`,
      mime: 'text/markdown;charset=utf-8',
      content: `---
description: "${desc}"
globs:
alwaysApply: false
---

${p.finalPrompt.trim()}
`,
    };
  },
});

registerExportAdapter({
  id: 'claude-md',
  label: 'CLAUDE.md 规范',
  description: 'Claude Code 项目指令文件',
  render: (p) => ({
    filename: 'CLAUDE.md',
    mime: 'text/markdown;charset=utf-8',
    content: `# CLAUDE.md — ${p.title || 'Task Specification'}

> Source Requirement: ${p.rawInput.trim() || p.title}

${p.finalPrompt.trim()}
`,
  }),
});

registerExportAdapter({
  id: 'codex-agents-md',
  label: 'AGENTS.md (Codex)',
  description: 'Codex / 多 Agent 工程约定文档',
  render: (p) => ({
    filename: 'AGENTS.md',
    mime: 'text/markdown;charset=utf-8',
    content: `# AGENTS.md — ${p.title || 'Engineering Plan'}

## Objective
${p.rawInput.trim() || p.title}

## Specification
${p.finalPrompt.trim()}
`,
  }),
});

registerExportAdapter({
  id: 'json',
  label: '结构化 JSON (含图谱)',
  description: '完整需求树、跨模块关系与总提示词',
  render: (p) => ({
    filename: `${sanitizeFileBase(p.title)}.prompt-mama.json`,
    mime: 'application/json;charset=utf-8',
    content: JSON.stringify(
      {
        schema: 'prompt-mama/v1',
        exportedAt: new Date().toISOString(),
        title: p.title,
        rawInput: p.rawInput,
        tree: p.tree,
        relations: p.relations,
        finalPrompt: p.finalPrompt.trim(),
      },
      null,
      2
    ),
  }),
});

/**
 * Export the finalized prompt / graph through the extensible adapter registry.
 */
export function formatExportPrompt(
  params: ExportPromptPayload & { format: ExportFormat }
): ExportPromptOutput {
  const adapter = adapterRegistry.get(params.format) ?? adapterRegistry.get('markdown')!;
  return adapter.render({
    title: params.title,
    rawInput: params.rawInput,
    finalPrompt: params.finalPrompt,
    tree: params.tree as FeatureNode[],
    relations: params.relations as NodeRelation[],
  });
}
