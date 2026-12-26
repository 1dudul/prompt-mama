export type ApiProtocol = 'openai' | 'anthropic';

export type ModelTier = 'cheap' | 'expensive';

export type ProviderId =
  | 'deepseek'
  | 'siliconflow'
  | 'gemini'
  | 'openrouter'
  | 'ollama'
  | 'openai'
  | 'anthropic'
  | 'custom';

export interface ProviderPreset {
  id: ProviderId;
  name: string;
  protocol: ApiProtocol;
  baseUrl: string;
  recommendedTier: ModelTier | 'both';
  defaultModels: {
    id: string;
    label: string;
    tier: ModelTier;
    inputPricePer1M: number; // USD
    outputPricePer1M: number; // USD
  }[];
  requiresApiKey: boolean;
  note: string;
}

export interface ModelConfig {
  providerId: ProviderId;
  protocol: ApiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  inputPricePer1M: number;
  outputPricePer1M: number;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type Decision = 'auto' | 'locked' | 'excluded' | 'undecided';
export type TaskStatus = 'todo' | 'running' | 'blocked' | 'review' | 'accepted';
export interface TaskEvent {
  at: number;
  actor: string;
  message: string;
  status?: TaskStatus;
  files?: string[];
}
export interface FeatureNode {
  sourceState?: 'new' | 'changed' | 'missing' | 'review';
  sourceDescription?: string;
  decision?: Decision;
  status?: TaskStatus;
  assignee?: string;
  criteria?: string[];
  files?: string[];
  history?: TaskEvent[];
  originalPrompt?: string;
  id: string;
  label: string;
  note?: string;
  /** Dedicated, editable prompt specification for this specific module/feature node */
  prompt: string;
  checked: boolean;
  expanded: boolean;
  children: FeatureNode[];
}

export type BuiltInRelationType = 'depends' | 'dataflow' | 'conflict' | 'sync';
export type RelationType = BuiltInRelationType | (string & {});

export interface NodeRelation {
  id: string;
  fromId: string;
  toId: string;
  type: RelationType;
  label?: string;
}

export interface TreeDecomposeResult {
  thinking: string;
  nodes: FeatureNode[];
  relations: NodeRelation[];
}

export interface NodeExpandResult {
  thinking: string;
  children: FeatureNode[];
}

export interface PromptVersion {
  id: string;
  createdAt: number;
  label: string;
  content: string;
  source: 'composed' | 'refined' | 'manual';
}

export interface ExecutionRun {
  id: string;
  createdAt: number;
  model: string;
  promptUsed: string;
  output: string;
  status: 'streaming' | 'done' | 'error';
  error?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface CompareRun {
  id: string;
  createdAt: number;
  model: string;
  rawRun: ExecutionRun;
  optimizedRun: ExecutionRun;
}

export interface WorkspaceFileSummary {
  revision?: string;
  path: string;
  size: number;
  included: boolean;
  content?: string;
  isKeyFile?: boolean;
}

export interface WorkspaceContext {
  rootPath: string;
  name: string;
  detectedStack: string[];
  treeText: string;
  files: WorkspaceFileSummary[];
  totalFilesScanned: number;
  scannedAt: number;
}

export type PromptTemplateId =
  | 'feature'
  | 'bugfix'
  | 'refactor'
  | 'ui'
  | 'review'
  | 'general';

export interface PromptTemplate {
  id: PromptTemplateId;
  name: string;
  shortDesc: string;
  targetOutputGuide: string;
  exampleInput: string;
}

export type ProjectCli = 'codex' | 'claude';
export type ProjectAssistant = ProjectCli | 'model';

export interface ProjectLink {
  root: string;
  mode: 'local' | ProjectAssistant;
  // Offline maps still support explicit editing, but never use an AI for background sync.
  editor?: ProjectAssistant;
  modelRevision?: string;
  revisions: Record<string, string>;
  syncedAt: number;
  paused?: boolean;
  changes?: string[];
}

export interface SessionRecord {
  project?: ProjectLink;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  templateId: PromptTemplateId;
  rawInput: string;
  thinkingLog: string;
  tree: FeatureNode[];
  relations: NodeRelation[];
  treeDirty: boolean;
  versions: PromptVersion[];
  activeVersionId: string;
  finalPrompt: string;
  executionRuns: ExecutionRun[];
  compareRuns: CompareRun[];
  cheapInputTokens: number;
  cheapOutputTokens: number;
  includeWorkspaceContext: boolean;
}

export type BuiltInExportFormat =
  | 'markdown'
  | 'cursor-mdc'
  | 'claude-md'
  | 'codex-agents-md'
  | 'json';

export type ExportFormat = BuiltInExportFormat | (string & {});

export interface ExportPromptPayload {
  title: string;
  rawInput: string;
  finalPrompt: string;
  tree: FeatureNode[];
  relations: NodeRelation[];
}

export interface ExportPromptOutput {
  filename: string;
  mime: string;
  content: string;
}

export interface ExportAdapter {
  id: string;
  label: string;
  description: string;
  render: (payload: ExportPromptPayload) => ExportPromptOutput;
}

export interface SavedTemplate {
  id: string;
  name: string;
  createdAt: number;
  rawInput: string;
  tree: FeatureNode[];
  relations: NodeRelation[];
  finalPrompt: string;
}

/**
 * Shared state snapshot written atomically to ~/.promptree/state.json
 * so the local MCP server and external AI coding agents (Cursor, Claude Code, Codex)
 * can read & update the live prompt tree in real time.
 */
export interface McpSharedState {
  schema: 'promptree-mcp-state/v1';
  updatedAt: number;
  updatedBy: 'desktop' | 'mcp';
  activeSessionId: string;
  variableValues: Record<string, string>;
  workspace: {
    rootPath: string;
    name: string;
    detectedStack: string[];
  } | null;
  sessions: SessionRecord[];
  templates: SavedTemplate[];
}

export interface McpServerInfo {
  stateFilePath: string;
  cliScriptPath: string;
  nodeExecutable: string;
  stateExists: boolean;
  cliExists: boolean;
  tools: Array<{ name: string; description: string }>;
}

export interface McpSelfTestResult {
  ok: boolean;
  latencyMs: number;
  toolCount: number;
  activeTitle?: string;
  message: string;
}

export interface DecomposeLimits {
  enabled: boolean;
  maxTopModules: number | null;
  maxChildrenPerNode: number | null;
  promptStyle: 'unlimited' | 'concise' | 'detailed';
  customRules: string;
}

export interface SkillDefinition {
  id: string;
  name: string;
  description: string;
  content: string;
  source: 'builtin' | 'local';
  filePath?: string;
}

export interface HttpProxyRequest {
  url: string;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  body?: string;
}

export interface StreamHandlers {
  onChunk: (delta: string) => void;
  onDone?: (fullText: string) => void;
  onError?: (error: Error) => void;
  signal?: AbortSignal;
}

export interface LlmTransport {
  requestJson: (req: HttpProxyRequest, signal?: AbortSignal) => Promise<{
    status: number;
    text: string;
  }>;
  requestStream: (
    req: HttpProxyRequest,
    onDataLine: (line: string) => void,
    signal?: AbortSignal
  ) => Promise<void>;
}
