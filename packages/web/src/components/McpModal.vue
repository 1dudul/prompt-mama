<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Plug,
  Terminal,
  X,
  XCircle,
} from 'lucide-vue-next';
import type { McpSelfTestResult, McpServerInfo } from '@promptree/core';
import { useSession } from '@/composables/useSession';
import { useI18n } from '@/composables/useI18n';

const { locale, t } = useI18n();

const localizedTools = computed(() =>
  locale.value === 'en'
    ? [
        { name: 'get_active_prompt', description: 'Read the active finalized prompt (with variables filled)' },
        { name: 'get_node_prompt', description: 'Read one module prompt & direct cross-module links' },
        { name: 'list_tree_modules', description: 'Inspect full tree hierarchy, checked state & relations' },
        { name: 'list_sessions', description: 'Search & list saved requirement sessions' },
        { name: 'list_templates', description: 'List reusable prompt/tree templates' },
        { name: 'update_module', description: 'Bidirectionally update nodes live on the canvas' },
        { name: 'list_tasks', description: 'View assignments, ready tasks and validation issues' },
        { name: 'analyze_impact', description: 'Trace affected tasks, owners and files' },
        { name: 'claim_task', description: 'Claim one ready task for a named agent' },
        { name: 'report_task', description: 'Report progress, blockers or request review' },
      ]
    : info.value?.tools ?? [
        { name: 'get_active_prompt', description: '读取当前活跃总提示词（自动填变量）' },
        { name: 'get_node_prompt', description: '按名称/ID 读取单个模块提示词与关系' },
        { name: 'list_tree_modules', description: '查看完整树结构、勾选态与跨模块关系' },
        { name: 'list_sessions', description: '检索所有历史需求会话' },
        { name: 'list_templates', description: '读取已保存的可复用模板库' },
        { name: 'update_module', description: '双向写回更新画布节点' },
        { name: 'list_tasks', description: '查看任务分配、可领取节点与需求检查结果' },
        { name: 'analyze_impact', description: '分析变更影响的模块、负责人与文件' },
        { name: 'claim_task', description: '为指定 Agent 领取一个就绪任务' },
        { name: 'report_task', description: '汇报进展、阻塞或提交人工验收' },
      ]
);

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const { activeSession, treeCounts, notify } = useSession();

const info = ref<McpServerInfo | null>(null);
const clientTab = ref<'cursor' | 'claude' | 'codex'>('cursor');
const testing = ref(false);
const testResult = ref<McpSelfTestResult | null>(null);
const copiedKey = ref('');

async function loadInfo() {
  if (!window.promptree?.getMcpInfo) return;
  try {
    info.value = await window.promptree.getMcpInfo();
  } catch {
    info.value = null;
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      testResult.value = null;
      void loadInfo();
    }
  }
);

const cliPath = computed(
  () => info.value?.cliScriptPath || '<path-to-promptree>/packages/mcp/dist/promptree-mcp.mjs'
);

const snippetText = computed(() => {
  const scriptPath = cliPath.value;
  if (clientTab.value === 'claude') {
    return `claude mcp add promptree -- node "${scriptPath}"`;
  }
  if (clientTab.value === 'codex') {
    return `codex mcp add promptree -- node "${scriptPath}"`;
  }
  return JSON.stringify(
    {
      mcpServers: {
        'promptree': {
          command: 'node',
          args: [scriptPath],
        },
      },
    },
    null,
    2
  );
});

async function copySnippet() {
  try {
    if (window.promptree?.copyText) {
      await window.promptree.copyText(snippetText.value);
    } else {
      await navigator.clipboard.writeText(snippetText.value);
    }
    copiedKey.value = clientTab.value;
    notify(locale.value === 'en' ? 'MCP configuration copied' : '已复制 MCP 接入配置');
    setTimeout(() => {
      if (copiedKey.value === clientTab.value) copiedKey.value = '';
    }, 1600);
  } catch {
    notify(locale.value === 'en' ? 'Copy failed' : '复制失败');
  }
}

