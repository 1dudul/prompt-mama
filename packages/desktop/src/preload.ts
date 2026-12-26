import { contextBridge, ipcRenderer } from 'electron';

const bridge = {
  isElectron: true,
  platform: process.platform,
  watchProject: (root: string) => ipcRenderer.invoke('pm:project-watch', root),
  forgetProject: () => ipcRenderer.invoke('pm:project-forget'),
  applyEdits: (root: string, edits: unknown, revisions: unknown) => ipcRenderer.invoke('pm:apply-project-edits', root, edits, revisions),
  runProjectCli: (provider: string, root: string, prompt: string) => ipcRenderer.invoke('pm:project-cli', provider, root, prompt),
  stopProjectCli: () => ipcRenderer.send('pm:project-cli-stop'),
  onProjectChange: (cb: (root: string) => void) => {
    const fn = (_: Electron.IpcRendererEvent, root: string) => cb(root);
    ipcRenderer.on('pm:project-change', fn);
    return () => ipcRenderer.removeListener('pm:project-change', fn);
  },
  onProjectCliStep: (cb: (step: string) => void) => {
    const fn = (_: Electron.IpcRendererEvent, step: string) => cb(step);
    ipcRenderer.on('pm:project-cli-step', fn);
    return () => ipcRenderer.removeListener('pm:project-cli-step', fn);
  },
  pickWorkspace: () => ipcRenderer.invoke('pm:pick-workspace'),
  rescanWorkspace: (rootPath: string) =>
    ipcRenderer.invoke('pm:rescan-workspace', rootPath),
  readWorkspaceFile: (rootPath: string, relativePath: string) =>
    ipcRenderer.invoke('pm:read-workspace-file', rootPath, relativePath),
  httpRequest: (req: unknown) => ipcRenderer.invoke('pm:http-request', req),
  httpStreamStart: (streamId: string, req: unknown) =>
    ipcRenderer.invoke('pm:http-stream-start', streamId, req),
  httpStreamAbort: (streamId: string) =>
    ipcRenderer.send('pm:http-stream-abort', streamId),
  onHttpStreamLine: (cb: (payload: { streamId: string; line: string }) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { streamId: string; line: string }
    ) => cb(payload);
    ipcRenderer.on('pm:http-stream-line', listener);
    return () => ipcRenderer.removeListener('pm:http-stream-line', listener);
  },
  onHttpStreamEnd: (cb: (payload: { streamId: string; error?: string }) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { streamId: string; error?: string }
    ) => cb(payload);
    ipcRenderer.on('pm:http-stream-end', listener);
    return () => ipcRenderer.removeListener('pm:http-stream-end', listener);
  },
  copyText: (text: string) => ipcRenderer.invoke('pm:copy-text', text),
  loadLocalSkills: () => ipcRenderer.invoke('pm:load-local-skills'),
  saveCustomSkill: (input: { name: string; description: string; content: string }) =>
    ipcRenderer.invoke('pm:save-custom-skill', input),
  syncMcpState: (state: unknown) => ipcRenderer.invoke('pm:sync-mcp-state', state),
  getMcpInfo: () => ipcRenderer.invoke('pm:get-mcp-info'),
  testMcpServer: () => ipcRenderer.invoke('pm:test-mcp-server'),
  onMcpExternalState: (cb: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => cb(state);
    ipcRenderer.on('pm:mcp-external-state', listener);
    return () => ipcRenderer.removeListener('pm:mcp-external-state', listener);
  },
};

contextBridge.exposeInMainWorld('promptree', bridge);
