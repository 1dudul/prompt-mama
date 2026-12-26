import type {
  ChatMessage,
  DecomposeLimits,
  FeatureNode,
  NodeRelation,
  PromptTemplateId,
  SkillDefinition,
  WorkspaceContext,
} from './types.js';
import { getPromptTemplate } from './templates.js';
import { formatActiveSkillsBlock } from './skills.js';

export function formatLimitsBlock(limits?: DecomposeLimits): string {
  if (!limits || !limits.enabled) return '';
  const rules: string[] = [];
  if (limits.maxTopModules && limits.maxTopModules > 0) {
    rules.push(`- 一级模块数量严格控制在 ${limits.maxTopModules} 个以内。`);
  }
  if (limits.maxChildrenPerNode && limits.maxChildrenPerNode > 0) {
    rules.push(`- 每个模块下的直接子节点数量严格控制在 ${limits.maxChildrenPerNode} 个以内。`);
  }
  if (limits.promptStyle === 'concise') {
    rules.push('- 单节点 prompt 尽量精炼紧凑（一两句话点透关键要求即可）。');
  } else if (limits.promptStyle === 'detailed') {
    rules.push('- 单节点 prompt 尽量详尽深入（涵盖具体行为、边界条件、异常兜底与验收标准）。');
  }
  if (limits.customRules.trim()) {
    rules.push(`- 用户自定义硬性限制：\n${limits.customRules.trim()}`);
  }
  if (rules.length === 0) return '';
  return `【用户主动设置的拆解限制（必须严格遵守）】\n${rules.join('\n')}`;
}
import {
  decisionConstraints,
  CHILDREN_JSON_DELIMITER,
  serializeRelationsToText,
  serializeTreeToOutline,
  THINKING_DELIMITER,
  TREE_JSON_DELIMITER,
} from './parser.js';

export function formatWorkspaceSummary(
  workspace: WorkspaceContext | null,
  maxChars = 12000
): string {
  if (!workspace) return '';

  const lines: string[] = [
    `项目名称: ${workspace.name}`,
    `项目路径: ${workspace.rootPath}`,
    workspace.detectedStack.length > 0
      ? `识别到的技术栈: ${workspace.detectedStack.join(', ')}`
      : '',
    '',
    '### 目录结构摘要',
    '```text',
    workspace.treeText.slice(0, 3500),
    '```',
  ].filter(Boolean);

  const includedFiles = workspace.files.filter((f) => f.included && f.content);
  if (includedFiles.length > 0) {
    lines.push('', '### 关键文件内容摘录');
    let budget = Math.max(2000, maxChars - lines.join('\n').length);
    for (const file of includedFiles) {
      if (budget <= 200) break;
      const snippet = (file.content ?? '').slice(0, Math.min(2400, budget - 120));
      const block = `\n#### ${file.path}\n\`\`\`\n${snippet}\n\`\`\``;
      lines.push(block);
      budget -= block.length;
    }
  }

  return lines.join('\n').slice(0, maxChars);
}

/**
 * 1. Panoramic AI Decomposition: turns a vague idea (e.g. "帮我做一个音乐播放器")
 * into visible design thinking + an interactive, multi-level Feature Tree Menu.
 */
