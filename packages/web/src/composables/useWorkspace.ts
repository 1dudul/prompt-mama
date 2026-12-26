import { computed, ref } from 'vue';
import {
  estimateTokens,
  formatWorkspaceSummary,
  isSourceFile,
  type WorkspaceContext,
  type WorkspaceFileSummary,
} from '@promptree/core';

const STORAGE_KEY = 'promptree_workspace_meta_v1';

const workspace = ref<WorkspaceContext | null>(null);
const isScanning = ref(false);
const scanError = ref('');
let browserFiles = new Map<string, File>();
const readingFiles = ref(0);

const IGNORED_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'build',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  '.idea',
  '.vscode',
  'coverage',
  'out',
  'release',
  '.turbo',
  '.svelte-kit',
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
]);

function detectStackFromFiles(files: WorkspaceFileSummary[]): string[] {
  const stack = new Set<string>();
  const names = new Set(files.map((f) => f.path.split('/').pop()?.toLowerCase() ?? ''));
  const pkg = files.find((f) => f.path === 'package.json')?.content ?? '';

  if (names.has('package.json')) stack.add('Node.js');
  if (names.has('tsconfig.json') || files.some((f) => f.path.endsWith('.ts'))) {
    stack.add('TypeScript');
  }
  if (pkg.includes('"vue"')) stack.add('Vue');
  if (pkg.includes('"react"')) stack.add('React');
  if (pkg.includes('"next"')) stack.add('Next.js');
  if (pkg.includes('"tailwindcss"')) stack.add('Tailwind CSS');
  if (pkg.includes('"electron"')) stack.add('Electron');
  if (names.has('pyproject.toml') || names.has('requirements.txt')) stack.add('Python');
  if (names.has('go.mod')) stack.add('Go');
  if (names.has('cargo.toml')) stack.add('Rust');

  return Array.from(stack);
}

// Try restoring last workspace path in Electron automatically
async function restoreLastWorkspaceIfPossible() {
  if (!window.promptree?.isElectron) return;
  try {
    const savedPath = localStorage.getItem(STORAGE_KEY);
    if (savedPath) {
      const ctx = await window.promptree.rescanWorkspace(savedPath);
      if (ctx && !workspace.value && savedPath === localStorage.getItem(STORAGE_KEY)) workspace.value = ctx;
    }
  } catch {
    // ignore stale path
  }
}

restoreLastWorkspaceIfPossible();

async function readFile(ctx: WorkspaceContext, path: string) {
  if (window.promptree?.isElectron) {
    return (await window.promptree.readWorkspaceFile(ctx.rootPath, path)) ?? undefined;
  }
  return browserFiles.get(path)?.slice(0, 80 * 1024).text();
}

// Keep the local scan transient. Changing AI context always requires a separate check mark.
async function readSourceFiles(ctx: WorkspaceContext, signal: AbortSignal) {
  const sources = ctx.files.filter(file => isSourceFile(file.path));
  const result: WorkspaceFileSummary[] = [];
  for (let i = 0; i < sources.length; i += 8) {
    signal.throwIfAborted();
    const batch = await Promise.all(sources.slice(i, i + 8).map(async file => ({
      ...file, content: file.content ?? await readFile(ctx, file.path).catch(() => undefined),
    })));
    result.push(...batch);
  }
  return result;
}

