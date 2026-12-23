import { marked } from 'marked';

marked.setOptions({
  gfm: true,
  breaks: true,
});

/**
 * Renders markdown to HTML while stripping raw script/iframe tags and inline event handlers
 * so LLM outputs can be safely previewed in Electron & browser.
 */
export function renderSafeMarkdown(md: string): string {
  if (!md) return '';
  const rawHtml = marked.parse(md) as string;
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}
