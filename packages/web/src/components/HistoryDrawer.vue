<script setup lang="ts">
import { computed, ref } from 'vue';
import { Bookmark, Plus, Search, Trash2 } from 'lucide-vue-next';
import { useSession } from '@/composables/useSession';
import { useI18n } from '@/composables/useI18n';

const { t } = useI18n();

const {
  sessions,
  savedTemplates,
  activeSessionId,
  createSession,
  selectSession,
  deleteSession,
  applyTemplate,
  deleteTemplate,
} = useSession();

const drawerMode = ref<'sessions' | 'templates'>('sessions');
const query = ref('');

const filteredSessions = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return sessions.value;
  return sessions.value.filter(
    (s) =>
      (s.title || '').toLowerCase().includes(q) ||
      (s.rawInput || '').toLowerCase().includes(q)
  );
});

const filteredTemplates = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return savedTemplates.value;
  return savedTemplates.value.filter(
    (t) =>
      t.name.toLowerCase().includes(q) ||
      (t.rawInput || '').toLowerCase().includes(q)
  );
});
</script>

<template>
  <aside
    class="w-[220px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex flex-col h-full select-none"
  >
    <div class="p-2.5 space-y-2">
      <button
        type="button"
        class="w-full h-8 px-2.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] hover:opacity-90 text-xs font-medium flex items-center justify-center gap-1.5 transition-opacity"
        @click="createSession()"
      >
        <Plus class="w-3.5 h-3.5" />
        <span>{{ t('history.new') }}</span>
      </button>

      <div class="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[var(--bg-subtle)] text-[11px]">
        <button
          type="button"
          class="h-6 rounded-md transition-colors"
          :class="
            drawerMode === 'sessions'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          "
          @click="drawerMode = 'sessions'"
        >
          {{ t('history.tabHistory', { count: sessions.length }) }}
        </button>
        <button
          type="button"
          class="h-6 rounded-md transition-colors"
          :class="
            drawerMode === 'templates'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          "
          @click="drawerMode = 'templates'"
        >
          {{ t('history.tabTemplates', { count: savedTemplates.length }) }}
        </button>
      </div>

      <div class="relative">
        <Search class="w-3 h-3 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          v-model="query"
          type="text"
          :placeholder="drawerMode === 'sessions' ? t('history.searchHistory') : t('history.searchTemplates')"
          class="w-full h-7 pl-7 pr-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
        />
      </div>
    </div>

    <div v-if="drawerMode === 'sessions'" class="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
      <div
        v-for="item in filteredSessions"
        :key="item.id"
        class="group relative rounded-md px-2.5 py-1.5 cursor-pointer transition-colors flex items-center justify-between gap-1"
        :class="
          item.id === activeSessionId
            ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]'
        "
        @click="selectSession(item.id)"
      >
        <span class="text-xs truncate">{{ item.title || '未命名' }}</span>

        <button
          type="button"
          class="opacity-0 group-hover:opacity-100 p-0.5 rounded text-[var(--text-muted)] hover:text-rose-500 transition-opacity shrink-0"
          title="删除"
          @click.stop="deleteSession(item.id)"
        >
          <Trash2 class="w-3 h-3" />
        </button>
      </div>
    </div>

    <div v-else class="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
      <div
        v-for="tpl in filteredTemplates"
        :key="tpl.id"
        class="group rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] px-2.5 py-2 cursor-pointer transition-colors"
        @click="applyTemplate(tpl.id)"
      >
        <div class="flex items-center justify-between gap-1">
          <div class="flex items-center gap-1.5 min-w-0">
            <Bookmark class="w-3 h-3 text-emerald-600 shrink-0" />
            <span class="text-xs font-medium text-[var(--text-primary)] truncate">
              {{ tpl.name }}
            </span>
          </div>
          <button
            type="button"
            class="opacity-0 group-hover:opacity-100 p-0.5 rounded text-[var(--text-muted)] hover:text-rose-500 transition-opacity shrink-0"
            title="删除模板"
            @click.stop="deleteTemplate(tpl.id)"
          >
            <Trash2 class="w-3 h-3" />
          </button>
        </div>
        <div class="mt-0.5 text-[10.5px] text-[var(--text-muted)] truncate">
          {{ t('history.templateMeta', { count: tpl.tree.length }) }}
        </div>
      </div>

      <div
        v-if="filteredTemplates.length === 0"
        class="py-8 px-3 text-center text-[11px] text-[var(--text-muted)] leading-relaxed"
      >
        {{ t('history.emptyTemplates') }}
      </div>
    </div>
  </aside>
</template>