export function useWorkspace() {
  const isElectron = computed(() => Boolean(window.promptree?.isElectron));

  const includedFileCount = computed(
    () => workspace.value?.files.filter((f) => f.included).length ?? 0
  );

  const estimatedContextTokens = computed(() => {
    if (!workspace.value) return 0;
    return estimateTokens(formatWorkspaceSummary(workspace.value));
  });

  async function pickWorkspaceElectron(): Promise<boolean> {
    if (!window.promptree?.isElectron) return false;
    isScanning.value = true;
    scanError.value = '';
    try {
      const ctx = await window.promptree.pickWorkspace();
      if (ctx) {
        workspace.value = ctx;
        localStorage.setItem(STORAGE_KEY, ctx.rootPath);
        return true;
      }
      return false;
    } catch (err) {
      scanError.value = err instanceof Error ? err.message : String(err);
      return false;
    } finally {
      isScanning.value = false;
    }
  }

  async function rescanWorkspace() {
    if (!workspace.value || !window.promptree?.isElectron) return;
    isScanning.value = true;
    scanError.value = '';
    try {
      const prevIncluded = new Set(
        workspace.value.files.filter((f) => f.included).map((f) => f.path)
      );
      const ctx = await window.promptree.rescanWorkspace(workspace.value.rootPath);
      if (ctx) {
        for (const f of ctx.files) {
          f.included = prevIncluded.has(f.path);
          if (f.included) {
            if (!f.content) {
              f.content =
                (await window.promptree.readWorkspaceFile(ctx.rootPath, f.path)) ?? undefined;
            }
          }
        }
        workspace.value = ctx;
      }
    } catch (err) {
      scanError.value = err instanceof Error ? err.message : String(err);
    } finally {
      isScanning.value = false;
    }
  }

  /**
   * Browser fallback using <input type="file" webkitdirectory>
   */
  async function loadFromBrowserFiles(fileList: FileList) {
    if (!fileList || fileList.length === 0) return;
    isScanning.value = true;
    scanError.value = '';
    try {
      const firstRel = (fileList[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const rootName = firstRel.split('/')[0] || 'local-project';

      const collected: WorkspaceFileSummary[] = [];
      const treeLines: string[] = [];
      const nextFiles = new Map<string, File>();
      // The input is cleared while key files are read asynchronously.
      const files = Array.from(fileList);

      for (const file of files) {
        if (collected.length >= 350) break;
        const relFull = file.webkitRelativePath || file.name;
        const rel = relFull.includes('/') ? relFull.slice(relFull.indexOf('/') + 1) : relFull;
        const segments = rel.split('/');
        if (segments.some((s) => IGNORED_SEGMENTS.has(s) || s.startsWith('.cache'))) continue;
        if (/(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.pypirc)$|\.(?:pem|key|pfx|png|jpe?g|gif|webp|ico|svg|pdf|zip|tar|gz|7z|exe|dll|so|dylib|woff2?|ttf|eot|mp4|mp3|wav|lock)$/i.test(rel)) continue;

        nextFiles.set(rel, file);
        treeLines.push(rel);
        const baseName = segments[segments.length - 1];
        const isKey = KEY_FILE_NAMES.has(baseName) && segments.length <= 2;

        let content: string | undefined;
        if (isKey && file.size <= 64 * 1024) {
          content = await file.text();
        }

        collected.push({
          path: rel,
          size: file.size,
          included: content !== undefined,
          content,
          isKeyFile: isKey,
        });
      }

      collected.sort((a, b) => Number(Boolean(b.isKeyFile)) - Number(Boolean(a.isKeyFile)) || a.path.localeCompare(b.path));

      browserFiles = nextFiles;
      workspace.value = {
        rootPath: rootName,
        name: rootName,
        detectedStack: detectStackFromFiles(collected),
        treeText: treeLines.sort().slice(0, 160).join('\n'),
        files: collected,
        totalFilesScanned: collected.length,
        scannedAt: Date.now(),
      };
    } catch (err) {
      scanError.value = err instanceof Error ? err.message : String(err);
    } finally {
      isScanning.value = false;
    }
  }

  async function toggleFileInclusion(filePath: string) {
    if (!workspace.value) return;
    const target = workspace.value.files.find((f) => f.path === filePath);
    if (!target) return;

    target.included = !target.included;
    if (target.included && target.content === undefined) {
      readingFiles.value++;
      try {
        target.content = await readFile(workspace.value, target.path);
        if (target.content === undefined) throw new Error(filePath);
      } catch (err) {
        target.included = false;
        scanError.value = err instanceof Error ? err.message : String(err);
      } finally {
        readingFiles.value--;
      }
    }
  }

  function clearWorkspace() {
    void window.promptree?.forgetProject();
    workspace.value = null;
    browserFiles.clear();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  return {
    workspace,
    isElectron,
    isScanning,
    scanError,
    includedFileCount,
    estimatedContextTokens,
    pickWorkspaceElectron,
    rescanWorkspace,
    loadFromBrowserFiles,
    toggleFileInclusion,
    readSourceFiles,
    readingFiles,
    clearWorkspace,
  };
}
