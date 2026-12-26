<p align="center"><img src="./packages/desktop/build/icon.png" width="68" alt=""></p>
<h1 align="center">promptree</h1>
<p align="center">
  <strong>从代码看懂项目，点击功能告诉 AI 怎么改。代码变化后，功能树自动更新。</strong>
</p>
<p align="center">
  <a href="https://github.com/1dudul/promptree/releases/latest"><strong>下载桌面版</strong></a> ·
  <a href="#从代码到功能树">从代码建树</a> ·
  <a href="#使用演示">需求树演示</a> ·
  <a href="./docs/examples/player-zh.json">示例文件</a> ·
  <a href="./README.en.md">English</a> ·
  <a href="./LICENSE">MIT</a>
</p>
<p align="center">Windows · macOS · Linux &nbsp; | &nbsp; 数据保存在本机 · 无需 API Key 即可试用</p>

## 从代码到功能树

在 promptree 自己的源码副本上，我们点开 **会话备份与恢复**，让 Codex 修改导入按钮的提示。另一个编辑器新增了 **阅读倒计时** 后，树上也出现了新节点。这两处改动只用于测试。

![promptree 分析自身项目的实际界面，选中会话备份与恢复后，侧栏展示实现文件和给 Codex 的修改框](./docs/images/live-project.png)

**多助手切换已在源码版提供。** 已发布的 v0.3.0 安装包使用 Codex。要体验以下功能，请按文末说明从源码启动。

1. 在桌面端打开 **从已有项目建树 → 选择目录**，选一个助手，再点 **生成功能树**。
2. 用 **Ctrl / ⌘ + F** 搜索功能或文件，点击节点，输入修改要求并发送。默认先看差异，也可选择 **直接修改项目**。
3. 在功能树上方切换助手，继续使用原来的节点和记录。同步会检查 promptree 和外部编辑器写入的源码变化，点变更数量可查看文件与节点。

