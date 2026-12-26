import { allNodes } from './graph.js';
import { previewPrompt } from './parser.js';
import type { FeatureNode, SessionRecord } from './types.js';

export interface TrialRules {
  maxChars?: number;
  paragraphs?: number;
  json: boolean;
}

// Both answers are measured against the same requirements from the original template.
// Suggestions are editable. Do not infer constraints from substituted test data.
export function suggestTrialRules(template: string): TrialRules {
  const limit = template.match(/(?:不超过|最多|至多|上限(?:为)?|≤)\s*(\d+)\s*字(?!节)|(?:at most|no more than|max(?:imum)?(?: of)?)\s+(\d+)\s+characters?\b/i);
  const count = template.match(/(?:分为?|写成|共|输出|恰好|严格|仅限)\s*([一二三四五六七八九十]|\d+)\s*(?:个)?段|\b(?:in |exactly )?(\d+) paragraphs?\b/i);
  const value = count?.[1] ?? count?.[2];
  return {
    maxChars: Number(limit?.[1] ?? limit?.[2]) || undefined,
    paragraphs: value ? Number(value) || '〇一二三四五六七八九十'.indexOf(value) : undefined,
    json: /(?:返回|输出|只给|只用|仅用|格式为|return|output|respond with)\s*(?:合法的?|有效的?|valid |only )?json\b/i.test(template),
  };
}

export function inspectAnswer(answer: string, rules: TrialRules) {
  const chars = Array.from(answer.replace(/\s/g, '')).length;
  const paragraphs = answer.split(/\r\n?|\n/).filter(line => line.trim()).length;
  let json: boolean | undefined;
  if (rules.json) {
    try { JSON.parse(answer); json = true; } catch { json = false; }
  }
  return {
    chars, paragraphs, json,
    lengthOK: rules.maxChars ? chars <= rules.maxChars : undefined,
    paragraphsOK: rules.paragraphs ? paragraphs === rules.paragraphs : undefined,
  };
}

// Test an edit in place. Never mutate the tree or replace another occurrence of the same text.
export function trialTemplates(session: SessionRecord, before: string, after: string, id?: string) {
  if (id && session.scenario === 'rewrite') {
    const node = allNodes(session.tree).find(n => n.id === id);
    if (node?.checked && node.prompt === before) {
      const replace = (nodes: FeatureNode[]): FeatureNode[] => nodes.map(n => ({
        ...n, prompt: n.id === id ? after : n.prompt, children: replace(n.children),
      }));
      const a = previewPrompt(session);
      const b = previewPrompt({ ...session, tree: replace(session.tree) });
      if (a !== b) return { a, b, combined: a !== before };
    }
  }
  return { a: before, b: after, combined: false };
}