export function buildDecomposeTreeMessages(params: {
  rawInput: string;
  templateId: PromptTemplateId;
  workspace: WorkspaceContext | null;
  includeWorkspace: boolean;
  activeSkills?: SkillDefinition[];
  limits?: DecomposeLimits;
}): ChatMessage[] {
  const template = getPromptTemplate(params.templateId);
  const wsSummary = params.includeWorkspace
    ? formatWorkspaceSummary(params.workspace, 8500)
    : '';
  const skillsBlock = formatActiveSkillsBlock(params.activeSkills ?? []);
  const limitsBlock = formatLimitsBlock(params.limits);

  const system = `你是 promptree 的「通用任务树状拆解引擎」。
用户的输入可能是任何类型的任务（软件开发、系统排障、界面设计、文档写作、活动策划、数据分析等）。

核心原则：
1. **绝对禁止套用固定分类模板，也不要自我设限！** 完全由你根据当前具体任务的本质与自然复杂度，自由决定最合适的一级维度数量、层级深度与每个维度下的子模块（可嵌套多层）。
2. **节点标题清晰直观，且每个一级模块与子节点都自带扎实、具体、可直接执行的 \`prompt\`**：
   - 写清该模块要达成什么效果、核心要点与注意事项，让用户既可以单独复制某一个节点的提示词，也可以勾选组合后合成总提示词。
3. **默认勾选策略**：核心必选项设 \`"checked": true\`，按需选用的备选或进阶项设 \`"checked": false\`。
4. **识别跨模块复杂关系（relations）**：真实任务往往不是孤立的树，而是有跨分支联系的关系网！如果不同分支的模块之间存在真实关系，请在 \`relations\` 中标出（\`from\` / \`to\` 填对应节点的 \`label\`）：
   - \`"depends"\`（依赖）：A 依赖 B 的前置能力或产出
   - \`"dataflow"\`（数据流）：A 向 B 输出数据/状态/事件
   - \`"conflict"\`（互斥）：A 与 B 属于路线二选一或互斥方案
   - \`"sync"\`（联动）：A 与 B 双向协同交互

请给每个节点提供 criteria 字符串数组，列出 1–3 条可测试的验收标准。保留已有节点 ID 和用户决策，禁止改写锁定节点，禁止重新加入明确排除项。
严格按以下两段分隔符输出：

${THINKING_DELIMITER}
（简短说明你针对这个具体任务的拆解思路与关键模块关联）
${TREE_JSON_DELIMITER}
{
  "nodes": [
    {
      "label": "一级模块名",
      "prompt": "该模块的总体目标与具体要求",
      "checked": true,
      "children": [
        {
          "label": "具体子项名",
          "prompt": "该子项可直接发给 AI 执行的具体提示词",
          "checked": true
        }
      ]
    }
  ],
  "relations": [
    { "from": "节点A名称", "to": "节点B名称", "type": "dataflow", "label": "简短说明关系" }
  ]
}`;

  const userParts: string[] = [
    `【任务类型】${template.name}`,
    `【用户原始想法】\n${params.rawInput.trim()}`,
  ];

  if (wsSummary) {
    userParts.push(`【已挂载的本地项目上下文（请结合真实技术栈和结构拆解）】\n${wsSummary}`);
  }

  const systemParts = [
    system,
    skillsBlock ? `【已启用的领域 Skill 指令】\n${skillsBlock}` : '',
    limitsBlock,
  ].filter(Boolean);

  return [
    {
      role: 'system',
      content: systemParts.join('\n\n---\n'),
    },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}

/**
 * 2. Deep-Dive Node Expansion: user clicks "AI 深入拆解" on ANY node in the tree
 * (e.g. "LRC 同步滚动歌词" or "音频均衡器"), and AI breaks that single node down
 * into 3-5 concrete, selectable child specs!
 */
export function buildExpandNodeMessages(params: {
  rawInput: string;
  fullTree: FeatureNode[];
  targetPath: string[];
  existingChildren: FeatureNode[];
  userHint?: string;
  workspace: WorkspaceContext | null;
  includeWorkspace: boolean;
  activeSkills?: SkillDefinition[];
  limits?: DecomposeLimits;
}): ChatMessage[] {
  const wsSummary = params.includeWorkspace
    ? formatWorkspaceSummary(params.workspace, 5000)
    : '';
  const skillsBlock = formatActiveSkillsBlock(params.activeSkills ?? []);
  const limitsBlock = formatLimitsBlock(params.limits);

  const system = `你是 promptree 的「节点动态细分引擎」。
用户在任务树中选中了某一个具体节点，请你结合「总体任务 + 整棵树已有上下文 + 该节点位置」，**自由决定最适合这个节点的细分方向与子节点数量**，向右拆出更具体、互不重叠的下一级子模块。

要求：
1. 禁止套用万金油模板，必须完全贴合该节点的实际领域内容。
2. 每个子节点 \`label\` 清晰直观，且自带可直接落地的专属 \`prompt\`。
3. 已有子项不要重复；核心推荐项设 \`"checked": true\`，其余 \`"checked": false\`。

请给每个节点提供 criteria 字符串数组，列出 1–3 条可测试的验收标准。保留已有节点 ID 和用户决策，禁止改写锁定节点，禁止重新加入明确排除项。
严格按以下两段分隔符输出：

${THINKING_DELIMITER}
（一句话说明针对这个节点的细分思路）
${CHILDREN_JSON_DELIMITER}
{
  "children": [
    {
      "label": "具体细分项",
      "prompt": "该细分项的具体执行提示词",
      "checked": true
    }
  ]
}`;

  const userParts: string[] = [
    `【总体需求】${params.rawInput.trim()}`,
    `【当前整棵需求树】\n${serializeTreeToOutline(params.fullTree)}`,
    `【本次要深入拆解的目标节点】${params.targetPath.join(' > ')}`,
  ];

  if (params.existingChildren.length > 0) {
    userParts.push(
      `【该节点已有子项（请勿重复，补充新维度或更细项）】\n${params.existingChildren
        .map((c) => `- ${c.label}`)
        .join('\n')}`
    );
  }

  if (params.userHint?.trim()) {
    userParts.push(`【用户特别说明】${params.userHint.trim()}`);
  }

  if (wsSummary) {
    userParts.push(`【本地项目摘要】\n${wsSummary}`);
  }

  const systemParts = [
    system,
    skillsBlock ? `【已启用的领域 Skill 指令】\n${skillsBlock}` : '',
    limitsBlock,
  ].filter(Boolean);

  return [
    {
      role: 'system',
      content: systemParts.join('\n\n---\n'),
    },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}

/**
 * 3. Conversational Tree Refinement: user types a natural instruction in the bottom bar
 * (e.g. "改成复古黑胶风格，并加一个播客定时关闭模块") to reshape/extend the tree.
 */
export function buildRefineTreeMessages(params: {
  rawInput: string;
  fullTree: FeatureNode[];
  instruction: string;
  workspace: WorkspaceContext | null;
  includeWorkspace: boolean;
  activeSkills?: SkillDefinition[];
  limits?: DecomposeLimits;
}): ChatMessage[] {
  const wsSummary = params.includeWorkspace
    ? formatWorkspaceSummary(params.workspace, 5000)
    : '';
  const skillsBlock = formatActiveSkillsBlock(params.activeSkills ?? []);
  const limitsBlock = formatLimitsBlock(params.limits);

  const system = `你是 promptree 的「需求树动态调整专家」。
用户对当前已拆解的需求树提出了一条新的修改或补充想法。请你思考它对整体设计的影响，**保留用户已勾选的核心结构与每个节点的专属 prompt**，同时按用户最新要求修改、替换或新增对应模块、子节点与跨模块关系（relations），输出更新后的完整需求树。

请给每个节点提供 criteria 字符串数组，列出 1–3 条可测试的验收标准。保留已有节点 ID 和用户决策，禁止改写锁定节点，禁止重新加入明确排除项。
严格按以下两段分隔符输出：

${THINKING_DELIMITER}
（2~3 行说明你如何吸收用户的新想法并调整了哪些分支或关系）
${TREE_JSON_DELIMITER}
{
  "nodes": [
    {
      "label": "一级模块名",
      "prompt": "该模块的总体目标与具体执行提示词",
      "checked": true,
      "children": [
        {
          "label": "子模块名",
          "prompt": "该子模块可直接执行的提示词",
          "checked": true
        }
      ]
    }
  ],
  "relations": [
    { "from": "节点A名称", "to": "节点B名称", "type": "dataflow", "label": "简短说明关系" }
  ]
}`;

  const userParts: string[] = [
    `【原始需求】${params.rawInput.trim()}`,
    `【当前需求树（[x] 为用户已选，[ ] 为未选）】\n${serializeTreeToOutline(params.fullTree)}`,
    `【用户最新调整指令】\n${params.instruction.trim()}`,
  ];

  if (wsSummary) {
    userParts.push(`【本地项目摘要】\n${wsSummary}`);
  }

  const systemParts = [
    system,
    skillsBlock ? `【已启用的领域 Skill 指令】\n${skillsBlock}` : '',
    limitsBlock,
  ].filter(Boolean);

  return [
    {
      role: 'system',
      content: systemParts.join('\n\n---\n'),
    },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}

/**
 * 4. Prompt Composer: compiles the user's curated, checked feature tree into a
 * razor-sharp, battle-ready engineering Prompt/Spec for expensive frontier models.
 */
export function buildComposePromptMessages(params: {
  rawInput: string;
  templateId: PromptTemplateId;
  tree: FeatureNode[];
  relations?: NodeRelation[];
  workspace: WorkspaceContext | null;
  includeWorkspace: boolean;
  extraInstruction?: string;
  activeSkills?: SkillDefinition[];
  limits?: DecomposeLimits;
}): ChatMessage[] {
  const template = getPromptTemplate(params.templateId);
  const selectedOutline = serializeTreeToOutline(params.tree, { onlyChecked: true });
  const selectedRelations = serializeRelationsToText(
    params.relations ?? [],
    params.tree,
    { onlyChecked: true }
  );
  const wsSummary = params.includeWorkspace
    ? formatWorkspaceSummary(params.workspace, 9500)
    : '';
  const skillsBlock = formatActiveSkillsBlock(params.activeSkills ?? []);
  const limitsBlock = formatLimitsBlock(params.limits);

  const system = `你是 promptree 的「高精度工程提示词合成器」。
用户已经通过树状拆解与自由点菜组合，精确敲定了自己要的功能模块、交互细节与边界。
请把这份已确认的需求树，编织成一份**结构严密、消除模块冲突、可直接粘贴给顶级昂贵编码模型（Claude Opus / Sonnet / Codex / Cursor）一次性落地执行**的高质量 Prompt / Spec。

写作准则：
1. 严格忠实于用户勾选的所有条目，不遗漏也不私自塞入用户明确取消的臃肿功能。
2. 补齐跨模块衔接契约（状态流转、数据结构、关键交互状态：空态/加载/报错）。
3. 明确列出「不要做什么（Negative Constraints）」和「逐项验收清单」，让顶级模型一把梭做完自检。
4. 目标输出模板：「${template.name}」——${template.targetOutputGuide}
5. 直接输出最终 Markdown Prompt 正文，不要在开头或结尾加任何解释性废话。`;

  const userParts: string[] = [
    `【原始目标】\n${params.rawInput.trim()}`,
    `【用户已勾选组合的完整需求树】\n${selectedOutline || '（暂未勾选，请按原始目标生成精炼规格）'}`,
  ];

  userParts.push(decisionConstraints(params.tree, params.relations ?? []));
  if (selectedRelations) {
    userParts.push(`【模块间已确认的依赖 / 数据流 / 互斥 / 联动关系】\n${selectedRelations}`);
  }

  if (params.extraInstruction?.trim()) {
    userParts.push(`【额外约束/风格要求】\n${params.extraInstruction.trim()}`);
  }

  if (wsSummary) {
    userParts.push(`【已挂载的本地项目上下文】\n${wsSummary}`);
  }

  const systemParts = [
    system,
    skillsBlock ? `【已启用的领域 Skill 指令】\n${skillsBlock}` : '',
    limitsBlock,
  ].filter(Boolean);

  return [
    {
      role: 'system',
      content: systemParts.join('\n\n---\n'),
    },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}

export function buildEnrichNodePromptMessages(params: {
  rawInput: string;
  targetPath: string[];
  currentPrompt: string;
  childrenSummary?: string;
  userInstruction?: string;
  workspace: WorkspaceContext | null;
  includeWorkspace: boolean;
  activeSkills?: SkillDefinition[];
  limits?: DecomposeLimits;
}): ChatMessage[] {
  const wsSummary = params.includeWorkspace
    ? formatWorkspaceSummary(params.workspace, 4500)
    : '';
  const skillsBlock = formatActiveSkillsBlock(params.activeSkills ?? []);
  const limitsBlock = formatLimitsBlock(params.limits);

  const system = `你是 promptree 的「单模块提示词精修专家」。
用户选中了产品需求树中的某一个具体模块，请你把它的专属提示词写得更细、更扎实、更可直接交付给顶级编码模型（Claude / Codex / Cursor）单独开发。

要求：
1. 直接输出精修后的模块提示词正文（使用简洁要点或紧凑段落），不要加任何开场白或结束客套话。
2. 明确包含：交互行为细节、关键状态（空态/加载/报错）、边界处理与验收标准。`;

  const userParts: string[] = [
    `【所属产品】${params.rawInput.trim()}`,
    `【目标模块路径】${params.targetPath.join(' > ')}`,
    `【当前模块提示词】\n${params.currentPrompt.trim() || '（暂无）'}`,
  ];

  if (params.userInstruction?.trim()) {
    userParts.push(`【用户针对本模块的具体修改要求（最高优先级）】\n${params.userInstruction.trim()}`);
  }
  if (params.childrenSummary) {
    userParts.push(`【其下已勾选子模块】\n${params.childrenSummary}`);
  }
  if (wsSummary) {
    userParts.push(`【本地项目摘要】\n${wsSummary}`);
  }

  const systemParts = [
    system,
    skillsBlock ? `【已启用的领域 Skill 指令】\n${skillsBlock}` : '',
    limitsBlock,
  ].filter(Boolean);

  return [
    {
      role: 'system',
      content: systemParts.join('\n\n---\n'),
    },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}

export function buildExecuteMessages(params: {
  finalPrompt: string;
  workspace: WorkspaceContext | null;
  includeWorkspace: boolean;
}): ChatMessage[] {
  const wsSummary = params.includeWorkspace
    ? formatWorkspaceSummary(params.workspace, 12000)
    : '';

  const userContent = wsSummary
    ? `${params.finalPrompt.trim()}\n\n---\n### 附：本地项目上下文\n${wsSummary}`
    : params.finalPrompt.trim();

  return [
    {
      role: 'system',
      content:
        '你是一位资深软件架构师与全栈工程师。请严格遵循用户提供的规格说明、边界约束与验收标准，给出精准、可直接落地的完整方案或代码实现。',
    },
    { role: 'user', content: userContent },
  ];
}
