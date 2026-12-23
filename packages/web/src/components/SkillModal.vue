<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, Plus, RefreshCw, Search, Sparkles, X } from 'lucide-vue-next';
import { useSkills } from '@/composables/useSkills';
import { useI18n } from '@/composables/useI18n';

const { t } = useI18n();

defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const {
  availableSkills,
  activeSkills,
  isRefreshingSkills,
  refreshSkills,
  createCustomSkill,
  toggleSkill,
  isSkillActive,
} = useSkills();

const query = ref('');
const creating = ref(false);
const newName = ref('');
const newDesc = ref('');
const newContent = ref('');
const saving = ref(false);

const filteredSkills = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return availableSkills.value;
  return availableSkills.value.filter(
    (s) =>
      s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
  );
});

async function submitCustomSkill() {
  if (!newName.value.trim() || !newContent.value.trim()) return;
  saving.value = true;
  try {
    await createCustomSkill({
      name: newName.value,
      description: newDesc.value,
      content: newContent.value,
    });
    newName.value = '';
    newDesc.value = '';
    newContent.value = '';
    creating.value = false;
  } finally {
    saving.value = false;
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
        class="w-full max-w-xl max-h-[82vh] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl flex flex-col overflow-hidden"
      >
        <div
          class="px-5 h-12 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3"
        >
          <div class="flex items-center gap-2">
            <Sparkles class="w-3.5 h-3.5 text-emerald-600" />
            <span class="text-[13px] font-medium text-[var(--text-primary)]">
              {{ t('skill.title', { count: activeSkills.length }) }}
            </span>
          </div>
          <div class="flex items-center gap-1">
            <button
              type="button"
              class="h-7 px-2 rounded-md border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[11px] text-[var(--text-primary)] flex items-center gap-1"
              @click="creating = !creating"
            >
              <Plus class="w-3 h-3" />
              <span>{{ creating ? t('canvas.cancel') : t('skill.new') }}</span>
            </button>
            <button
              type="button"
              :disabled="isRefreshingSkills"
              class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              title="刷新本机 SKILL.md 目录"
              @click="refreshSkills"
            >
              <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin': isRefreshingSkills }" />
            </button>
            <button
              type="button"
              class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              @click="emit('close')"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
        </div>

        <!-- Inline Custom Skill Creator -->
        <div
          v-if="creating"
          class="px-5 py-3.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] space-y-2.5"
        >
          <div class="grid grid-cols-2 gap-2">
            <input
              v-model="newName"
              type="text"
              :placeholder="t('skill.namePlaceholder')"
              class="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
            />
            <input
              v-model="newDesc"
              type="text"
              :placeholder="t('skill.descPlaceholder')"
              class="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <textarea
            v-model="newContent"
            rows="4"
            :placeholder="t('skill.contentPlaceholder')"
            class="w-full p-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] resize-none focus:outline-none focus:border-[var(--border-strong)]"
          />
          <div class="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>{{ t('skill.saveHint') }}</span>
            <button
              type="button"
              :disabled="!newName.trim() || !newContent.trim() || saving"
              class="h-7 px-3 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] disabled:opacity-30 text-xs font-medium"
              @click="submitCustomSkill"
            >
              {{ saving ? t('skill.saving') : t('skill.saveEnable') }}
            </button>
          </div>
        </div>

        <div class="px-5 pt-3.5 pb-2">
          <div class="relative">
            <Search
              class="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2"
            />
            <input
              v-model="query"
              type="text"
              :placeholder="t('skill.search')"
              class="w-full h-8 pl-8 pr-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div class="flex-1 overflow-y-auto px-5 py-2 space-y-1.5">
          <button
            v-for="skill in filteredSkills"
            :key="skill.id"
            type="button"
            class="w-full text-left p-3 rounded-lg border transition-colors flex items-start gap-2.5"
            :class="
              isSkillActive(skill.id)
                ? 'border-[var(--text-primary)] bg-[var(--bg-canvas)]'
                : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-surface)]'
            "
            @click="toggleSkill(skill.id)"
          >
            <span
              class="mt-0.5 w-4 h-4 rounded shrink-0 border flex items-center justify-center"
              :class="
                isSkillActive(skill.id)
                  ? 'bg-[var(--text-primary)] border-[var(--text-primary)] text-[var(--bg-surface)]'
                  : 'border-[var(--border-strong)]'
              "
            >
              <Check v-if="isSkillActive(skill.id)" class="w-3 h-3 stroke-[2.5]" />
            </span>

            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="text-xs font-medium font-mono text-[var(--text-primary)]">
                  {{ skill.name }}
                </span>
                <span
                  class="text-[10px] px-1.5 py-0.2 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                >
                  {{ skill.source === 'builtin' ? t('skill.builtin') : t('skill.local') }}
                </span>
              </div>
              <p
                v-if="skill.description"
                class="mt-1 text-[11.5px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed"
              >
                {{ skill.description }}
              </p>
            </div>
          </button>
        </div>

        <div
          class="px-5 py-3 border-t border-[var(--border-hairline)] flex items-center justify-end"
        >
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
