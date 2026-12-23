import type {
  HttpProxyRequest,
  McpSelfTestResult,
  McpServerInfo,
  McpSharedState,
  SkillDefinition,
  WorkspaceContext,
} from '@prompt-mama/core';

export interface PromptMamaDesktopBridge {
  isElectron: boolean;
  platform: string;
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
  loadLocalSkills: () => Promise<SkillDefinition[]>;
  saveCustomSkill: (input: {
    name: string;
    description: string;
    content: string;
  }) => Promise<SkillDefinition>;
  syncMcpState: (state: McpSharedState) => Promise<boolean>;
  getMcpInfo: () => Promise<McpServerInfo>;
  testMcpServer: () => Promise<McpSelfTestResult>;
  onMcpExternalState: (cb: (state: McpSharedState) => void) => () => void;
}

declare global {
  interface Window {
    promptMama?: PromptMamaDesktopBridge;
  }
}

export {};
