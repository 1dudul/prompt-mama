import type { PromptTemplate, PromptTemplateId } from './types.js';

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: 'feature',
    name: '新功能 Spec',
    shortDesc: '把模糊想法落成可直接开工的功能规格书与边界约束',
    targetOutputGuide:
      '包含：目标与背景、涉及文件/模块、功能需求与交互流程、数据契约/接口定义、明确的非目标（不要改什么）、以及可验证的验收清单。',
    exampleInput: '帮我做一个音乐播放器',
  },
  {
    id: 'bugfix',
    name: 'Bug 定位修复',
    shortDesc: '补齐复现路径、预期/实际表现与防回归约束',
    targetOutputGuide:
      '包含：现象与复现步骤、预期行为 vs 实际行为、相关文件/日志线索、排查方向要求（先给根因再改代码）、禁止事项（避免顺手破坏无关逻辑）、回归验证命令。',
    exampleInput:
      '登录之后刷新页面状态就丢了，有时候还会跳回登录页，你帮我看看怎么修。',
  },
  {
    id: 'refactor',
    name: '代码重构',
    shortDesc: '锁死重构范围、兼容性红线与分步提交策略',
    targetOutputGuide:
      '包含：重构目标与当前痛点、目标架构/拆分方案、严格禁止破坏的外部行为/API 契约、分步实施顺序、每步的回归验证方法。',
    exampleInput:
      '这个主文件现在快 2000 行了太乱了，帮我拆干净一点，后面好维护。',
  },
  {
    id: 'ui',
    name: 'UI / 交互打磨',
    shortDesc: '将“看着不够高级”翻译成具体视觉层级、状态与动效指令',
    targetOutputGuide:
      '包含：视觉方向与参考气质、布局与信息层级调整、各交互状态（hover/focus/loading/empty/error）、响应式断点、禁止使用的廉价视觉套路、以及视觉验收标准。',
    exampleInput:
      '这个设置页现在看着太像 AI 生成的模板了，帮我调得克制专业一点，好用一点。',
  },
  {
    id: 'review',
    name: '深度 Review',
    shortDesc: '明确审查维度、风险优先级与输出格式',
    targetOutputGuide:
      '包含：审查范围、重点关注的风险维度（并发/安全/性能/边界条件/可维护性）、分级输出格式（Blocker / Warning / Nit）、以及是否允许直接附带修复 Patch。',
    exampleInput:
      '帮我仔细看下最近写的后端接口，有没有什么隐蔽的坑或者安全漏洞。',
  },
  {
    id: 'general',
    name: '通用精准 Prompt',
    shortDesc: '适用于任意非代码或跨领域任务的高密度指令',
    targetOutputGuide:
      '包含：角色与上下文、明确任务目标、输入素材说明、输出结构与语气约束、硬性边界（不可做什么）、以及高质量评判标准。',
    exampleInput:
      '帮我把这周做完的几个优化整理成一份发给老板看的周报，显得专业一点但别太假。',
  },
];

export function getPromptTemplate(id: PromptTemplateId): PromptTemplate {
  return PROMPT_TEMPLATES.find((t) => t.id === id) ?? PROMPT_TEMPLATES[0];
}
