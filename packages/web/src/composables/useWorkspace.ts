import { computed, ref } from 'vue';
import {
  estimateTokens,
  formatWorkspaceSummary,
  type WorkspaceContext,
  type WorkspaceFileSummary,
} from '@prompt-mama/core';

const STORAGE_KEY = 'prompt_mama_workspace_meta_v1';

const workspace = ref<WorkspaceContext | null>(null);
const isScanning = ref(false);
const scanError = ref('');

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
  if (!window.promptMama?.isElectron) return;
  try {
    const savedPath = localStorage.getItem(STORAGE_KEY);
    if (savedPath) {
      const ctx = await window.promptMama.rescanWorkspace(savedPath);
      if (ctx) workspace.value = ctx;
    }
  } catch {
    // ignore stale path
  }
}

restoreLastWorkspaceIfPossible();

export function useWorkspace() {
  const isElectron = computed(() => Boolean(window.promptMama?.isElectron));

  const includedFileCount = computed(
    () => workspace.value?.files.filter((f) => f.included).length ?? 0
  );

  const estimatedContextTokens = computed(() => {
    if (!workspace.value) return 0;
    return estimateTokens(formatWorkspaceSummary(workspace.value));
  });

  async function pickWorkspaceElectron(): Promise<boolean> {
    if (!window.promptMama?.isElectron) return false;
    isScanning.value = true;
    scanError.value = '';
    try {
      const ctx = await window.promptMama.pickWorkspace();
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
    if (!workspace.value || !window.promptMama?.isElectron) return;
    isScanning.value = true;
    scanError.value = '';
    try {
      const prevIncluded = new Set(
        workspace.value.files.filter((f) => f.included).map((f) => f.path)
      );
      const ctx = await window.promptMama.rescanWorkspace(workspace.value.rootPath);
      if (ctx) {
        for (const f of ctx.files) {
          if (prevIncluded.has(f.path)) {
            f.included = true;
            if (!f.content) {
              f.content =
                (await window.promptMama.readWorkspaceFile(ctx.rootPath, f.path)) ?? undefined;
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

      for (let i = 0; i < fileList.length && collected.length < 250; i++) {
        const file = fileList[i] as File & { webkitRelativePath?: string };
        const relFull = file.webkitRelativePath || file.name;
        const rel = relFull.includes('/') ? relFull.slice(relFull.indexOf('/') + 1) : relFull;
        const segments = rel.split('/');
        if (segments.some((s) => IGNORED_SEGMENTS.has(s))) continue;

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
          included: isKey,
          content,
          isKeyFile: isKey,
        });
      }

      collected.sort((a, b) => Number(Boolean(b.isKeyFile)) - Number(Boolean(a.isKeyFile)) || a.path.localeCompare(b.path));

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
    if (target.included && !target.content && window.promptMama?.isElectron) {
      const text = await window.promptMama.readWorkspaceFile(
        workspace.value.rootPath,
        target.path
      );
      if (text !== null) {
        target.content = text;
      }
    }
  }

  function clearWorkspace() {
    workspace.value = null;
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
    clearWorkspace,
  };
}
