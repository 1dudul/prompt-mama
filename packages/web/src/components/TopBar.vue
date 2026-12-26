<script setup lang="ts">
import {
  ListChecks,
  Folder,
  Moon,
  PanelLeft,
  Plug,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-vue-next';
import { useSettings } from '@/composables/useSettings';
import { useWorkspace } from '@/composables/useWorkspace';
import { useSkills } from '@/composables/useSkills';
import { useI18n } from '@/composables/useI18n';

defineProps<{
  sidebarOpen: boolean;
  issueCount: number;
}>();

const emit = defineEmits<{
  (e: 'toggle-sidebar'): void;
  (e: 'open-settings', tab?: 'api' | 'limits' | 'general'): void;
  (e: 'open-workspace'): void;
  (e: 'open-skills'): void;
  (e: 'open-mcp'): void;
  (e: 'open-workbench'): void;
}>();

const { settings, toggleTheme, hasValidModelConfig } = useSettings();
const { workspace } = useWorkspace();
const { activeSkills } = useSkills();
const { locale, toggleLocale, t } = useI18n();

function shortModel(name: string): string {
  return name.replace(/-\d{8}$/, '').split('/').pop() || name;
}
</script>

<template>
  <header
    class="h-11 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 flex items-center justify-between gap-3 select-none app-drag"
  >
    <!-- Left -->
    <div class="flex items-center gap-0 sm:gap-1.5 min-w-0 app-no-drag">
      <button
        type="button"
        class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="sidebarOpen ? t('topbar.collapseHistory') : t('topbar.history')"
        @click="emit('toggle-sidebar')"
      >
        <PanelLeft class="w-4 h-4" />
      </button>

      <span class="hidden min-[440px]:inline text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] px-1 whitespace-nowrap">
        promptree
      </span>

      <span class="hidden sm:inline text-[var(--border-strong)]">/</span>

      <button
        type="button"
        class="h-7 px-2 rounded-md text-xs flex items-center gap-1.5 transition-colors max-w-[180px]"
        :class="
          workspace
            ? 'text-[var(--text-primary)] bg-[var(--bg-subtle)]'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
        "
        :title="t('topbar.workspaceTitle')"
        @click="emit('open-workspace')"
      >
        <Folder class="w-3.5 h-3.5 shrink-0" />
        <span class="hidden md:inline truncate">{{ workspace ? workspace.name : t('topbar.workspace') }}</span>
      </button>

      <button
        type="button"
        class="h-7 px-2 rounded-md text-xs flex items-center gap-1 transition-colors"
        :class="
          activeSkills.length > 0
            ? 'text-[var(--text-primary)] bg-[var(--bg-subtle)]'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
        "
        :title="t('topbar.skillTitle')"
        @click="emit('open-skills')"
      >
        <Sparkles class="w-3 h-3 text-emerald-600 shrink-0" />
        <span class="hidden md:inline">{{ t('topbar.skill') }}</span>
        <span v-if="activeSkills.length" class="hidden md:inline text-[10.5px] text-[var(--text-muted)] tabular-nums">
          {{ activeSkills.length }}
        </span>
      </button>

      <button
        type="button"
        class="h-7 px-2 rounded-md text-xs flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="t('topbar.mcpTitle')"
        @click="emit('open-mcp')"
      >
        <Plug class="w-3 h-3 text-emerald-600 shrink-0" />
        <span class="hidden md:inline">{{ t('topbar.mcp') }}</span>
      </button>

      <button
        type="button"
        class="h-7 px-2 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
        aria-haspopup="dialog"
        :title="locale === 'zh' ? '任务工作台' : 'Task workbench'"
        @click="emit('open-workbench')"
      >
        <ListChecks class="w-4 h-4 text-emerald-600 shrink-0" />
        <span class="hidden min-[520px]:inline">{{ locale === 'zh' ? '工作台' : 'Workbench' }}</span>
        <span v-if="issueCount" class="px-1.5 tabular-nums rounded bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100">
          {{ issueCount }} {{ locale === 'zh' ? '待检查' : issueCount === 1 ? 'issue' : 'issues' }}
        </span>
      </button>
    </div>

    <!-- Center: Single active model pill -->
    <div class="hidden xl:flex items-center text-xs app-no-drag min-w-0">
      <button
        type="button"
        class="h-7 px-2.5 rounded-md min-w-0 flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="t('topbar.activeModel')"
        @click="emit('open-settings', 'api')"
      >
        <span
          class="w-1.5 h-1.5 rounded-full shrink-0"
          :class="hasValidModelConfig() ? 'bg-emerald-500' : 'bg-amber-400'"
        />
        <span class="font-mono text-[11.5px] truncate">
          {{ shortModel(settings.model.model) }}
        </span>
      </button>
    </div>

    <!-- Right -->
    <div class="flex items-center gap-1 app-no-drag">
      <button
        v-if="!hasValidModelConfig()"
        type="button"
        class="hidden sm:inline h-6 px-2.5 rounded-full bg-amber-50 border border-amber-200 text-[11px] text-amber-800 hover:bg-amber-100 transition-colors mr-1 whitespace-nowrap"
        @click="emit('open-settings', 'api')"
      >
        {{ t('topbar.setupApi') }}
      </button>

      <button
        type="button"
        class="h-7 px-1.5 rounded-md font-mono text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="t('topbar.switchLang')"
        @click="toggleLocale"
      >
        {{ locale === 'zh' ? 'EN' : '中' }}
      </button>

      <button
        type="button"
        class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="settings.theme === 'dark' ? t('topbar.lightMode') : t('topbar.darkMode')"
        @click="toggleTheme"
      >
        <Sun v-if="settings.theme === 'dark'" class="w-3.5 h-3.5" />
        <Moon v-else class="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="t('topbar.settings')"
        @click="emit('open-settings', 'api')"
      >
        <Settings class="w-3.5 h-3.5" />
      </button>
    </div>
  </header>
</template>
