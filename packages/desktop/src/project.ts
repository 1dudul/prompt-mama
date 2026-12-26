import { app, ipcMain, type WebContents } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { planChanges, writeChanges, type Replacement } from './changes';
import type { ProjectCli } from '@promptree/core';
import { runProjectCli } from './projectCli';

// Only a native directory selection can grant access. Imported sessions cannot choose a working directory.
let selected = '';
let watcher: fs.FSWatcher | undefined;
let pending: NodeJS.Timeout | undefined;
let running: AbortController | undefined;
const selectionFile = () => path.join(app.getPath('userData'), 'selected-project.json');

export function selectProject(folder: string) {
  const root = fs.realpathSync(folder);
  if (selected !== root) stopWatching();
  selected = root;
  fs.writeFileSync(selectionFile(), JSON.stringify({root}));
  return root;
}

function checkProject(root: string) {
  if (!selected || root !== selected || fs.realpathSync(root) !== selected) {
    throw new Error('Re-select this project folder · 请重新选择项目目录');
  }
}

function stopWatching() {
  watcher?.close();
  watcher = undefined;
  clearTimeout(pending);
}

function watchProject(sender: WebContents, root: string) {
  stopWatching();
  if (!root) return;
  checkProject(root);
  // The renderer also periodically checks revisions for missed events/network volumes.
  try {
    watcher = fs.watch(root, {recursive:true}, (_, filename) => {
      if (filename && filename.split(path.sep).some(part => ['node_modules','.git','dist','release','build','out','target'].includes(part))) return;
      clearTimeout(pending);
      pending = setTimeout(() => {
        if (!sender.isDestroyed()) sender.send('pm:project-change',root);
      },1200);
    });
    watcher.on('error',stopWatching);
  } catch { stopWatching(); }
}

export function registerProject() {
  try { selected = JSON.parse(fs.readFileSync(selectionFile(),'utf8')).root; } catch { selected = ''; }
  ipcMain.handle('pm:project-watch', (event,root: string) => watchProject(event.sender,root));
  ipcMain.handle('pm:project-forget', () => {
    stopWatching();
    selected = '';
    fs.rmSync(selectionFile(),{force:true});
  });
  ipcMain.handle('pm:apply-project-edits', async (_,root: string, edits: Replacement[], revisions: Record<string,string>) => {
    checkProject(root);
    if (running) throw new Error('Project assistant is busy');
    const files = await planChanges(root,edits,revisions);
    checkProject(root);
    writeChanges(files);
  });
  ipcMain.handle('pm:project-cli', async (event, provider: ProjectCli, root: string, prompt: string) => {
    checkProject(root);
    if (running) throw new Error('Project assistant is busy');
    running = new AbortController();
    try {
      return await runProjectCli(provider,root,prompt,running.signal, step => {
        if (!event.sender.isDestroyed()) event.sender.send('pm:project-cli-step',step);
      });
    } finally { running = undefined; }
  });
  ipcMain.on('pm:project-cli-stop', () => running?.abort());
  app.on('window-all-closed', () => { stopWatching(); running?.abort(); });
}
