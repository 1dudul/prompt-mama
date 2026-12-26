# promptree

**Choose the scope of your project, hand modules to AI agents, and review the results.**

[中文](./README.md) · [MIT](./LICENSE) · [GitHub](https://github.com/1dudul/promptree)

promptree is a local-first visual workbench for requirements and tasks. Start from a brief, a manually edited tree or an existing codebase. Each module holds its own prompt, acceptance criteria, files, owner and activity log. The desktop app shares specifications and progress with clients such as Codex, Claude Code and Cursor over MCP.

## Quick start

Download the Windows, macOS or Linux desktop app from [GitHub Releases](https://github.com/1dudul/promptree/releases/latest). MCP requires Node.js 20+. For development, also install pnpm 9+.

~~~sh
git clone https://github.com/1dudul/promptree.git
cd promptree
pnpm install --frozen-lockfile
pnpm start
~~~

Windows users can also run `promptree.cmd` after installing dependencies. For development use `pnpm dev:desktop` or `pnpm build:core && pnpm dev:web`. Verify with `pnpm build && pnpm test && pnpm typecheck`. The platform packaging scripts are `pnpm dist:win`, `pnpm dist:mac` and `pnpm dist:linux`.

1. Open **Workbench** to create a module without a model. For AI decomposition, configure an OpenAI-compatible provider, Anthropic or Ollama in Settings and enter a brief.
2. Select, edit, drag, copy or expand nodes. Add relationships across branches for dependencies, data flow, conflicts and synchronization. Search, undo, redo, templates and skills are available.
3. Enter testable acceptance criteria, project-relative paths and an owner in **Workbench → Modules**. Lock confirmed requirements, explicitly exclude features, defer decisions or allow AI edits. Release protected decisions before changing their branches.
4. Review **Checks** for missing prerequisites, conflicts and cycles. Fix the selection or the relationship. Generating a specification with warnings keeps the warnings visible and leaves affected tasks out of the ready queue.
5. Inspect **Change impact** for downstream consumers, parent tasks and related files. The analysis follows recorded edges. Copy a module or build the full specification, optionally polish it with AI, substitute variables, compare revisions and export Markdown, Cursor Rules, CLAUDE.md, AGENTS.md or JSON.

## Map an existing project

Open **Workspace** and select a project. Both modes create a separate session.

- Local mapping groups detected sources by directory, extracts symbols and resolves common JS, TS and Python imports offline. Check dynamic imports, unusual aliases and cross-language dependencies manually.
- AI mapping sends selected relative paths and excerpts to the configured model, up to 4,000 characters per file and 24,000 total. Inspect the selection first. Other AI actions with workspace context enabled may also include the root path, stack and directory outline.

## Coordinate multiple agents

Use **MCP** in the desktop app to test the server and copy the configuration. The CLI runs with a local Node.js installation. Replace the path in the example with your absolute script path.

~~~sh
codex mcp add promptree -- node "/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"
claude mcp add promptree -- node "/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"
~~~

Cursor configuration for `mcp.json`

~~~json
{"mcpServers":{"promptree":{"command":"node","args":["/absolute/path/to/promptree/packages/mcp/dist/promptree-mcp.mjs"]}}}
~~~

Assign distinct names and send the instructions from **Ready tasks** to connected clients. Clients execute the code. The web version supports manual handoff and progress tracking.

| Tools | Purpose |
| --- | --- |
| get_active_prompt / get_node_prompt | Read a current specification or module |
| list_tree_modules / list_sessions / list_templates | Browse trees, sessions and templates |
| update_module | Revise eligible nodes, selections or children |
| list_tasks / analyze_impact | Inspect the queue, checks and affected modules |
| claim_task / report_task | Reserve one task, report progress or blockers and request review |

Pin the session ID returned by `list_tasks`. Start work only after a successful claim. Running tasks reserve matching recorded file paths. Use separate Git worktrees when parallel edits need isolation. A human accepts work in the UI to unlock dependent tasks and parent integration. Each task retains its last 50 events.

## Local data and upgrades

Sessions, templates and model settings are stored locally. The desktop app shares up to 50 sessions, 60 templates, variables and project metadata with trusted clients through `~/.promptree/state.json`. Model settings are excluded. Set `PROMPTREE_STATE_FILE` consistently on both sides to isolate a project. Agent names coordinate assignments and do not authenticate clients.

Close Prompt Mama and export a backup before upgrading. The new app attempts to copy legacy Electron storage and migrate browser keys on the same origin. Import a backup from Settings when changing environments. Existing skills remain readable. New skills are saved in `~/.promptree/skills/`. Replace the old MCP configuration with the new script path.

A newer MCP snapshot takes priority over a stale desktop write. Avoid simultaneous edits to the same specification. If a crash leaves a `state.json.lock` file, verify that the recorded process has exited and all writers are stopped before removing it.

Thanks to [prompt-optimizer](https://github.com/linshenkx/prompt-optimizer) for inspiration.
