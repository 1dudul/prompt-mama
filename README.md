# promptree

**像点菜一样选择需求，把每个模块交给 AI 实现，再逐项验收。**

[English](./README.en.md) · [MIT](./LICENSE) · [GitHub](https://github.com/1dudul/promptree)

promptree 是本地优先的可视化需求与任务工作台。你可以从一句想法、一棵手工编辑的树或一个已有代码库开始。每个节点保留提示词、验收标准、相关文件、负责人和执行记录。桌面端通过 MCP 与 Codex、Claude Code、Cursor 等客户端共享规格和进度。

## 第一次使用

1. 打开 **工作台** 手动添加模块，无需 API Key。也可以在设置中配置 OpenAI 兼容服务、Anthropic 或 Ollama，输入想法后让 AI 拆解。
2. 在画布中勾选模块，单独编辑、复制、继续细分或拖动调整层级。用跨分支连线标记依赖、互斥、数据流和联动。支持搜索、撤销、重做和模板复用。
3. 在 **工作台 → 模块** 写下每条可验证的验收标准，填入负责人和项目相对文件路径。选择「锁定需求」「明确排除」「待讨论」或「交给 AI」。修改受保护的分支前，先解除对应决策。
4. 打开 **需求检查** 处理缺失依赖、互斥方案和循环。例如「跨设备同步」依赖未选中的「账号登录」，可以启用登录或调整方案。保留提醒生成的规格会明确标出问题，队列仍会拦住有问题的任务。
5. 生成总提示词或只交付一个节点。可即时拼装、AI 润色、填入 `{{变量}}`、比较版本差异，导出 Markdown、Cursor Rules、CLAUDE.md、AGENTS.md 或含图谱的 JSON。

### 从已有项目开始

选择 **项目目录** 打开本地文件夹。两种方式都会新建会话，保留原树。

- **本地建树** 在本机分析扫描范围内的源码，按目录分组，提取符号和常见 JS、TS、Python 引用。它可以离线使用。静态扫描可能漏掉动态加载、特殊别名和跨语言依赖，请核对生成的关系。
- **AI 归纳** 将勾选文件的相对路径和节选发送至已配置模型，按功能归类并关联文件。每个文件最多 4,000 字符，合计最多 24,000 字符。请先检查选中的内容。普通 AI 拆解开启项目上下文时，还会发送项目路径、技术栈、目录摘要及所选文件摘录。

点击模块查看 **变更影响**。分析沿依赖的反向、数据流的正向、双向联动和互斥关系追踪受影响模块、父级与文件。它只分析当前记录的关系。

## 安装与开发

在 [GitHub Releases](https://github.com/1dudul/promptree/releases/latest) 下载 Windows、macOS 或 Linux 桌面版。使用 MCP 需要 Node.js 20+。从源码开发还需要 pnpm 9+。

~~~sh
git clone https://github.com/1dudul/promptree.git
cd promptree
pnpm install --frozen-lockfile
pnpm start
~~~

Windows 安装依赖后也可运行 `promptree.cmd`。开发时用 `pnpm dev:desktop` 或 `pnpm build:core && pnpm dev:web`。提交前运行 `pnpm build && pnpm test && pnpm typecheck`。分别在对应系统使用 `pnpm dist:win`、`pnpm dist:mac`、`pnpm dist:linux` 打包。

## 多 Agent 协作

在桌面端点击 **MCP**，自检并复制对应客户端的配置。使用本机安装的 Node.js 执行独立脚本。例如在源码仓库根目录中执行以下命令之一。

~~~sh
codex mcp add promptree -- node "/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"
claude mcp add promptree -- node "/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"
~~~

Cursor 的 `mcp.json` 示例

~~~json
{"mcpServers":{"promptree":{"command":"node","args":["/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"]}}}
~~~

1. 给独立模块指派不同的 Agent 名称。在 **工作台 → 可领取任务** 复制领取指令，分别发给已连接的客户端。promptree 管理领取和回报，客户端负责执行代码。网页端支持手动分发和更新状态。
2. Agent 用 `list_tasks` 查看任务与问题，固定会话 ID 后调用 `claim_task`。成功后才开始工作。已登记的相同路径在执行期间会阻止其他任务领取。建议并行执行时使用独立 Git worktree，文件匹配不会隔离文件系统。
3. Agent 用 `report_task` 汇报进展、阻塞或待验收状态，附上验证结果和修改文件。审核后由你在工作台设置「已验收」，解锁依赖方及上级的集成任务。每个节点最多保留最近 50 条记录。

| MCP 工具 | 用途 |
| --- | --- |
| get_active_prompt / get_node_prompt | 读取当前规格或节点详情 |
| list_tree_modules / list_sessions / list_templates | 查询图谱、会话和模板 |
| update_module | 修改可编辑的节点、勾选项或新增子项 |
| list_tasks / analyze_impact | 查看队列、检查结果和变更影响 |
| claim_task / report_task | 领取任务、写回进展并提交验收 |

## 本地数据和升级

- 会话、模板与 API 设置存储在本机。桌面端将最近 50 个会话、60 个模板、变量和项目元数据写入 `~/.promptree/state.json`，供可信的本地 MCP 客户端读写。该文件不包含模型配置。可通过 `PROMPTREE_STATE_FILE` 为桌面端和客户端指定相同的独立路径。Agent 名称用于协作分工，不能充当身份认证。
- 从 Prompt Mama 升级时先关闭旧版并导出会话备份。首次启动会尝试复制旧 Electron 存储，并迁移同一浏览器来源的旧键。旧 Skill 目录仍可读取，新 Skill 写入 `~/.promptree/skills/`。若使用不同浏览器来源或安装环境，可从设置导入旧备份。请用新 MCP 配置替换旧脚本路径。
- 桌面与 MCP 通过原子写入共享快照。并发冲突时优先保留较新的 MCP 快照。在同一节点上避免同时修改规格。若进程写入时意外退出，确认锁文件中记录的进程已经退出且无客户端写入，再清理残留的 `state.json.lock`。

如何评估实际效果见[试用方案与记录表](./PILOT.md)。

## 仓库结构

- `packages/core` 提供图谱检查、任务调度、源码分析、提示词解析合成与导出。
- `packages/web` 使用 Vue 3 和 TypeScript 实现画布、工作台、中英文界面和深浅色主题。
- `packages/desktop` 提供 Electron 桌面应用、项目扫描和 MCP 同步。
- `packages/mcp` 提供本地 stdio 服务与单文件构建。

感谢 [prompt-optimizer](https://github.com/linshenkx/prompt-optimizer) 在提示词优化与效果对比方面的启发。
