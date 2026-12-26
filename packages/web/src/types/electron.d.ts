import type {
  HttpProxyRequest,
  WorkspaceContext,
} from '@promptree/core';

export interface PromptreeDesktopBridge {
  isElectron: boolean;
  platform: string;
  watchProject(root: string): Promise<void>;
  forgetProject(): Promise<void>;
  onProjectChange(cb: (root: string) => void): () => void;
  pickWorkspace: () => Promise<WorkspaceContext | null>;
  rescanWorkspace: (rootPath: string) => Promise<WorkspaceContext | null>;
  readWorkspaceFile: (rootPath: string, relativePath: string) => Promise<string | null>;
  httpRequest: (req: HttpProxyRequest) => Promise<{ status: number; text: string }>;
  httpStreamStart: (streamId: string, req: HttpProxyRequest) => Promise<void>;
  httpStreamAbort: (streamId: string) => void;
  onHttpStreamLine: (
    cb: (payload: { streamId: string; line: string }) => void
  ) => () => void;
  onHttpStreamEnd: (
    cb: (payload: { streamId: string; error?: string }) => void
  ) => () => void;
  copyText: (text: string) => Promise<void>;

}

declare global {
  interface Window {
    promptree?: PromptreeDesktopBridge;
  }
}

export {};
