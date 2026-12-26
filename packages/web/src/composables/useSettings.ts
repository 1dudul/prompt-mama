import { reactive, watch } from 'vue';
import {
  createDefaultCheapModel,
  getProviderPreset,
  type DecomposeLimits,
  type ModelConfig,
  type ProviderId,
  type ProjectAssistant,
} from '@promptree/core';

const STORAGE_KEY = 'promptree_settings_v7';

export type AppLocale = 'zh' | 'en';

export interface AppSettings {
  theme: 'dark' | 'light';
  locale: AppLocale;
  model: ModelConfig;
  projectAssistant: ProjectAssistant;
  modelRevision: string;
  decomposeLimits: DecomposeLimits;
  autoAssembleAfterDecompose: boolean;
}

function detectInitialLocale(): AppLocale {
  try {
    const lang = (navigator.language || '').toLowerCase();
    return lang.startsWith('zh') ? 'zh' : 'en';
  } catch {
    return 'zh';
  }
}

function createDefaultLimits(): DecomposeLimits {
  return {
    enabled: false,
    maxTopModules: null,
    maxChildrenPerNode: null,
    promptStyle: 'unlimited',
    customRules: '',
  };
}

function loadSettings(): AppSettings {
  const defaultModel = createDefaultCheapModel();
  defaultModel.maxTokens = 16384;

  const defaults: AppSettings = {
    theme: 'light',
    locale: detectInitialLocale(),
    model: defaultModel,
    projectAssistant: 'codex',
    modelRevision: 'initial',
    decomposeLimits: createDefaultLimits(),
    autoAssembleAfterDecompose: false,
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const mergedModel = { ...defaults.model, ...(parsed.model ?? {}) };
    if (!mergedModel.maxTokens || mergedModel.maxTokens <= 6144) {
      mergedModel.maxTokens = 16384;
    }
    return {
      ...defaults,
      ...parsed,
      locale: parsed.locale === 'en' || parsed.locale === 'zh' ? parsed.locale : defaults.locale,
      model: mergedModel,
      projectAssistant: parsed.projectAssistant === 'claude' || parsed.projectAssistant === 'model' ? parsed.projectAssistant : 'codex',
      decomposeLimits: {
        ...defaults.decomposeLimits,
        ...(parsed.decomposeLimits ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

const settings = reactive<AppSettings>(loadSettings());

// Sessions pin the destination, never the URL or key. A different endpoint needs explicit selection.
watch(() => [settings.model.protocol, settings.model.providerId, settings.model.baseUrl, settings.model.model], () => {
  settings.modelRevision = crypto.randomUUID?.() ?? String(Date.now());
}, {flush:'sync'});

function applyTheme(theme: 'dark' | 'light') {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

applyTheme(settings.theme);

watch(
  settings,
  (val) => {
    applyTheme(val.theme);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(val));
    } catch {
      // ignore quota errors
    }
  },
  { deep: true }
);

export function useSettings() {
  function toggleTheme() {
    settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  }

  function toggleLocale() {
    settings.locale = settings.locale === 'zh' ? 'en' : 'zh';
  }

  function applyProviderPreset(providerId: ProviderId) {
    const preset = getProviderPreset(providerId);
    settings.model.providerId = preset.id;
    settings.model.protocol = preset.protocol;
    settings.model.baseUrl = preset.baseUrl;

    const preferredModel = preset.defaultModels[0];
    if (preferredModel) {
      settings.model.model = preferredModel.id;
    }
  }

  function hasValidModelConfig(): boolean {
    const preset = getProviderPreset(settings.model.providerId);
    if (!settings.model.baseUrl.trim() || !settings.model.model.trim()) return false;
    return !preset.requiresApiKey || Boolean(settings.model.apiKey.trim());
  }

  return {
    settings,
    toggleTheme,
    toggleLocale,
    applyProviderPreset,
    hasValidModelConfig,
  };
}
