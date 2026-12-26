<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  PlugZap,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-vue-next';
import {
  getProviderPreset,
  PROVIDER_PRESETS,
  type ProviderId,
} from '@promptree/core';
import { useSettings } from '@/composables/useSettings';
import { useSession } from '@/composables/useSession';
import { useI18n } from '@/composables/useI18n';
import { sharedLlmClient } from '@/utils/transport';

const props = defineProps<{
  open: boolean;
  initialTab?: 'api' | 'limits' | 'general';
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const { settings, applyProviderPreset } = useSettings();
const {
  sessions,
  savedTemplates,
  exportSessionsBackup,
  importSessionsBackup,
  clearAllSessions,
} = useSession();
const { locale, t } = useI18n();

const activeTab = ref<'api' | 'limits' | 'general'>('api');
const showKey = ref(false);
const testing = ref(false);
const testResult = ref<{ ok: boolean; latencyMs: number; message: string } | null>(null);
const importInputRef = ref<HTMLInputElement | null>(null);

const MAX_TOKEN_PRESETS = [8192, 16384, 32768, 65536];

const TOP_OPTIONS = computed<Array<{ label: string; value: number | null }>>(() => [
  { label: t('limits.unlimited'), value: null },
  { label: '3', value: 3 },
  { label: '4', value: 4 },
  { label: '5', value: 5 },
  { label: '6', value: 6 },
]);

const CHILD_OPTIONS = computed<Array<{ label: string; value: number | null }>>(() => [
  { label: t('limits.unlimited'), value: null },
  { label: '3', value: 3 },
  { label: '5', value: 5 },
  { label: '8', value: 8 },
]);

const STYLE_OPTIONS = computed<
  Array<{ label: string; value: 'unlimited' | 'concise' | 'detailed' }>
>(() => [
  { label: t('limits.unlimited'), value: 'unlimited' },
  { label: t('limits.concise'), value: 'concise' },
  { label: t('limits.detailed'), value: 'detailed' },
]);

watch(
  () => [props.open, props.initialTab] as const,
  ([isOpen, tab]) => {
    if (isOpen) {
      activeTab.value = tab ?? 'api';
      testResult.value = null;
      showKey.value = false;
    }
  }
);

const activePreset = computed(() => getProviderPreset(settings.model.providerId));

function confirmEndpoint(next: string) {
  const model = settings.model;
  if (!model.apiKey || next === model.baseUrl) return true;
  try {
    if (new URL(next).origin === new URL(model.baseUrl).origin) return true;
  } catch { /* An incomplete address cannot be trusted with the existing key. */ }
  if (!window.confirm(locale.value === 'en'
    ? 'Changing the API server will clear the current API key. Continue?'
    : '更换 API 服务器会清空当前密钥。确认更换？')) return false;
  model.apiKey = '';
  showKey.value = false;
  return true;
}

function handleEndpointChange(input: HTMLInputElement) {
  const next = input.value.trim();
  if (confirmEndpoint(next)) settings.model.baseUrl = next;
  input.value = settings.model.baseUrl;
  testResult.value = null;
}

function handleProviderChange(select: HTMLSelectElement) {
  const providerId = select.value as ProviderId;
  if (!confirmEndpoint(getProviderPreset(providerId).baseUrl)) {
    select.value = settings.model.providerId;
    return;
  }
  applyProviderPreset(providerId);
  testResult.value = null;
}

function resetLimits() {
  settings.model.maxTokens = 16384;
  settings.decomposeLimits.enabled = false;
  settings.decomposeLimits.maxTopModules = null;
  settings.decomposeLimits.maxChildrenPerNode = null;
  settings.decomposeLimits.promptStyle = 'unlimited';
  settings.decomposeLimits.customRules = '';
}

async function runConnectionTest() {
  testing.value = true;
  testResult.value = null;
  try {
    const res = await sharedLlmClient.testConnection(settings.model);
    if (res.ok && locale.value === 'en') {
      testResult.value = {
        ...res,
        message: 'Connected (OK)',
      };
    } else {
      testResult.value = res;
    }
  } finally {
    testing.value = false;
  }
}

async function handleImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const text = await file.text();
  importSessionsBackup(text);
  input.value = '';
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
        class="w-full max-w-lg max-h-[86vh] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl flex flex-col overflow-hidden"
      >
        <!-- Header + 3 Clean Tabs -->
        <div
          class="px-5 h-12 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0"
        >
          <div class="flex items-center gap-5 text-xs">
            <button
              type="button"
              class="h-12 border-b-2 transition-colors"
              :class="
                activeTab === 'api'
                  ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-medium'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              "
              @click="activeTab = 'api'"
            >
              {{ t('settings.tabApi') }}
            </button>

            <button
              type="button"
              class="h-12 border-b-2 transition-colors flex items-center gap-1.5"
              :class="
                activeTab === 'limits'
                  ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-medium'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              "
              @click="activeTab = 'limits'"
            >
              <span>{{ t('settings.tabLimits') }}</span>
              <span
                v-if="settings.decomposeLimits.enabled"
                class="w-1.5 h-1.5 rounded-full bg-amber-500"
              />
            </button>

            <button
              type="button"
              class="h-12 border-b-2 transition-colors"
              :class="
                activeTab === 'general'
                  ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-medium'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              "
              @click="activeTab = 'general'"
            >
              {{ t('settings.tabGeneral') }}
            </button>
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
          <!-- TAB 1: Model API -->
          <template v-if="activeTab === 'api'">
            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1">
                <label class="block text-[11.5px] text-[var(--text-secondary)]">
                  {{ t('settings.provider') }}
                </label>
                <select
                  :value="settings.model.providerId"
                  class="w-full h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
                  @change="
                    handleProviderChange($event.target as HTMLSelectElement)
                  "
                >
                  <option v-for="p in PROVIDER_PRESETS" :key="p.id" :value="p.id">
                    {{ p.name }}
                  </option>
                </select>
              </div>

              <div class="space-y-1">
                <label class="block text-[11.5px] text-[var(--text-secondary)]">
                  {{ t('settings.protocol') }}
                </label>
                <select
                  v-model="settings.model.protocol"
                  class="w-full h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
                >
                  <option value="openai">{{ t('settings.protocolOpenai') }}</option>
                  <option value="anthropic">{{ t('settings.protocolAnthropic') }}</option>
                </select>
              </div>
            </div>

            <div class="space-y-1">
              <label class="block text-[11.5px] text-[var(--text-secondary)]">
                {{ t('settings.baseUrl') }}
              </label>
              <input
                :value="settings.model.baseUrl"
                @change="handleEndpointChange($event.target as HTMLInputElement)"
                type="text"
                placeholder="https://api.deepseek.com/v1"
                class="w-full h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-xs text-[var(--text-primary)]"
              />
            </div>

            <div class="space-y-1">
              <label class="block text-[11.5px] text-[var(--text-secondary)]">
                {{ t('settings.apiKey') }}{{ activePreset.requiresApiKey ? '' : t('settings.apiKeyOptional') }}
              </label>
              <div class="relative">
                <input
                  v-model="settings.model.apiKey"
                  :type="showKey ? 'text' : 'password'"
                  placeholder="sk-..."
                  class="w-full h-8 pl-2.5 pr-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-xs text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  class="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  @click="showKey = !showKey"
                >
                  <EyeOff v-if="showKey" class="w-3.5 h-3.5" />
                  <Eye v-else class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div class="space-y-1.5">
              <label class="block text-[11.5px] text-[var(--text-secondary)]">
                {{ t('settings.model') }}
              </label>
              <input
                v-model="settings.model.model"
                type="text"
                class="w-full h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-xs text-[var(--text-primary)]"
              />
              <div v-if="activePreset.defaultModels.length" class="flex items-center gap-1.5 flex-wrap">
                <button
                  v-for="m in activePreset.defaultModels"
                  :key="m.id"
                  type="button"
                  class="px-2 py-0.5 rounded-md text-[11px] font-mono border transition-colors"
                  :class="
                    settings.model.model === m.id
                      ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-surface)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  "
                  @click="settings.model.model = m.id"
                >
                  {{ m.id }}
                </button>
              </div>
            </div>

            <div class="w-1/2 pr-1.5 space-y-1">
              <label class="block text-[11px] text-[var(--text-muted)]">
                {{ t('settings.temperature') }}
              </label>
              <input
                v-model.number="settings.model.temperature"
                type="number"
                step="0.1"
                min="0"
                max="1.5"
                class="w-full h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-xs text-[var(--text-primary)] tabular-nums"
              />
            </div>

            <!-- Connection test -->
            <div class="flex items-center gap-3 pt-1">
              <button
                type="button"
                :disabled="testing"
                class="h-8 px-3.5 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5 shrink-0 transition-colors"
                @click="runConnectionTest"
              >
                <Loader2 v-if="testing" class="w-3.5 h-3.5 animate-spin" />
                <PlugZap v-else class="w-3.5 h-3.5" />
                <span>{{ testing ? t('settings.testing') : t('settings.testConn') }}</span>
              </button>

              <span
                v-if="testResult"
                class="text-xs flex items-center gap-1.5 min-w-0"
                :class="testResult.ok ? 'text-emerald-600' : 'text-rose-600'"
              >
                <CheckCircle2 v-if="testResult.ok" class="w-3.5 h-3.5 shrink-0" />
                <XCircle v-else class="w-3.5 h-3.5 shrink-0" />
                <span class="truncate">{{ testResult.message }} ({{ testResult.latencyMs }}ms)</span>
              </span>
            </div>
          </template>

          <!-- TAB 2: Output & Decomposition Limits -->
          <template v-else-if="activeTab === 'limits'">
            <div class="space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <label class="text-xs font-medium text-[var(--text-primary)]">
                  {{ t('settings.maxTokens') }}
                </label>
                <span class="text-[11px] text-[var(--text-muted)]">
                  {{ t('settings.maxTokensDesc') }}
                </span>
              </div>
              <div class="flex items-center gap-2 flex-wrap">
                <input
                  v-model.number="settings.model.maxTokens"
                  type="number"
                  step="1024"
                  min="1024"
                  max="131072"
                  class="w-32 h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-xs text-[var(--text-primary)] tabular-nums"
                />
                <button
                  v-for="preset in MAX_TOKEN_PRESETS"
                  :key="preset"
                  type="button"
                  class="px-2 py-1 rounded-md font-mono text-[11px] border transition-colors tabular-nums"
                  :class="
                    settings.model.maxTokens === preset
                      ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-surface)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  "
                  @click="settings.model.maxTokens = preset"
                >
                  {{ preset }}
                </button>
              </div>
            </div>

            <label
              class="flex items-center justify-between gap-4 p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] cursor-pointer"
            >
              <div>
                <div class="text-xs font-medium text-[var(--text-primary)]">
                  {{ t('limits.enable') }}
                </div>
                <div class="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {{ t('limits.enableDesc') }}
                </div>
              </div>
              <input
                v-model="settings.decomposeLimits.enabled"
                type="checkbox"
                class="h-4 w-4 rounded accent-[var(--text-primary)]"
              />
            </label>

            <div
              class="space-y-3.5 transition-opacity"
              :class="settings.decomposeLimits.enabled ? 'opacity-100' : 'opacity-45 pointer-events-none'"
            >
              <div class="grid grid-cols-2 gap-3">
                <div class="space-y-1.5">
                  <div class="text-[11.5px] text-[var(--text-secondary)]">{{ t('limits.maxTop') }}</div>
                  <div class="flex items-center gap-1 flex-wrap">
                    <button
                      v-for="opt in TOP_OPTIONS"
                      :key="opt.label"
                      type="button"
                      class="px-2 py-0.5 rounded-md text-[11px] border transition-colors"
                      :class="
                        settings.decomposeLimits.maxTopModules === opt.value
                          ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-surface)]'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      "
                      @click="settings.decomposeLimits.maxTopModules = opt.value"
                    >
                      {{ opt.label }}
                    </button>
                  </div>
                </div>

                <div class="space-y-1.5">
                  <div class="text-[11.5px] text-[var(--text-secondary)]">{{ t('limits.maxChild') }}</div>
                  <div class="flex items-center gap-1 flex-wrap">
                    <button
                      v-for="opt in CHILD_OPTIONS"
                      :key="opt.label"
                      type="button"
                      class="px-2 py-0.5 rounded-md text-[11px] border transition-colors"
                      :class="
                        settings.decomposeLimits.maxChildrenPerNode === opt.value
                          ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-surface)]'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      "
                      @click="settings.decomposeLimits.maxChildrenPerNode = opt.value"
                    >
                      {{ opt.label }}
                    </button>
                  </div>
                </div>
              </div>

              <div class="space-y-1.5">
                <div class="text-[11.5px] text-[var(--text-secondary)]">{{ t('limits.style') }}</div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <button
                    v-for="opt in STYLE_OPTIONS"
                    :key="opt.value"
                    type="button"
                    class="px-2.5 py-1 rounded-md text-xs border transition-colors"
                    :class="
                      settings.decomposeLimits.promptStyle === opt.value
                        ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-surface)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    "
                    @click="settings.decomposeLimits.promptStyle = opt.value"
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>

              <div class="space-y-1.5">
                <div class="text-[11.5px] text-[var(--text-secondary)]">{{ t('limits.custom') }}</div>
                <textarea
                  v-model="settings.decomposeLimits.customRules"
                  rows="3"
                  :placeholder="t('limits.customPlaceholder')"
                  class="w-full p-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>
            </div>
          </template>

          <!-- TAB 3: General & Data -->
          <template v-else>
            <label
              class="flex items-center justify-between gap-4 p-3 rounded-lg border border-[var(--border-hairline)] cursor-pointer"
            >
              <div>
                <div class="text-xs font-medium text-[var(--text-primary)]">
                  {{ t('settings.autoAssemble') }}
                </div>
                <div class="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {{ t('settings.autoAssembleDesc') }}
                </div>
              </div>
              <input
                v-model="settings.autoAssembleAfterDecompose"
                type="checkbox"
                class="h-4 w-4 rounded accent-[var(--text-primary)]"
              />
            </label>

            <div class="p-3 rounded-lg border border-[var(--border-hairline)] space-y-2.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-medium text-[var(--text-primary)]">{{ t('settings.dataBackup') }}</span>
                <span class="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {{ t('settings.dataCounts', { sessions: sessions.length, templates: savedTemplates.length }) }}
                </span>
              </div>
              <div class="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  class="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-xs text-[var(--text-primary)] flex items-center gap-1.5"
                  @click="exportSessionsBackup"
                >
                  <Download class="w-3.5 h-3.5" />
                  <span>{{ t('settings.exportBackup') }}</span>
                </button>

                <button
                  type="button"
                  class="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-xs text-[var(--text-primary)] flex items-center gap-1.5"
                  @click="importInputRef?.click()"
                >
                  <Upload class="w-3.5 h-3.5" />
                  <span>{{ t('settings.importBackup') }}</span>
                </button>
                <input
                  ref="importInputRef"
                  type="file"
                  accept="application/json,.json"
                  class="hidden"
                  @change="handleImportFile"
                />

                <button
                  type="button"
                  class="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:border-rose-400 text-xs text-[var(--text-muted)] hover:text-rose-600 flex items-center gap-1.5 ml-auto"
                  @click="clearAllSessions"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                  <span>{{ t('settings.clearSessions') }}</span>
                </button>
              </div>
            </div>
          </template>
        </div>

        <!-- Footer -->
        <div
          class="px-5 py-3 border-t border-[var(--border-hairline)] flex items-center justify-between shrink-0"
        >
          <button
            v-if="activeTab === 'limits'"
            type="button"
            class="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            @click="resetLimits"
          >
            {{ t('limits.reset') }}
          </button>
          <span v-else />

          <button
            type="button"
            class="h-8 px-4 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] text-xs font-medium"
            @click="emit('close')"
          >
            {{ t('settings.done') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