| 你使用的工具 | 怎样接入 |
| --- | --- |
| [Codex CLI](https://github.com/openai/codex) 或 Claude Code | 安装并登录对应命令行工具，选 **Codex** 或 **Claude Code**。只需安装自己使用的工具。 |
| DeepSeek、Gemini、Anthropic、OpenAI、OpenRouter、硅基流动、Ollama 或自定义兼容服务 | 在设置中配置模型和地址，选 **设置模型**。需支持 OpenAI Chat Completions 或 Anthropic Messages 的流式响应以及结构化 JSON 输出。 |
| Cursor 或其他外部助手 | 在节点中输入要求，点 **复制任务**，将功能说明、关联路径和修改要求粘贴到常用工具中。也可以使用下方 MCP 工作流。 |

> **数据与范围**　实时建树向选定的助手发送所有扫描到的源码节选，独立于下方文件勾选。自动更新会发送变化和关联文件的节选、路径和功能摘要，可能消耗额度。更换 API 地址或模型后需重新确认。仅选择允许共享的项目。**本地建树** 的扫描与同步可离线使用，主动发送节点修改时才会调用助手。
>
> 当前桌面扫描上限为 350 个文件、目录深度 10，每个文件最多读取前 80 KiB。promptree 只向节点关联的现有 UTF-8 源文件（≤ 80 KiB）写入能唯一匹配的替换，文件版本变化时拒绝覆盖。功能归纳可能遗漏或误判，未确认的删除会标记待核对或可能移除。请用 Git 检查差异并运行项目测试。

## 先规划一个新项目

假设你要做一个音乐播放器。你勾选了 **跨设备同步**，却漏选了 **账号登录**。把需求交给 Codex、Claude Code 或 Cursor 之前，promptree 会检查树上的依赖关系，提醒你补上登录功能。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/tree-dark-zh.png">
  <img src="./docs/images/tree-zh.png" alt="音乐播放器功能树。跨设备同步已勾选，蓝色依赖线指向未勾选的账号登录，工作台显示一项待检查。">
</picture>

## 使用演示

**勾选决定做什么，验收决定下一步能做什么。** 补上登录后，生成的提示词会列出验收标准和相关文件。等你确认登录功能通过验收，跨设备同步才会进入可领取任务列表。

![操作演示，从检查缺失的登录依赖、生成提示词，到验收登录并解锁跨设备同步](./docs/images/demo-zh.gif)

### 跟着试一次

1. [下载桌面版](https://github.com/1dudul/promptree/releases/latest)，将[音乐播放器示例](https://raw.githubusercontent.com/1dudul/promptree/main/docs/examples/player-zh.json)另存为 `player-zh.json`。打开右上角 **设置 → 通用与数据 → 导入备份**，选择文件后点 **完成**。
2. 点右下角 **生成提示词**。在 **需求检查** 里点 **启用依赖**，再点 **生成提示词**。右侧的总提示词会包含“手机收藏歌曲后，电脑端能看到这首歌”这条验收标准。
3. 打开 **工作台 → 模块 → 账号登录**，将 **执行状态** 设为 **已验收**，再切到 **可领取任务**。现在可以看到分配给 Codex 的 **跨设备同步**。

> 截图和动图取自 Windows 桌面版 v0.2.0。演示通过本地 MCP 写入模拟的任务回报，未调用 AI 编写播放器。手动体验上述流程无需配置模型或 MCP。

## 用在自己的项目里

| 从哪里开始 | 第一步 |
| --- | --- |
| 只有一句想法 | 在设置中配置 OpenAI 兼容服务、Anthropic 或 Ollama，输入目标，让 AI 拆出第一版功能树。 |
| 已有需求清单 | 在 **工作台** 手动添加模块，拖动调整层级，勾选本次要做的功能。可以离线操作。 |
| 已有代码库 | 打开 **项目目录**，选择实时功能树、离线建树或一次性的 **AI 归纳**。都会新建会话，保留原树。 |

**确定范围。** 在画布上编辑、复制或细分节点，用连线标记依赖、互斥、数据流和联动。画布支持搜索、撤销、重做和模板复用。工作台可以锁定已确认的需求、明确排除某项功能、标为待讨论或交给 AI 决定。修改受保护的分支前，先解除相应决策。

**交付任务。** 可以复制单个模块的提示词，也可以拼装完整规格，替换 `{{变量}}`、用 AI 润色、比较版本差异，导出 Markdown、Cursor Rules、`CLAUDE.md`、`AGENTS.md` 或含图谱的 JSON。如果存在缺失依赖、互斥或循环问题，你仍可保留提醒并生成规格。受影响的任务会等到问题解决后才能领取。

**逐项验收。** 在工作台查看负责人、相关文件和验收标准。例如验收登录时，除了检查能否恢复收藏，还要切换账号，确认看不到上一个账号的收藏。打开 **变更影响** 可以沿已记录的关系查看受影响的模块、父级和文件。

![工作台中待验收的账号登录模块，包含两条验收标准、负责人、相关文件和受影响的模块](./docs/images/workbench-zh.png)

<details>
<summary><strong>项目扫描范围与发送给模型的数据</strong></summary>

- **本地建树** 在本机分析扫描范围内的源码，按目录分组，提取符号和常见 JS、TS、Python 引用。它可以离线使用。静态扫描可能漏掉动态加载、特殊别名和跨语言依赖，请核对生成的关系。
- **AI 归纳** 将勾选文件的相对路径和节选发送至已配置模型，按功能归类并关联文件。每个文件最多 4,000 字符，合计最多 24,000 字符。请先检查选中的内容。普通 AI 拆解开启项目上下文时，还会发送项目路径、技术栈、目录摘要及所选文件摘录。

</details>

## 连接 AI 编程助手

promptree 管理任务领取、进度和验收，连接的编程助手负责修改代码。桌面版使用 MCP 需要 Node.js 20+。在顶部打开 **MCP**，运行自检，复制对应客户端的配置。网页端可以手动分发任务和更新状态。

1. 给独立模块指派不同的 Agent 名称。在 **工作台 → 可领取任务** 复制领取指令，分别发给已连接的客户端。
2. Agent 用 `list_tasks` 查看任务与问题，固定会话 ID 后调用 `claim_task`。成功后才开始工作。已登记的相同路径在执行期间会阻止其他任务领取。建议并行执行时使用独立 Git worktree，文件匹配不会隔离文件系统。
3. Agent 用 `report_task` 汇报进展、阻塞或待验收状态，附上验证结果和修改文件。审核后由你在工作台设置「已验收」，解锁依赖方及上级的集成任务。每个节点最多保留最近 50 条记录。

<details>
<summary><strong>Codex、Claude Code、Cursor 配置示例与 MCP 工具</strong></summary>

从源码构建后，将下面的示例路径替换为本机脚本的绝对路径。使用安装包时，请直接复制桌面端提供的配置。

~~~sh
codex mcp add promptree -- node "/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"
claude mcp add promptree -- node "/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"
~~~

Cursor 的 `mcp.json` 示例

~~~json
{"mcpServers":{"promptree":{"command":"node","args":["/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"]}}}
~~~

| MCP 工具 | 用途 |
| --- | --- |
| get_active_prompt / get_node_prompt | 读取当前规格或节点详情 |
| list_tree_modules / list_sessions / list_templates | 查询图谱、会话和模板 |
| update_module | 修改可编辑的节点、勾选项或新增子项 |
| list_tasks / analyze_impact | 查看队列、检查结果和变更影响 |
| claim_task / report_task | 领取任务、写回进展并提交验收 |

</details>

## 更多资料

<details>
<summary><strong>本地数据、备份与从 Prompt Mama 升级</strong></summary>

- 会话、模板与 API 设置存储在本机。桌面端将最近 50 个会话、60 个模板、变量和项目元数据写入 `~/.promptree/state.json`，供可信的本地 MCP 客户端读写。该文件不包含模型配置。可通过 `PROMPTREE_STATE_FILE` 为桌面端和客户端指定相同的独立路径。Agent 名称用于协作分工，不能充当身份认证。
- 从 Prompt Mama 升级时先导出会话备份并关闭旧版。首次启动会尝试复制旧 Electron 存储，并迁移同一浏览器来源的旧键。旧 Skill 目录仍可读取，新 Skill 写入 `~/.promptree/skills/`。若使用不同浏览器来源或安装环境，可从设置导入旧备份。请用新 MCP 配置替换旧脚本路径。
- 桌面与 MCP 通过原子写入共享快照。并发冲突时优先保留较新的 MCP 快照。在同一节点上避免同时修改规格。若进程写入时意外退出，确认锁文件中记录的进程已经退出且无客户端写入，再清理残留的 `state.json.lock`。

</details>

<details>
<summary><strong>源码运行、测试、打包与仓库结构</strong></summary>

准备 Node.js 20+ 和 pnpm 9+。

~~~sh
git clone https://github.com/1dudul/promptree.git
cd promptree
pnpm install --frozen-lockfile
pnpm start
~~~

Windows 安装依赖后也可运行 `promptree.cmd`。开发时用 `pnpm dev:desktop` 或 `pnpm build:core && pnpm dev:web`。桌面端多助手集成测试可在构建后运行 `node packages/desktop/scripts/assistants.mjs`，测试使用本机模拟服务。提交前运行 `pnpm build && pnpm test && pnpm typecheck`。分别在对应系统使用 `pnpm dist:win`、`pnpm dist:mac`、`pnpm dist:linux` 打包。

- `packages/core` 提供图谱检查、任务调度、源码分析、提示词解析合成与导出。
- `packages/web` 使用 Vue 3 和 TypeScript 实现画布、工作台、中英文界面和深浅色主题。
- `packages/desktop` 提供 Electron 桌面应用、项目扫描和 MCP 同步。
- `packages/mcp` 提供本地 stdio 服务与单文件构建。

</details>

[试用方案与记录表](./PILOT.md) · [版本记录](https://github.com/1dudul/promptree/releases) · [反馈问题](https://github.com/1dudul/promptree/issues)

感谢 [prompt-optimizer](https://github.com/linshenkx/prompt-optimizer) 在提示词优化与效果对比方面的启发。
