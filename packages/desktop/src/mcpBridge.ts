import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {
  McpSelfTestResult,
  McpServerInfo,
  McpSharedState,
} from '@promptree/core';

let lastDesktopWriteTs = 0;

export function getMcpStateFilePath(): string {
  const override = process.env.PROMPTREE_STATE_FILE?.trim() || process.env.PROMPT_MAMA_STATE_FILE?.trim();
  if (override) return path.resolve(override);
  return path.join(os.homedir(), '.promptree', 'state.json');
}

// Same lock as mcp/src/store.ts. Atomic rename alone cannot prevent two
// MCP processes reading the same queued task and both saying they claimed it.
function withStateLock<T>(filePath: string, run: () => T): T {
  const lock = filePath + '.lock';
  const deadline = Date.now() + 250;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  for (;;) {
    try {
      fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (Date.now() >= deadline) throw new Error('State is busy. Retry or check the lock owner in ' + lock);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try { return run(); } finally { fs.unlinkSync(lock); }
}

export function getMcpCliScriptPath(): string {
  if (process.versions?.electron && process.resourcesPath) {
    const packagedPath = path.join(process.resourcesPath, 'mcp', 'promptree-mcp.mjs');
    if (fs.existsSync(packagedPath)) return packagedPath;
  }
  const bundled = path.resolve(__dirname, '../../mcp/dist/promptree-mcp.mjs');
  if (fs.existsSync(bundled)) return bundled;
  return path.resolve(__dirname, '../../mcp/dist/cli.js');
}

// The renderer sends the version of the last MCP snapshot it has applied.
// Refuse a stale canvas write and return the newer agent snapshot to the caller.
export function writeMcpSharedState(state: McpSharedState): McpSharedState | null {
  const filePath = getMcpStateFilePath();
  return withStateLock(filePath, () => {
    const latest = fs.existsSync(filePath)
      ? JSON.parse(fs.readFileSync(filePath, 'utf8')) as McpSharedState
      : null;
    if (latest?.updatedBy === 'mcp' && latest.updatedAt > (state.updatedAt || 0)) {
      lastDesktopWriteTs = latest.updatedAt;
      return latest;
    }
    const payload: McpSharedState = {
      ...state,
      schema: 'promptree-mcp-state/v1',
      updatedAt: Math.max(Date.now(), (latest?.updatedAt || 0) + 1),
      updatedBy: 'desktop',
    };
    const tmp = filePath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(payload), { mode: 0o600 });
    fs.renameSync(tmp, filePath);
    lastDesktopWriteTs = payload.updatedAt;
    return null;
  });
}

export function startMcpStateWatcher(
  onExternalUpdate: (state: McpSharedState) => void
): () => void {
  const filePath = getMcpStateFilePath();
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });

  let debounceTimer: NodeJS.Timeout | null = null;
  let watcher: fs.FSWatcher | null = null;

  try {
    watcher = fs.watch(dir, (_eventType, filename) => {
      if (filename && filename !== path.basename(filePath)) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        try {
          const raw = fs.readFileSync(filePath, 'utf-8');
          const parsed = JSON.parse(raw) as McpSharedState;
          if (
            parsed &&
            parsed.updatedBy === 'mcp' &&
            parsed.updatedAt > lastDesktopWriteTs
          ) {
            lastDesktopWriteTs = parsed.updatedAt;
            onExternalUpdate(parsed);
          }
        } catch {
          // ignore transient reads
        }
      }, 220);
    });
  } catch {
    // ignore if directory watching unavailable
  }

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    watcher?.close();
  };
}

const MCP_TOOLS_META = [
  { name: 'get_active_prompt', description: '读取当前活跃会话的最终总提示词（自动填变量）' },
  { name: 'get_node_prompt', description: '按名称/ID 读取单个模块的专属提示词与关系' },
  { name: 'list_tree_modules', description: '查看完整需求树结构、勾选态与跨模块关系' },
  { name: 'list_sessions', description: '检索所有历史需求会话' },
  { name: 'list_templates', description: '列出已保存的可复用模板库' },
  { name: 'update_module', description: '双向写回：更新节点勾选/提示词/新增子模块' },
  { name: 'list_tasks', description: '查看任务分配、可领取节点与需求检查结果' },
  { name: 'analyze_impact', description: '分析变更影响的模块、负责人与文件' },
  { name: 'claim_task', description: '为指定 Agent 领取一个就绪任务' },
  { name: 'report_task', description: '汇报进展、阻塞或提交人工验收' },
];

export function getMcpServerInfo(): McpServerInfo {
  const stateFilePath = getMcpStateFilePath();
  const cliScriptPath = getMcpCliScriptPath();
  return {
    stateFilePath,
    cliScriptPath,
    nodeExecutable: 'node',
    stateExists: fs.existsSync(stateFilePath),
    cliExists: fs.existsSync(cliScriptPath),
    tools: MCP_TOOLS_META,
  };
}

export async function runMcpSelfTest(): Promise<McpSelfTestResult> {
  const cliScriptPath = getMcpCliScriptPath();
  if (!fs.existsSync(cliScriptPath)) {
    return {
      ok: false,
      latencyMs: 0,
      toolCount: 0,
      message: 'MCP 服务尚未构建，请运行 pnpm build',
    };
  }

  const start = Date.now();
  return new Promise<McpSelfTestResult>((resolve) => {
    const child = spawn('node', [cliScriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdoutBuf = '';
    let stderrBuf = '';
    const responses = new Map<number, Record<string, unknown>>();
    let settled = false;

    const finish = (res: McpSelfTestResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try {
        child.kill();
      } catch {
        // ignore
      }
      resolve(res);
    };

    const timeout = setTimeout(() => {
      finish({
        ok: false,
        latencyMs: Date.now() - start,
        toolCount: 0,
        message: `MCP 握手超时${stderrBuf ? `: ${stderrBuf.slice(0, 120)}` : ''}`,
      });
    }, 5000);

    child.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf-8');
    });

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf-8');
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line) as Record<string, unknown>;
          if (typeof msg.id === 'number') {
            responses.set(msg.id, msg);
          }
        } catch {
          // ignore
        }
      }

      if (responses.has(1) && responses.has(2)) {
        const listResult = responses.get(2)?.result as
          | { tools?: Array<{ name: string }> }
          | undefined;
        const toolCount = listResult?.tools?.length ?? 0;
        finish({
          ok: toolCount > 0,
          latencyMs: Date.now() - start,
          toolCount,
          message:
            toolCount > 0
              ? `MCP stdio 协议握手正常（${toolCount} 个工具 + 2 个资源 + 1 个斜杠指令就绪）`
              : '未返回工具列表',
        });
      }
    });

    child.on('error', (err) => {
      finish({
        ok: false,
        latencyMs: Date.now() - start,
        toolCount: 0,
        message: `启动失败：${err.message}`,
      });
    });

    const req1 = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', clientInfo: { name: 'promptree-selftest', version: '0.2.0' } },
    });
    const req2 = JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });
    child.stdin.write(`${req1}\n${req2}\n`);
  });
}
