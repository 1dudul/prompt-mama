import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { registerProject, selectProject } from './project';
import { readSafeWorkspaceFile, scanWorkspaceDirectory } from './scanner';
import { loadLocalSkills, saveCustomSkill } from './skills';
import {
  getMcpServerInfo,
  runMcpSelfTest,
  startMcpStateWatcher,
  writeMcpSharedState,
} from './mcpBridge';
import type { McpSharedState } from '@promptree/core';

// Keep existing Electron profiles intact when upgrading.
function migrateProfile() {
  const dest = app.getPath('userData');
  const names = app.isPackaged ? ['Prompt Mama', 'prompt-mama'] : ['@prompt-mama/desktop', 'Prompt Mama'];
  for (const name of names) {
    const source = path.join(app.getPath('appData'), name);
    for (const item of ['Local Storage', 'window-state.json']) {
      const from = path.join(source, item), to = path.join(dest, item);
      if (fs.existsSync(from) && !fs.existsSync(to)) {
        fs.mkdirSync(dest, {recursive: true});
        fs.cpSync(from, to, { recursive: true, force: false });
      }
    }
  }
}
try { if (!app.commandLine.hasSwitch('user-data-dir')) migrateProfile(); } catch (err) { console.warn('Profile migration skipped', err); }

interface HttpProxyRequest {
  url: string;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  body?: string;
}

interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

const activeStreams = new Map<string, AbortController>();

function getWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowBounds(): WindowBounds {
  try {
    const raw = fs.readFileSync(getWindowStatePath(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<WindowBounds>;
    const width = typeof parsed.width === 'number' && parsed.width >= 980 ? parsed.width : 1380;
    const height = typeof parsed.height === 'number' && parsed.height >= 640 ? parsed.height : 860;
    return {
      width,
      height,
      x: typeof parsed.x === 'number' ? parsed.x : undefined,
      y: typeof parsed.y === 'number' ? parsed.y : undefined,
    };
  } catch {
    return { width: 1380, height: 860 };
  }
}

function saveWindowBounds(win: BrowserWindow) {
  if (win.isMinimized() || win.isMaximized()) return;
  try {
    const bounds = win.getBounds();
    fs.writeFileSync(getWindowStatePath(), JSON.stringify(bounds), 'utf-8');
  } catch {
    // ignore write failures
  }
}

function createMainWindow() {
  const bounds = loadWindowBounds();
  const win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 980,
    minHeight: 640,
    title: 'promptree',
    backgroundColor: '#fafafa',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  let saveTimer: NodeJS.Timeout | null = null;
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveWindowBounds(win), 300);
  };
  win.on('resize', scheduleSave);
  win.on('move', scheduleSave);
  win.on('close', () => saveWindowBounds(win));

  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.PROMPTREE_DEV_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    const webIndex = app.isPackaged
      ? path.join(process.resourcesPath, 'web', 'index.html')
      : path.resolve(__dirname, '../../web/dist/index.html');
    win.loadFile(webIndex);
  }
}

function registerIpcHandlers() {
  ipcMain.handle('pm:pick-workspace', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择要挂载的本地项目目录',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return scanWorkspaceDirectory(selectProject(result.filePaths[0]));
  });

  ipcMain.handle('pm:rescan-workspace', async (_event, rootPath: string) => {
    if (!rootPath || typeof rootPath !== 'string') return null;
    try {
      return await scanWorkspaceDirectory(rootPath);
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    'pm:read-workspace-file',
    async (_event, rootPath: string, relativePath: string) => {
      return readSafeWorkspaceFile(rootPath, relativePath);
    }
  );

  ipcMain.handle('pm:copy-text', async (_event, text: string) => {
    clipboard.writeText(text ?? '');
  });

  ipcMain.handle('pm:load-local-skills', async () => {
    return loadLocalSkills();
  });

  ipcMain.handle(
    'pm:save-custom-skill',
    async (_event, input: { name: string; description: string; content: string }) => {
      return saveCustomSkill(input);
    }
  );

  ipcMain.handle('pm:sync-mcp-state', async (event, state: McpSharedState) => {
    const stale = writeMcpSharedState(state);
    if (stale) event.sender.send('pm:mcp-external-state', stale);
    return !stale;
  });

  ipcMain.handle('pm:get-mcp-info', async () => {
    return getMcpServerInfo();
  });

  ipcMain.handle('pm:test-mcp-server', async () => {
    return runMcpSelfTest();
  });

  ipcMain.handle('pm:http-request', async (_event, req: HttpProxyRequest) => {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
    });
    const text = await res.text();
    return { status: res.status, text };
  });

  ipcMain.handle(
    'pm:http-stream-start',
    async (event, streamId: string, req: HttpProxyRequest) => {
      const controller = new AbortController();
      activeStreams.set(streamId, controller);

      // Kick off streaming in background so invoke resolves immediately
      (async () => {
        try {
          const res = await fetch(req.url, {
            method: req.method,
            headers: req.headers,
            body: req.body,
            signal: controller.signal,
          });

          if (!res.ok) {
            const errText = await res.text().catch(() => res.statusText);
            event.sender.send('pm:http-stream-end', {
              streamId,
              error: `HTTP ${res.status}: ${errText.slice(0, 400)}`,
            });
            return;
          }

          if (!res.body) {
            event.sender.send('pm:http-stream-end', {
              streamId,
              error: 'API 未返回响应流',
            });
            return;
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              if (!event.sender.isDestroyed()) {
                event.sender.send('pm:http-stream-line', { streamId, line });
              }
            }
          }

          if (buffer.trim() && !event.sender.isDestroyed()) {
            event.sender.send('pm:http-stream-line', { streamId, line: buffer });
          }

          if (!event.sender.isDestroyed()) {
            event.sender.send('pm:http-stream-end', { streamId });
          }
        } catch (err) {
          if (!event.sender.isDestroyed()) {
            const message =
              (err as Error).name === 'AbortError'
                ? undefined
                : err instanceof Error
                  ? err.message
                  : String(err);
            event.sender.send('pm:http-stream-end', {
              streamId,
              error: message,
            });
          }
        } finally {
          activeStreams.delete(streamId);
        }
      })();
    }
  );

  ipcMain.on('pm:http-stream-abort', (_event, streamId: string) => {
    const controller = activeStreams.get(streamId);
    if (controller) {
      controller.abort();
      activeStreams.delete(streamId);
    }
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  registerProject();
  createMainWindow();

  const stopWatcher = startMcpStateWatcher((externalState) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('pm:mcp-external-state', externalState);
      }
    }
  });

  app.on('will-quit', () => {
    stopWatcher();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
