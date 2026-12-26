import * as fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as path from 'node:path';

export interface ScannedFileSummary {
  path: string;
  revision?: string;
  size: number;
  included: boolean;
  content?: string;
  isKeyFile?: boolean;
}

export interface ScannedWorkspaceContext {
  rootPath: string;
  name: string;
  detectedStack: string[];
  treeText: string;
  files: ScannedFileSummary[];
  totalFilesScanned: number;
  scannedAt: number;
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  '.idea',
  '.vscode',
  'coverage',
  'release',
  '.turbo',
]);

const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.svg',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.7z',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.mp4',
  '.mp3',
  '.wav',
  '.lock',
]);

const KEY_FILE_NAMES = new Set([
  'package.json',
  'README.md',
  'CLAUDE.md',
  'AGENTS.md',
  'tsconfig.json',
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'requirements.txt',
  'docker-compose.yml',
  'pnpm-workspace.yaml',
]);

const MAX_FILES = 350;
const MAX_DEPTH = 10;
const cache = new Map<string, { stamp: string; hash: string }>();
const MAX_KEY_FILE_BYTES = 48 * 1024;
const MAX_READ_FILE_BYTES = 80 * 1024;

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function detectStack(files: ScannedFileSummary[]): string[] {
  const stack = new Set<string>();
  const baseNames = new Set(
    files.map((f) => path.posix.basename(f.path).toLowerCase())
  );
  const pkgContent = files.find((f) => f.path === 'package.json')?.content ?? '';

  if (baseNames.has('package.json')) stack.add('Node.js');
  if (baseNames.has('tsconfig.json') || files.some((f) => f.path.endsWith('.ts'))) {
    stack.add('TypeScript');
  }
  if (pkgContent.includes('"vue"') || files.some((f) => f.path.endsWith('.vue'))) {
    stack.add('Vue');
  }
  if (pkgContent.includes('"react"') || files.some((f) => f.path.endsWith('.tsx'))) {
    stack.add('React');
  }
  if (pkgContent.includes('"next"')) stack.add('Next.js');
  if (pkgContent.includes('"tailwindcss"')) stack.add('Tailwind CSS');
  if (pkgContent.includes('"electron"')) stack.add('Electron');
  if (baseNames.has('pyproject.toml') || baseNames.has('requirements.txt')) {
    stack.add('Python');
  }
  if (baseNames.has('go.mod')) stack.add('Go');
  if (baseNames.has('cargo.toml')) stack.add('Rust');
  if (baseNames.has('pom.xml') || baseNames.has('build.gradle')) stack.add('Java');

  return Array.from(stack);
}

export async function scanWorkspaceDirectory(
  rootPath: string
): Promise<ScannedWorkspaceContext> {
  const resolvedRoot = path.resolve(rootPath);
  if (!(await fs.stat(resolvedRoot)).isDirectory()) throw new Error('Project directory missing');
  const files: ScannedFileSummary[] = [];
  const treeLines: string[] = [];

  async function walk(currentDir: string, depth: number) {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES) return;

    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const indent = '  '.repeat(depth);

    for (const entry of entries) {
      if (files.length >= MAX_FILES) break;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.cache')) continue;
        if (treeLines.length < 180) {
          treeLines.push(`${indent}${entry.name}/`);
        }
        await walk(path.join(currentDir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (BINARY_EXTS.has(ext) || /^(?:\.env(?:\..*)?|\.npmrc|\.pypirc)$|\.(?:pem|key|pfx)$/i.test(entry.name)) continue;

        const fullPath = path.join(currentDir, entry.name);
        const relPath = toPosix(path.relative(resolvedRoot, fullPath));
        let size = 0, stamp = '';
        try {
          const stat = await fs.stat(fullPath);
          size = stat.size;
          stamp = [stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino].join('-');
        } catch {
          continue;
        }

        if (treeLines.length < 180) {
          treeLines.push(`${indent}${entry.name}`);
        }

        const isKey = KEY_FILE_NAMES.has(entry.name) && depth <= 1;
        let content: string | undefined;
        if (isKey && size <= MAX_KEY_FILE_BYTES) {
          try {
            content = await fs.readFile(fullPath, 'utf-8');
          } catch {
            content = undefined;
          }
        }

        let revision = stamp;
        if (size <= MAX_READ_FILE_BYTES) {
          const cached = cache.get(fullPath);
          if (cached?.stamp === stamp) revision = cached.hash;
          else {
            try {
              revision = createHash('sha256').update(content ?? await fs.readFile(fullPath)).digest('hex');
              if (cache.size > MAX_FILES * 4) cache.clear();
              cache.set(fullPath, {stamp, hash: revision});
            } catch { /* Metadata fallback for unreadable files. */ }
          }
        }
        files.push({
          revision,
          path: relPath,
          size,
          included: content !== undefined,
          content,
          isKeyFile: isKey,
        });
      }
    }
  }

  await walk(resolvedRoot, 0);

  files.sort(
    (a, b) =>
      Number(Boolean(b.isKeyFile)) - Number(Boolean(a.isKeyFile)) ||
      a.path.localeCompare(b.path)
  );

  return {
    rootPath: resolvedRoot,
    name: path.basename(resolvedRoot) || resolvedRoot,
    detectedStack: detectStack(files),
    treeText: treeLines.join('\n') || '(空目录)',
    files,
    totalFilesScanned: files.length,
    scannedAt: Date.now(),
  };
}

export async function readSafeWorkspaceFile(
  rootPath: string,
  relativePath: string
): Promise<string | null> {
  try {
    const resolvedRoot = await fs.realpath(rootPath);
    const target = await fs.realpath(path.resolve(resolvedRoot, relativePath));
    const rel = path.relative(resolvedRoot, target);
    if (path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) return null;
    const stat = await fs.stat(target);
    if (!stat.isFile()) return null;
    if (stat.size > MAX_READ_FILE_BYTES) {
      const fd = await fs.open(target, 'r');
      try {
        const buf = Buffer.alloc(MAX_READ_FILE_BYTES);
        const { bytesRead } = await fd.read(buf, 0, MAX_READ_FILE_BYTES, 0);
        return `${buf.toString('utf-8', 0, bytesRead)}\n\n... [文件过大，已截断前 80KB]`;
      } finally {
        await fd.close();
      }
    }
    return await fs.readFile(target, 'utf-8');
  } catch {
    return null;
  }
}
