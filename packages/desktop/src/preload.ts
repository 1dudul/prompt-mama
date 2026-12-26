import { contextBridge, ipcRenderer } from 'electron';

const bridge = {
  isElectron: true,
  platform: process.platform,
  watchProject: (root: string) => ipcRenderer.invoke('pm:project-watch', root),
  forgetProject: () => ipcRenderer.invoke('pm:project-forget'),
  onProjectChange: (cb: (root: string) => void) => {
    const fn = (_: Electron.IpcRendererEvent, root: string) => cb(root);
    ipcRenderer.on('pm:project-change', fn);
    return () => ipcRenderer.removeListener('pm:project-change', fn);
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

};

contextBridge.exposeInMainWorld('promptree', bridge);
