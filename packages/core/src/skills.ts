import type { SkillDefinition } from './types.js';

export const BUILTIN_SKILLS: SkillDefinition[] = [
  {
    id: 'builtin:task-tree-decomposer',
    name: 'task-tree-decomposer',
    description: '通用任务树状拆解专家：按任意任务从零做 MECE 正交拆解，拒绝套固定模板，每节点自带扎实提示词。',
    source: 'builtin',
    content: `## 通用任务树状拆解 Skill（MECE 动态拆解）
1. 彻底拒绝固定分类框框：每次面对新任务，先识别该任务的领域本质，按任务自然复杂度自由推导最正交、最不重不漏（MECE）的一级维度与子层级，不人为设限。
2. 节点标题清晰直白，且每个节点都自带扎实、具体、贴合本任务的专属 prompt，写清行为、规则、判断标准与避坑点，既可独立复制执行，也可组合进总提示词。
3. 必选项默认勾选（checked: true），风格分歧或进阶可选项设为未勾选（checked: false），让用户自由点选组合。
4. 节点细分紧扣上下文与真实领域细节，绝不套“基础版/进阶版/自定义版”这类空洞套话。`,
  },
  {
    id: 'builtin:vibe-coding-architect',
    name: 'vibe-coding-architect',
    description: 'Vibe Coding 工程规格专家：为软件开发类任务注入数据契约、状态边界、禁止事项与可验证自检清单。',
    source: 'builtin',
    content: `## Vibe Coding 工程规格 Skill
1. 每个模块提示词都应落地到可验证行为：写清输入/输出、空态/加载态/错误恢复，拒绝泛泛而谈。
2. 写清 Negative Constraints（禁止事项）：不改无关文件、不加臃肿依赖、不用假数据占位。
3. 若挂载了本地项目上下文，直接引用真实技术栈与目录约定。
4. 合成总提示词必须附带可执行验收清单，让顶级编码模型一次自检完交卷。`,
  },
  {
    id: 'builtin:ui-taste-craft',
    name: 'ui-taste-craft',
    description: '极简克制 UI 设计专家：避免 AI 模板感，强调信息层级、留白节奏、对比度与交互状态一致性。',
    source: 'builtin',
    content: `## 极简克制 UI 设计 Skill
1. 优先简洁中性色底面 + 1px 极细边框 + 单一主强调色；杜绝渐变文字、无意义霓虹发光、多层嵌套卡片与表情符号充当图标。
2. 交代完整交互状态（default / hover / active / disabled / loading / empty / error）。
3. 动效克制（150~240ms），服务于状态变化而非装饰。`,
  },
  {
    id: 'builtin:writing-strategy',
    name: 'writing-strategy',
    description: '结构化写作与方案策划专家：用于周报、季度复盘、PRD、研究简报或活动策划，强调结论先行与量化支撑。',
    source: 'builtin',
    content: `## 结构化写作与方案策划 Skill
1. 先拆清受众与目标：谁看这份文档、读完希望对方做出什么决定。
2. 金字塔结论先行：核心结论、量化数据/证据、风险对策、下一步行动拆成独立可勾选模块。
3. 去官话与假大空，强调具体事实与克制自然语气。`,
  },
];

export function formatActiveSkillsBlock(skills: SkillDefinition[]): string {
  if (!skills || skills.length === 0) return '';
  return skills
    .map((s) => `### Skill: ${s.name}\n${s.content.slice(0, 2600)}`)
    .join('\n\n');
}
