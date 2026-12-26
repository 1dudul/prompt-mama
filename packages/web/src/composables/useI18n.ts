import { computed } from 'vue';
import { useSettings, type AppLocale } from './useSettings';

const DICT = {
  zh: {
    // TopBar
    'topbar.history': '历史记录',
    'topbar.collapseHistory': '收起历史',
    'topbar.workspace': '项目目录',
    'topbar.workspaceTitle': '挂载本地项目目录',

    'topbar.limits': '限制',
    'topbar.limitsTitle': '设置 AI 拆解限制（默认无限制）',

    'topbar.activeModel': '当前 API 模型（点击配置）',
    'topbar.setupApi': '配置 API',
    'topbar.lightMode': '浅色',
    'topbar.darkMode': '深色',
    'topbar.settings': 'API 设置',
    'topbar.switchLang': 'Switch to English',

    // TreeCanvas
    'canvas.heroTitle': '你想做什么？',
    'canvas.heroPlaceholder': '例如：做一个音乐播放器…',
    'canvas.voice': '语音输入',
    'canvas.generateTree': '生成树状图',
    'canvas.missingApiBanner': '尚未配置模型 API（DeepSeek / OpenAI / Gemini / Ollama 等）· 点击配置并测试连通',
    'canvas.decomposing': '正在拆解成树状图…',
    'canvas.cancel': '取消',
    'canvas.stop': '停止',
    'canvas.redecompose': '重新拆解',
    'canvas.searchPlaceholder': '搜索节点或提示词…',
    'canvas.linkingPrefix': '从「{name}」连线 → 点目标节点',
    'canvas.linkingLabelPlaceholder': '关系说明（可选）',
    'canvas.addRootChild': '新增一级模块',
    'canvas.addModulePlaceholder': '输入新模块名称…',
    'canvas.addChildPlaceholder': '输入子功能名称…',
    'canvas.add': '添加',
    'canvas.emptyPromptHint': '点击查看/编写该模块提示词',
    'canvas.expandBtn': '细分',
    'canvas.expandTitle': 'AI 继续向右细分出子功能',
    'canvas.linkBtn': '连线',
    'canvas.linkTitle': '连接到其他节点（依赖 / 数据流 / 联动 / 互斥）',
    'canvas.addChildTitle': '手动添加子项 (Tab)',
    'canvas.deleteTitle': '删除节点 (Delete)',
    'canvas.zoomOut': '缩小',
    'canvas.zoomIn': '放大',
    'canvas.fitView': '居中适应屏幕',
    'canvas.undo': '撤销 (Ctrl+Z)',
    'canvas.redo': '重做 (Ctrl+Y)',
    'canvas.searchNodes': '搜索节点 (Ctrl+F)',
    'canvas.expandAll': '全部展开',
    'canvas.collapseAll': '收起子级',
    'canvas.relationsAll': '关系 {count}',
    'canvas.relationsSelected': '仅选中关系',
    'canvas.relationsHidden': '关系已隐',
    'canvas.relationsToggleTitle': '切换跨模块关系线显示（全部 / 仅选中 / 隐藏）',
    'canvas.refinePlaceholder': '让 AI 加模块或改方向，如：加个黑胶风格…',
    'canvas.generatePrompt': '生成提示词',
    'canvas.generatingPrompt': '生成中…',
    'canvas.checkedCount': '已选 {count}',
    'canvas.templatePrefix': '模板 · {name}',
    'canvas.idea1Label': '做一个音乐播放器',
    'canvas.idea1Text': '做一个音乐播放器',
    'canvas.idea2Label': '重构登录鉴权模块',
    'canvas.idea2Text': '重构现有项目的登录鉴权与权限控制模块',
    'canvas.idea3Label': '写一份产品季度复盘',
    'canvas.idea3Text': '帮我写一份给管理层看的 Q4 产品季度复盘报告',

    // HistoryDrawer
    'history.new': '新建需求',
    'history.tabHistory': '历史 ({count})',
    'history.tabTemplates': '模板 ({count})',
    'history.searchHistory': '搜索历史…',
    'history.searchTemplates': '搜索模板…',
    'history.templateMeta': '{count} 模块 · 点击新建复用',
    'history.emptyTemplates': '在右侧「总提示词」点击「存为模板」，即可把好用的需求树沉淀复用',

    // SettingsModal
    'settings.tabApi': 'API 配置',
    'settings.tabLimits': '输出限制',
    'settings.tabGeneral': '通用与数据',
    'settings.maxTokensDesc': '默认 16384，确保复杂需求树完整输出不被截断',
    'settings.provider': '服务商',
    'settings.protocol': '协议',
    'settings.protocolOpenai': 'OpenAI 兼容',
    'settings.protocolAnthropic': 'Anthropic',
    'settings.baseUrl': 'Base URL',
    'settings.apiKey': 'API Key',
    'settings.apiKeyOptional': '（可选）',
    'settings.model': '模型',
    'settings.temperature': '温度 (Temperature)',
    'settings.maxTokens': '最大输出 Tokens',
    'settings.testConn': '测试连接',
    'settings.testing': '测试中…',
    'settings.autoAssemble': '拆解完成后自动拼装总提示词',
    'settings.autoAssembleDesc': 'AI 生成树状图后立即自动合成一份初始总提示词',
    'settings.dataBackup': '本地数据备份与迁移',
    'settings.dataCounts': '{sessions} 条会话 · {templates} 个模板',
    'settings.exportBackup': '导出备份 JSON',
    'settings.importBackup': '导入备份',
    'settings.clearSessions': '清空会话',
    'settings.done': '完成',

    // ConstraintsModal
    'limits.title': '拆解限制设置',
    'limits.enable': '启用拆解限制',
    'limits.enableDesc': '默认关闭，由 AI 按任务自由拆解不受约束',
    'limits.maxTop': '一级模块数量上限',
    'limits.maxChild': '每节点子项数量上限',
    'limits.style': '模块提示词详略',
    'limits.unlimited': '不限',
    'limits.concise': '精炼短句',
    'limits.detailed': '详尽规格',
    'limits.custom': '自定义限制 / 禁止项',
    'limits.customPlaceholder': '例如：必须纯前端零后端、不引入第三方重型库、只保留 MVP 必做项…',
    'limits.reset': '恢复无限制',

    // WorkspaceModal
    'ws.title': '项目上下文',
    'ws.pick': '选择目录',
    'ws.switch': '切换目录',
    'ws.filter': '过滤文件…',
    'ws.empty': '选择项目文件夹，自动提取目录结构供 AI 拆解参考',
  },
  en: {
    // TopBar
    'topbar.history': 'History',
    'topbar.collapseHistory': 'Hide History',
    'topbar.workspace': 'Project',
    'topbar.workspaceTitle': 'Attach local project folder',

    'topbar.limits': 'Limits',
    'topbar.limitsTitle': 'Optional AI decomposition limits (unrestricted by default)',

    'topbar.activeModel': 'Active API Model (click to configure)',
    'topbar.setupApi': 'Setup API',
    'topbar.lightMode': 'Light Mode',
    'topbar.darkMode': 'Dark Mode',
    'topbar.settings': 'API Settings',
    'topbar.switchLang': '切换到中文',

    // TreeCanvas
    'canvas.heroTitle': 'What do you want to build?',
    'canvas.heroPlaceholder': 'e.g. Build a minimalist local music player…',
    'canvas.voice': 'Voice input',
    'canvas.generateTree': 'Decompose',
    'canvas.missingApiBanner': 'Configure your Model API (DeepSeek / OpenAI / Gemini / Ollama) & test connection',
    'canvas.decomposing': 'Decomposing into visual tree…',
    'canvas.cancel': 'Cancel',
    'canvas.stop': 'Stop',
    'canvas.redecompose': 'Re-decompose',
    'canvas.searchPlaceholder': 'Search nodes or prompts…',
    'canvas.linkingPrefix': 'Link from "{name}" → click target node',
    'canvas.linkingLabelPlaceholder': 'Relation note (optional)',
    'canvas.addRootChild': 'Add top-level module',
    'canvas.addModulePlaceholder': 'New module name…',
    'canvas.addChildPlaceholder': 'New child feature…',
    'canvas.add': 'Add',
    'canvas.emptyPromptHint': 'Click to inspect or edit module prompt',
    'canvas.expandBtn': 'Expand',
    'canvas.expandTitle': 'AI expand sub-modules',
    'canvas.linkBtn': 'Link',
    'canvas.linkTitle': 'Link cross-module relation (depends / dataflow / sync / conflict)',
    'canvas.addChildTitle': 'Add child manually (Tab)',
    'canvas.deleteTitle': 'Delete node (Delete)',
    'canvas.zoomOut': 'Zoom out',
    'canvas.zoomIn': 'Zoom in',
    'canvas.fitView': 'Fit to screen',
    'canvas.undo': 'Undo (Ctrl+Z)',
    'canvas.redo': 'Redo (Ctrl+Y)',
    'canvas.searchNodes': 'Search nodes (Ctrl+F)',
    'canvas.expandAll': 'Expand all',
    'canvas.collapseAll': 'Collapse children',
    'canvas.relationsAll': 'Links {count}',
    'canvas.relationsSelected': 'Selected Links',
    'canvas.relationsHidden': 'Links Off',
    'canvas.relationsToggleTitle': 'Cycle cross-module relation lines (All / Selected / Hidden)',
    'canvas.refinePlaceholder': 'Ask AI to add modules or pivot direction…',
    'canvas.generatePrompt': 'Build Prompt',
    'canvas.generatingPrompt': 'Building…',
    'canvas.checkedCount': '{count} on',
    'canvas.templatePrefix': 'Template · {name}',
    'canvas.idea1Label': 'Build a music player',
    'canvas.idea1Text': 'Build a minimalist local music player web app',
    'canvas.idea2Label': 'Refactor auth & RBAC',
    'canvas.idea2Text': 'Refactor login authentication and role-based access control',
    'canvas.idea3Label': 'Q4 product review doc',
    'canvas.idea3Text': 'Write a concise Q4 product review report for leadership',

    // HistoryDrawer
    'history.new': 'New Session',
    'history.tabHistory': 'History ({count})',
    'history.tabTemplates': 'Templates ({count})',
    'history.searchHistory': 'Search sessions…',
    'history.searchTemplates': 'Search templates…',
    'history.templateMeta': '{count} modules · click to start',
    'history.emptyTemplates': 'Save any prompt tree from "Full Prompt" to reuse it here',

    // SettingsModal
    'settings.tabApi': 'Model API',
    'settings.tabLimits': 'Output Limits',
    'settings.tabGeneral': 'General & Data',
    'settings.maxTokensDesc': 'Defaults to 16384 so complex trees never truncate mid-stream',
    'settings.provider': 'Provider',
    'settings.protocol': 'Protocol',
    'settings.protocolOpenai': 'OpenAI Compatible',
    'settings.protocolAnthropic': 'Anthropic',
    'settings.baseUrl': 'Base URL',
    'settings.apiKey': 'API Key',
    'settings.apiKeyOptional': ' (optional)',
    'settings.model': 'Model',
    'settings.temperature': 'Temperature',
    'settings.maxTokens': 'Max Output Tokens',
    'settings.testConn': 'Test Connection',
    'settings.testing': 'Testing…',
    'settings.autoAssemble': 'Auto-assemble prompt after decomposing',
    'settings.autoAssembleDesc': 'Immediately compile a full prompt once the AI finishes building the tree',
    'settings.dataBackup': 'Local Data Backup & Migration',
    'settings.dataCounts': '{sessions} sessions · {templates} templates',
    'settings.exportBackup': 'Export JSON',
    'settings.importBackup': 'Import JSON',
    'settings.clearSessions': 'Clear History',
    'settings.done': 'Done',

    // ConstraintsModal
    'limits.title': 'Decomposition Limits',
    'limits.enable': 'Enable Decomposition Limits',
    'limits.enableDesc': 'Off by default so AI decomposes freely by task complexity',
    'limits.maxTop': 'Max Top-Level Modules',
    'limits.maxChild': 'Max Children per Node',
    'limits.style': 'Module Prompt Verbosity',
    'limits.unlimited': 'Unlimited',
    'limits.concise': 'Concise',
    'limits.detailed': 'Detailed',
    'limits.custom': 'Custom Rules / Negative Constraints',
    'limits.customPlaceholder': 'e.g. Pure frontend only, no heavy third-party libs, MVP scope only…',
    'limits.reset': 'Reset to Unlimited',

    // WorkspaceModal
    'ws.title': 'Project Context',
    'ws.pick': 'Select Folder',
    'ws.switch': 'Switch Folder',
    'ws.filter': 'Filter files…',
    'ws.empty': 'Select a local project folder to extract its directory tree and key files',
  },
} as const;

export type I18nKey = keyof typeof DICT.zh;

export function useI18n() {
  const { settings, toggleLocale } = useSettings();

  const locale = computed<AppLocale>(() => settings.locale);

  function t(key: I18nKey, params?: Record<string, string | number>): string {
    const table = DICT[settings.locale] ?? DICT.zh;
    let text: string = table[key] ?? DICT.zh[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  }

  return {
    locale,
    toggleLocale,
    t,
  };
}