async function runSelfTest() {
  if (!window.promptree?.testMcpServer) return;
  testing.value = true;
  testResult.value = null;
  try {
    testResult.value = await window.promptree.testMcpServer();
    await loadInfo();
  } finally {
    testing.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 bg-black/25 backdrop-blur-[1px] flex items-center justify-center p-4"
      @click.self="emit('close')"
    >
      <div
        class="w-full max-w-xl max-h-[84vh] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl flex flex-col overflow-hidden"
      >
        <!-- Header -->
        <div
          class="px-5 h-12 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3"
        >
          <div class="flex items-center gap-2">
            <Plug class="w-3.5 h-3.5 text-emerald-600" />
            <span class="text-[13px] font-medium text-[var(--text-primary)]">
              {{ t('mcp.title') }}
            </span>
          </div>
          <button
            type="button"
            class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            @click="emit('close')"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <!-- Body -->
        <div class="flex-1 overflow-y-auto p-5 space-y-4">
          <!-- Live Sync Status -->
          <div
            class="p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-between gap-3"
          >
            <div class="min-w-0 space-y-0.5">
              <div class="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                <span
                  class="w-2 h-2 rounded-full shrink-0"
                  :class="info?.cliExists ? 'bg-emerald-500' : 'bg-amber-500'"
                />
                <span>
                  {{ info?.cliExists ? t('mcp.ready') : t('mcp.desktopOnly') }}
                </span>
              </div>
              <div class="text-[11px] text-[var(--text-muted)] truncate">
                {{ t('mcp.activeSummary', { title: activeSession.title || 'promptree', count: treeCounts.checked }) }}
              </div>
            </div>

            <button
              v-if="info"
              type="button"
              :disabled="testing"
              class="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] flex items-center gap-1.5 shrink-0"
              @click="runSelfTest"
            >
              <Loader2 v-if="testing" class="w-3.5 h-3.5 animate-spin" />
              <Terminal v-else class="w-3.5 h-3.5" />
              <span>{{ t('mcp.selfTest') }}</span>
            </button>
          </div>

          <div
            v-if="testResult"
            class="px-3 py-2 rounded-lg border text-xs flex items-center gap-2"
            :class="
              testResult.ok
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-rose-200 bg-rose-50/70 text-rose-700'
            "
          >
            <CheckCircle2 v-if="testResult.ok" class="w-3.5 h-3.5 shrink-0" />
            <XCircle v-else class="w-3.5 h-3.5 shrink-0" />
            <span>{{ testResult.message }} ({{ testResult.latencyMs }}ms)</span>
          </div>

          <!-- 1-click client config -->
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg-subtle)] text-[11.5px]">
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-md transition-colors"
                  :class="
                    clientTab === 'cursor'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  "
                  @click="clientTab = 'cursor'"
                >
                  Cursor / Antigravity
                </button>
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-md transition-colors"
                  :class="
                    clientTab === 'claude'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  "
                  @click="clientTab = 'claude'"
                >
                  Claude Code
                </button>
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-md transition-colors"
                  :class="
                    clientTab === 'codex'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  "
                  @click="clientTab = 'codex'"
                >
                  Codex CLI
                </button>
              </div>

              <button
                type="button"
                class="h-7 px-2.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] hover:opacity-90 text-[11.5px] font-medium flex items-center gap-1"
                @click="copySnippet"
              >
                <Check v-if="copiedKey === clientTab" class="w-3 h-3" />
                <Copy v-else class="w-3 h-3" />
                <span>{{ copiedKey === clientTab ? t('drawer.copied') : t('mcp.copyConfig') }}</span>
              </button>
            </div>

            <pre
              class="p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-[11.5px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-all select-all"
            >{{ snippetText }}</pre>
          </div>

          <!-- Exposed MCP Tools -->
          <div class="space-y-1.5">
            <div class="text-[11.5px] font-medium text-[var(--text-secondary)]">
              {{ t('mcp.toolsHeading') }}
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <div
                v-for="tool in localizedTools"
                :key="tool.name"
                class="px-2.5 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70"
              >
                <div class="font-mono text-[11px] font-medium text-[var(--text-primary)]">
                  {{ tool.name }}
                </div>
                <div class="text-xs text-[var(--text-secondary)] mt-0.5">
                  {{ tool.description }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div
          class="px-5 py-3 border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-muted)]"
        >
          <span class="font-mono truncate max-w-[360px]">
            {{ info?.stateFilePath || '~/.promptree/state.json' }}
          </span>
          <button
            type="button"
            class="h-8 px-4 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] text-xs font-medium shrink-0"
            @click="emit('close')"
          >
            {{ t('settings.done') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
