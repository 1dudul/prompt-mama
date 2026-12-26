import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

export interface LocalSkillEntry {
  id: string;
  name: string;
  description: string;
  content: string;
  source: 'builtin' | 'local';
  filePath: string;
}

function parseSkillMarkdown(raw: string, fallbackName: string): {
  name: string;
  description: string;
  content: string;
} {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!fmMatch) {
    return {
      name: fallbackName,
      description: '',
      content: raw.trim(),
    };
  }

  const frontmatter = fmMatch[1];
  const body = fmMatch[2].trim();

  const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
  const descMatch = frontmatter.match(/^description:\s*(.+)$/m);

  const name = nameMatch ? nameMatch[1].trim().replace(/^['"]|['"]$/g, '') : fallbackName;
  let description = descMatch ? descMatch[1].trim().replace(/^['"]|['"]$/g, '') : '';
  if (description === '>-' || description === '|') {
    const lines = frontmatter
      .split(/\r?\n/)
      .slice(frontmatter.split(/\r?\n/).findIndex((l) => l.startsWith('description:')) + 1)
      .filter((l) => /^\s+/.test(l))
      .map((l) => l.trim());
    description = lines.join(' ').slice(0, 140);
  }

  return { name, description, content: body };
}

async function scanSkillsRoot(
  dirPath: string,
  source: 'builtin' | 'local'
): Promise<LocalSkillEntry[]> {
  const found: LocalSkillEntry[] = [];
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillFile = path.join(dirPath, entry.name, 'SKILL.md');
      try {
        const raw = await fs.readFile(skillFile, 'utf-8');
        const parsed = parseSkillMarkdown(raw, entry.name);
        found.push({
          id: `${source}:${parsed.name}`,
          name: parsed.name,
          description: parsed.description,
          content: parsed.content,
          source,
          filePath: skillFile,
        });
      } catch {
        // no SKILL.md inside
      }
    }
  } catch {
    // directory does not exist
  }
  return found;
}

export async function loadLocalSkills(): Promise<LocalSkillEntry[]> {
  const packagedSkillsDir =
    process.versions?.electron && process.resourcesPath
      ? path.join(process.resourcesPath, 'skills')
      : '';
  const repoSkillsDir =
    packagedSkillsDir && fsSync.existsSync(packagedSkillsDir)
      ? packagedSkillsDir
      : path.resolve(__dirname, '../../../skills');
  const home = os.homedir();
  const candidates: Array<{ dir: string; source: 'builtin' | 'local' }> = [
    { dir: path.join(home, '.promptree', 'skills'), source: 'local' },
    { dir: path.join(home, '.prompt-mama', 'skills'), source: 'local' },
    { dir: repoSkillsDir, source: 'builtin' },
    { dir: path.join(home, '.gemini', 'config', 'skills'), source: 'local' },
    { dir: path.join(home, '.agents', 'skills'), source: 'local' },
    { dir: path.join(home, '.claude', 'skills'), source: 'local' },
  ];

  const byName = new Map<string, LocalSkillEntry>();
  for (const c of candidates) {
    const list = await scanSkillsRoot(c.dir, c.source);
    for (const item of list) {
      if (!byName.has(item.name)) {
        byName.set(item.name, item);
      }
    }
  }

  return Array.from(byName.values());
}

export async function saveCustomSkill(input: {
  name: string;
  description: string;
  content: string;
}): Promise<LocalSkillEntry> {
  const cleanName = input.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || `custom-skill-${Date.now()}`;
  const cleanDesc = (input.description || '').replace(/\r?\n/g, ' ').trim();
  const cleanContent = input.content.trim();

  const skillDir = path.join(os.homedir(), '.promptree', 'skills', cleanName);
  await fs.mkdir(skillDir, { recursive: true });
  const filePath = path.join(skillDir, 'SKILL.md');
  const md = `---
name: ${cleanName}
description: "${cleanDesc.replace(/"/g, '\\"')}"
---

${cleanContent}
`;
  await fs.writeFile(filePath, md, 'utf-8');

  return {
    id: `local:${cleanName}`,
    name: cleanName,
    description: cleanDesc,
    content: cleanContent,
    source: 'local',
    filePath,
  };
}
