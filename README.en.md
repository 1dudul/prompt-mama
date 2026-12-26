<p align="center"><img src="./packages/desktop/build/icon.png" width="68" alt=""></p>
<h1 align="center">promptree</h1>
<p align="center">
  <strong>Map your code by feature. Click a node to ask your AI assistant for a change. The tree follows your edits.</strong>
</p>
<p align="center">
  <a href="https://github.com/1dudul/promptree/releases/latest"><strong>Download desktop app</strong></a> ·
  <a href="#live-feature-tree">Map a project</a> ·
  <a href="#demo">Planning demo</a> ·
  <a href="./docs/examples/player-en.json">Sample project</a> ·
  <a href="./README.md">中文</a> ·
  <a href="./LICENSE">MIT</a>
</p>
<p align="center">Windows · macOS · Linux &nbsp; | &nbsp; Local storage · Try it without an API key</p>

## Live feature tree

**Assistant selection is available in the source build.** Released v0.3.0 installers use Codex. Follow the build instructions below to try these changes.

1. Choose **Map an existing project → Select Folder**, select an assistant and click **Build feature tree**.
2. Search by feature or file with **Ctrl / ⌘ + F**. Click a node and describe the change. Review the proposed replacements or select **Edit directly**.
3. Switch assistants above the tree without rebuilding your project map. Open the change count to inspect affected nodes after edits from promptree or another app.

