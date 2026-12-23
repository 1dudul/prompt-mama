# Prompt Mama

> **可视化需求树拆解 & 节点级提示词工坊 · 内置双向本地 MCP Server**  
> **Visual Prompt Tree Decomposer & Modular Prompt Studio · Built-in Bidirectional MCP Server**

[English Documentation](./README.en.md) · MIT License · Local-First · Built-in MCP Server

---

## 为什么做 Prompt Mama？

在 Vibe Coding（Cursor / Claude Code / Codex 等）中，最拖慢进度也最烧钱的往往不是模型不够强，而是**一开始的指令太模糊**——导致不断和昂贵的顶级模型来回拉扯“继续 / 按你说的来”，反复返工并消耗大量高价 Token。

**Prompt Mama** 把模糊想法变成精确提示词的过程拆成极简三步：

1. **AI 动态拆解为可视化树与关系图**：配置任意 OpenAI 兼容 / Anthropic / 本地 Ollama API（内置一键测试连通），输入一句大白话，结合本地项目目录与 Skill 扩展，实时流式拆出**水平树状图 + 跨模块关系图**（依赖 / 数据流 / 联动 / 互斥），默认无模板限制。
2. **像点菜一样组合 & 节点级提示词编辑**：
   - 每个模块节点自带**专属可编辑提示词**，可单独 AI 精修、继续向右细分或单独复制；
   - 支持勾选启用/排除、拖拽调整父子层级、`Ctrl+Z / Ctrl+Y` 撤销重做、`Ctrl+F` 画布搜索与跨模块避障连线；
   - 一键拼装或 AI 润色总提示词，支持**红绿行级 Diff 对比**与 `{{变量}}` 实时填充。
3. **直达你的 AI 编码工具（内置双向 MCP + 多格式导出）**：
   - 内置零依赖本地 **MCP Server（`@prompt-mama/mcp`）**，点顶栏 **`MCP`** 一键复制配置接入 Cursor / Claude Code / Codex，IDE 里的 Agent 可直接读取总提示词、单个节点提示词，甚至双向写回更新画布；
   - 支持一键导出为 `Markdown (.md)`、`Cursor Rules (.mdc)`、`CLAUDE.md`、`AGENTS.md (Codex)`、`结构化 JSON（含图谱）`，以及沉淀到可复用**模板库**。

---

## 核心特性一览

- **极简亮色/暗色双主题 + 一键中英文切换（`EN / 中`）**
- **可视化树状画布 + 复杂跨模块关系图**：避障路由弧线、关系标签自动错开、拖拽重排防成环、撤销/重做栈、`Ctrl+F` 定位搜索
- **节点级独立提示词**：每个模块既能单改单发，也能 0 秒即时拼装或交由 AI 润色合并
- **完整效果闭环**：总提示词红绿 Diff 对比 + 宽抽屉双栏并发 A/B 对比竞技场
- **强可扩展架构**：
  - **Skill 扩展库**：内置 4 个领域 Skill，自动扫描本机 `SKILL.md`，支持应用内直接「+ 新建 Skill」写入 `~/.prompt-mama/skills/`
  - **导出适配器注册表**：`registerExportAdapter()` 插件化扩展新 IDE / Agent 规则格式
  - **内置本地 MCP Server**：暴露 6 个工具 + 2 个资源 + 1 个斜杠指令，应用内一键自检握手
- **隐私与本地优先**：所有 API Key、会话记录与 `~/.prompt-mama/state.json` 全部仅存用户本机，零后端遥测；支持本地 JSON 全量备份与迁移

---

## 安装与启动

### 方式一：下载桌面端安装包（推荐）
前往 GitHub **Releases** 页面下载对应平台的安装包：
- **Windows**：`Prompt Mama Setup *.exe`（安装版）或 `Prompt-Mama-*-win-portable.exe`（免安装绿色版）
- **macOS**：`Prompt Mama-*.dmg`（支持 Apple Silicon & Intel）
- **Linux**：`Prompt Mama-*.AppImage`

### 方式二：从源码运行 / 打包

> 环境要求：Node.js `>= 20`、pnpm `>= 9`

```bash
# 1. 克隆并安装依赖
pnpm install

# 2. 全量构建并启动桌面端
pnpm start

# 或者启动热更新开发模式
pnpm dev:desktop

# 或者仅在浏览器运行 Web 版
pnpm dev:web
```

Windows 用户也可以直接双击仓库根目录的 `PromptMama.cmd` 启动桌面端。

#### 本地构建各平台安装包（electron-builder）

```bash
pnpm dist:win     # 打包 Windows NSIS 安装包 + 绿色便携版
pnpm dist:mac     # 打包 macOS .dmg + .zip
pnpm dist:linux   # 打包 Linux .AppImage
```

---

## MCP 接入指南（Cursor / Claude Code / Codex）

打开 Prompt Mama 桌面端，点击顶部栏 **`MCP`** 按钮，可一键自检握手并复制已填好本机绝对路径的配置：

- **Cursor / Windsurf / Antigravity**（`mcp.json`）：
  ```json
  {
    "mcpServers": {
      "prompt-mama": {
        "command": "node",
        "args": ["<path-to>/prompt-mama-mcp.mjs"]
      }
    }
  }
  ```
- **Claude Code**：
  ```bash
  claude mcp add prompt-mama -- node "<path-to>/prompt-mama-mcp.mjs"
  ```
- **Codex CLI**：
  ```bash
  codex mcp add prompt-mama -- node "<path-to>/prompt-mama-mcp.mjs"
  ```

接入后，直接在 IDE 中即可调用：`get_active_prompt`、`get_node_prompt`、`list_tree_modules`、`list_sessions`、`list_templates`、`update_module`。

---

## 仓库架构

```text
prompt_mama/
├── packages/
│   ├── core/      # @prompt-mama/core：双协议 LLM 客户端、动态拆解 Prompt、流式树解析、Diff 引擎、可扩展导出注册表
│   ├── mcp/       # @prompt-mama/mcp：零依赖本地 MCP stdio Server（支持打包为单文件 prompt-mama-mcp.mjs）
│   ├── web/       # @prompt-mama/web：Vue 3 + TypeScript + Tailwind 可视化画布、A/B 竞技场、中英 i18n
│   └── desktop/   # @prompt-mama/desktop：Electron 桌面壳、零跨域代理、目录扫描、MCP 双向同步与 electron-builder 配置
├── skills/        # 内置领域 SKILL.md
└── .github/       # CI 自动测试与多平台 Release 自动打包流水线
```

---

## Inspiration & Acknowledgements

- 感谢 [`linshenkx/prompt-optimizer`](https://github.com/linshenkx/prompt-optimizer) 在提示词优化与效果对比形态上的产品启发。
- 基于 Vue 3、TypeScript、Tailwind CSS、Electron、esbuild 与 Lucide Icons 构建。

## License

[MIT](./LICENSE)
