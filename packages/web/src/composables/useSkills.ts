import { computed, ref, watch } from 'vue';
import { BUILTIN_SKILLS, type SkillDefinition } from '@prompt-mama/core';

const STORAGE_KEY = 'prompt_mama_active_skills_v1';
const CUSTOM_SKILLS_KEY = 'prompt_mama_custom_skills_v1';

function loadActiveSkillIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return ['builtin:task-tree-decomposer'];
}

function loadBrowserCustomSkills(): SkillDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SKILLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SkillDefinition[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const availableSkills = ref<SkillDefinition[]>([
  ...loadBrowserCustomSkills(),
  ...BUILTIN_SKILLS,
]);
const activeSkillIds = ref<string[]>(loadActiveSkillIds());
const isRefreshingSkills = ref(false);
let skillsInitialized = false;

watch(
  activeSkillIds,
  (ids) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // ignore
    }
  },
  { deep: true }
);

async function refreshSkills(): Promise<number> {
  if (!window.promptMama?.loadLocalSkills) {
    return availableSkills.value.length;
  }
  isRefreshingSkills.value = true;
  try {
    const localList = await window.promptMama.loadLocalSkills();
    const byName = new Map<string, SkillDefinition>();
    for (const s of localList) byName.set(s.name, s);
    for (const b of BUILTIN_SKILLS) {
      if (!byName.has(b.name)) byName.set(b.name, b);
    }
    availableSkills.value = Array.from(byName.values());
    return availableSkills.value.length;
  } catch {
    return availableSkills.value.length;
  } finally {
    isRefreshingSkills.value = false;
  }
}

if (!skillsInitialized) {
  skillsInitialized = true;
  void refreshSkills();
}

export function useSkills() {
  const activeSkills = computed(() =>
    availableSkills.value.filter((s) => activeSkillIds.value.includes(s.id))
  );

  function toggleSkill(id: string) {
    const idx = activeSkillIds.value.indexOf(id);
    if (idx === -1) {
      activeSkillIds.value.push(id);
    } else {
      activeSkillIds.value.splice(idx, 1);
    }
  }

  function isSkillActive(id: string): boolean {
    return activeSkillIds.value.includes(id);
  }

  async function createCustomSkill(input: {
    name: string;
    description: string;
    content: string;
  }): Promise<SkillDefinition | null> {
    if (!input.name.trim() || !input.content.trim()) return null;

    if (window.promptMama?.saveCustomSkill) {
      const saved = await window.promptMama.saveCustomSkill(input);
      await refreshSkills();
      if (!activeSkillIds.value.includes(saved.id)) {
        activeSkillIds.value.push(saved.id);
      }
      return saved;
    }

    const cleanName = input.name.trim().toLowerCase().replace(/\s+/g, '-');
    const created: SkillDefinition = {
      id: `local:${cleanName}`,
      name: cleanName,
      description: input.description.trim(),
      content: input.content.trim(),
      source: 'local',
    };
    const existing = loadBrowserCustomSkills().filter((s) => s.id !== created.id);
    existing.unshift(created);
    try {
      localStorage.setItem(CUSTOM_SKILLS_KEY, JSON.stringify(existing));
    } catch {
      // ignore
    }
    availableSkills.value = [
      created,
      ...availableSkills.value.filter((s) => s.id !== created.id),
    ];
    if (!activeSkillIds.value.includes(created.id)) {
      activeSkillIds.value.push(created.id);
    }
    return created;
  }

  return {
    availableSkills,
    activeSkillIds,
    activeSkills,
    isRefreshingSkills,
    refreshSkills,
    createCustomSkill,
    toggleSkill,
    isSkillActive,
  };
}
