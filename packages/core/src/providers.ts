import type { ModelConfig, ProviderId, ProviderPreset } from './types.js';

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    recommendedTier: 'cheap',
    requiresApiKey: true,
    note: '极低成本、中文理解优秀，非常适合作为多轮澄清交互层。',
    defaultModels: [
      {
        id: 'deepseek-chat',
        label: 'DeepSeek V3 (deepseek-chat)',
        tier: 'cheap',
        inputPricePer1M: 0.27,
        outputPricePer1M: 1.1,
      },
      {
        id: 'deepseek-reasoner',
        label: 'DeepSeek R1 (deepseek-reasoner)',
        tier: 'cheap',
        inputPricePer1M: 0.55,
        outputPricePer1M: 2.19,
      },
    ],
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    recommendedTier: 'cheap',
    requiresApiKey: true,
    note: '国内直连、聚合 Qwen / DeepSeek 等高性价比开源模型。',
    defaultModels: [
      {
        id: 'Qwen/Qwen2.5-72B-Instruct',
        label: 'Qwen2.5-72B-Instruct',
        tier: 'cheap',
        inputPricePer1M: 0.35,
        outputPricePer1M: 0.35,
      },
      {
        id: 'deepseek-ai/DeepSeek-V3',
        label: 'DeepSeek-V3 (SiliconFlow)',
        tier: 'cheap',
        inputPricePer1M: 0.28,
        outputPricePer1M: 1.1,
      },
    ],
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    protocol: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    recommendedTier: 'both',
    requiresApiKey: true,
    note: 'Flash 极快极省适合交互，Pro 适合长上下文高质量执行。',
    defaultModels: [
      {
        id: 'gemini-2.5-flash',
        label: 'Gemini 2.5 Flash',
        tier: 'cheap',
        inputPricePer1M: 0.15,
        outputPricePer1M: 0.6,
      },
      {
        id: 'gemini-2.5-pro',
        label: 'Gemini 2.5 Pro',
        tier: 'expensive',
        inputPricePer1M: 1.25,
        outputPricePer1M: 10.0,
      },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    recommendedTier: 'both',
    requiresApiKey: true,
    note: '一个 Key 自由切换廉价模型与顶级旗舰模型。',
    defaultModels: [
      {
        id: 'google/gemini-2.5-flash',
        label: 'Gemini 2.5 Flash (OR)',
        tier: 'cheap',
        inputPricePer1M: 0.15,
        outputPricePer1M: 0.6,
      },
      {
        id: 'anthropic/claude-haiku-4.5',
        label: 'Claude Haiku 4.5 (OR)',
        tier: 'cheap',
        inputPricePer1M: 0.8,
        outputPricePer1M: 4.0,
      },
      {
        id: 'anthropic/claude-sonnet-4.5',
        label: 'Claude Sonnet 4.5 (OR)',
        tier: 'expensive',
        inputPricePer1M: 3.0,
        outputPricePer1M: 15.0,
      },
      {
        id: 'anthropic/claude-opus-4.5',
        label: 'Claude Opus 4.5 (OR)',
        tier: 'expensive',
        inputPricePer1M: 15.0,
        outputPricePer1M: 75.0,
      },
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    recommendedTier: 'cheap',
    requiresApiKey: false,
    note: '纯本地模型零 Token 费用，隐私完全不出本机。',
    defaultModels: [
      {
        id: 'qwen2.5:14b',
        label: 'Qwen 2.5 14B (本地)',
        tier: 'cheap',
        inputPricePer1M: 0,
        outputPricePer1M: 0,
      },
      {
        id: 'qwen2.5-coder:7b',
        label: 'Qwen 2.5 Coder 7B (本地)',
        tier: 'cheap',
        inputPricePer1M: 0,
        outputPricePer1M: 0,
      },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    recommendedTier: 'expensive',
    requiresApiKey: true,
    note: '顶级编码执行层（Haiku 也可作快速澄清层）。',
    defaultModels: [
      {
        id: 'claude-haiku-4-5-20251001',
        label: 'Claude Haiku 4.5',
        tier: 'cheap',
        inputPricePer1M: 0.8,
        outputPricePer1M: 4.0,
      },
      {
        id: 'claude-sonnet-4-5-20250929',
        label: 'Claude Sonnet 4.5',
        tier: 'expensive',
        inputPricePer1M: 3.0,
        outputPricePer1M: 15.0,
      },
      {
        id: 'claude-opus-4-1-20250805',
        label: 'Claude Opus',
        tier: 'expensive',
        inputPricePer1M: 15.0,
        outputPricePer1M: 75.0,
      },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    recommendedTier: 'both',
    requiresApiKey: true,
    note: 'mini 系列作澄清层，旗舰系列作执行层。',
    defaultModels: [
      {
        id: 'gpt-4.1-mini',
        label: 'GPT-4.1 mini',
        tier: 'cheap',
        inputPricePer1M: 0.4,
        outputPricePer1M: 1.6,
      },
      {
        id: 'gpt-5',
        label: 'GPT-5',
        tier: 'expensive',
        inputPricePer1M: 5.0,
        outputPricePer1M: 20.0,
      },
    ],
  },
  {
    id: 'custom',
    name: 'Custom (OpenAI Compatible)',
    protocol: 'openai',
    baseUrl: 'https://your-relay.example.com/v1',
    recommendedTier: 'both',
    requiresApiKey: true,
    note: '支持任意 OneAPI / NewAPI / LiteLLM / 私有中转端点。',
    defaultModels: [
      {
        id: 'gpt-4o-mini',
        label: '自定义模型',
        tier: 'cheap',
        inputPricePer1M: 0.2,
        outputPricePer1M: 0.8,
      },
    ],
  },
];

export function getProviderPreset(id: ProviderId): ProviderPreset {
  return PROVIDER_PRESETS.find((p) => p.id === id) ?? PROVIDER_PRESETS[0];
}

export function createDefaultCheapModel(): ModelConfig {
  return {
    providerId: 'deepseek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    temperature: 0.3,
    maxTokens: 16384,
    inputPricePer1M: 0.27,
    outputPricePer1M: 1.1,
  };
}

export function createDefaultExpensiveModel(): ModelConfig {
  return {
    providerId: 'anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiKey: '',
    model: 'claude-sonnet-4-5-20250929',
    temperature: 0.2,
    maxTokens: 4096,
    inputPricePer1M: 3.0,
    outputPricePer1M: 15.0,
  };
}