| Tool | Setup |
| --- | --- |
| [Codex CLI](https://github.com/openai/codex) or Claude Code | Install and sign in to the CLI you want to use. Select **Codex** or **Claude Code**. |
| DeepSeek, Gemini, Anthropic, OpenAI, OpenRouter, SiliconFlow, Ollama or a compatible provider | Configure the model in Settings and choose **API**. The model must support streaming Chat Completions or Anthropic Messages and produce structured JSON. |
| Cursor and other editors | Describe your change and use **Copy task** to transfer the feature description, paths and request to another assistant. MCP is also available. |

![Desktop app showing its own source tree, linked files and Codex editor in Chinese](./docs/images/live-project.png)

We tested on a copy of promptree. Codex changed the backup import tooltip, and the tree picked up a reading timer added outside the app. These changes were confined to the test copy.

> **Scope and privacy**　The selected assistant receives excerpts of all detected sources, independently of the checkbox list. Changing API endpoints or models requires confirmation before automatic requests resume. Refreshes can consume quota and send changed and related excerpts, paths and feature metadata. Only open projects you can share. **Map locally** scans and refreshes offline. It only contacts the selected assistant when you send an edit request.
>
> Desktop scans cover up to 350 files, depth 10 and the first 80 KiB per file. promptree checks file revisions and exact matches before writing to existing linked UTF-8 sources up to 80 KiB. Inferred behavior can be incomplete. Inspect your Git diff and run your project tests.

## Plan a new project

Imagine building a music player. You select **Device sync** but leave **Sign in** unchecked. Before you send the prompt to Codex, Claude Code or Cursor, promptree checks the dependencies you drew and flags the missing feature.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/tree-dark-en.png">
  <img src="./docs/images/tree-en.png" alt="Music player feature tree. A blue dependency arrow connects Device sync to the unchecked Sign in module. Workbench shows one issue.">
</picture>

## Demo

**Select features to define scope. Accept tasks to unlock the next ones.** Adding Sign in puts its acceptance criteria and file paths in the prompt. Device sync stays out of the ready queue until you accept Sign in.

![Check the missing prerequisite, generate a prompt, review Sign in and unlock Device sync](./docs/images/demo-en.gif)

### Try it yourself

1. [Download the desktop app](https://github.com/1dudul/promptree/releases/latest) and save the [music player sample](https://raw.githubusercontent.com/1dudul/promptree/main/docs/examples/player-en.json) as `player-en.json`. Open **Settings → General & Data → Import JSON** in the top right, select the file and click **Done**.
2. Click **Build Prompt**, then **Include prerequisite** in **Checks**. Click **Generate prompt**. Look for “A song saved on mobile appears on desktop” in the full prompt on the right.
3. Open **Workbench → Modules → Sign in**. Change **Status** to **Accepted**. Switch to **Ready tasks** to see **Device sync** assigned to Codex.

> Captured in the Windows app v0.2.0. The demo uses a simulated task report sent through the local MCP server. No agent wrote player code. You can follow the steps manually without a model or MCP. Some relationship labels and prompt headings appear in Chinese in this version.

## Start your own project

| Starting point | First step |
| --- | --- |
| A rough idea | Configure an OpenAI-compatible provider, Anthropic or Ollama in Settings. Describe your goal and let the model draft a feature tree. |
| A list of requirements | Add modules in **Workbench**, drag them into place and check the ones you want to build. This works offline. |
| An existing codebase | Open **Project** and choose **Map with Codex**, **Map locally** or a one-time **Infer with AI** session. Your original tree stays intact. |

**Choose the scope.** Edit, copy or split nodes. Draw links to record dependencies, conflicts, data flow and synchronization. Use search, undo, redo and reusable templates on the canvas. Lock confirmed requirements, exclude features, defer decisions or allow AI edits. Release a protected decision before changing its branch.

**Hand off a task.** Copy a module prompt or assemble the full specification. Substitute `{{variables}}`, polish the text with AI, compare revisions and export Markdown, Cursor Rules, `CLAUDE.md`, `AGENTS.md` or JSON with the graph. Missing dependencies, conflicts and cycles keep affected tasks out of the ready queue even if you generate a prompt with warnings.

**Review the result.** Check each module’s owner, files and acceptance criteria. For Sign in, verify that favorites return after login and that switching accounts hides the previous user’s favorites. **Change impact** follows recorded relationships to show affected modules, parents and files.

![Sign in under review in the workbench, with two acceptance criteria, the owner, related file and affected features](./docs/images/workbench-en.png)

<details>
<summary><strong>What the scanner reads and what goes to the model</strong></summary>

- Local mapping groups detected sources by directory, extracts symbols and resolves common JS, TS and Python imports offline. Check dynamic imports, unusual aliases and cross-language dependencies manually.
- AI mapping sends selected relative paths and excerpts to the configured model, up to 4,000 characters per file and 24,000 total. Inspect the selection first. Other AI actions with workspace context enabled may also include the root path, stack and directory outline.

</details>

## Connect a coding assistant

promptree tracks assignments, reports and reviews. Connected coding assistants edit the code. To use MCP, install Node.js 20+, open **MCP** in the desktop app, run the self-test and copy the configuration for your client. The web app supports manual handoff and progress updates.

1. Assign distinct agent names to independent modules. Copy each handoff from **Workbench → Ready tasks** and send it to the corresponding client.
2. Have each agent call `list_tasks`, pin the session ID and wait for a successful `claim_task` before editing. Running tasks reserve matching recorded file paths. Use separate Git worktrees for filesystem isolation.
3. Agents call `report_task` with progress, blockers or a review request, including verification results and changed files. Accept the work in **Modules** to unlock dependent tasks and parent integration. Each task retains its last 50 events.

<details>
<summary><strong>Codex, Claude Code and Cursor setup and MCP tools</strong></summary>

After building from source, replace the example path with your script’s absolute path. For packaged builds, copy the configuration from the desktop app.

~~~sh
codex mcp add promptree -- node "/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"
claude mcp add promptree -- node "/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"
~~~

Cursor configuration for `mcp.json`

~~~json
{"mcpServers":{"promptree":{"command":"node","args":["/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"]}}}
~~~

| Tools | Purpose |
| --- | --- |
| get_active_prompt / get_node_prompt | Read a current specification or module |
| list_tree_modules / list_sessions / list_templates | Browse trees, sessions and templates |
| update_module | Revise eligible nodes, selections or children |
| list_tasks / analyze_impact | Inspect the queue, checks and affected modules |
| claim_task / report_task | Reserve one task, report progress or blockers and request review |

</details>

## Reference

<details>
<summary><strong>Local storage, backups and upgrading from Prompt Mama</strong></summary>

Sessions, templates and model settings are stored locally. The desktop app shares up to 50 sessions, 60 templates, variables and project metadata with trusted clients through `~/.promptree/state.json`. Model settings are excluded. Set `PROMPTREE_STATE_FILE` consistently on both sides to isolate a project. Agent names coordinate assignments and do not authenticate clients.

Export a backup and close Prompt Mama before upgrading. The new app attempts to copy legacy Electron storage and migrate browser keys on the same origin. Import a backup from Settings when changing environments. Existing skills remain readable. New skills are saved in `~/.promptree/skills/`. Replace the old MCP configuration with the new script path.

A newer MCP snapshot takes priority over a stale desktop write. Avoid simultaneous edits to the same specification. If a crash leaves a `state.json.lock` file, verify that the recorded process has exited and all writers are stopped before removing it.

</details>

<details>
<summary><strong>Run from source, test and package</strong></summary>

Install Node.js 20+ and pnpm 9+.

~~~sh
git clone https://github.com/1dudul/promptree.git
cd promptree
pnpm install --frozen-lockfile
pnpm start
~~~

Windows users can also run `promptree.cmd` after installing dependencies. For development use `pnpm dev:desktop` or `pnpm build:core && pnpm dev:web`. After building, run `node packages/desktop/scripts/assistants.mjs` for the desktop integration test with a local mock server. Verify with `pnpm build && pnpm test && pnpm typecheck`. The platform packaging scripts are `pnpm dist:win`, `pnpm dist:mac` and `pnpm dist:linux`.

The workspace includes `packages/core` for graph checks and prompt generation, `packages/web` for the Vue 3 interface, `packages/desktop` for Electron and project scanning, and `packages/mcp` for the local stdio server.

</details>

[Pilot guide (Chinese)](./PILOT.md) · [Release history](https://github.com/1dudul/promptree/releases) · [Report an issue](https://github.com/1dudul/promptree/issues)

Thanks to [prompt-optimizer](https://github.com/linshenkx/prompt-optimizer) for inspiration.
