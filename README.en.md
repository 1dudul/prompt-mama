# Prompt Mama

> **Visual Prompt Tree Decomposer & Modular Prompt Studio · Built-in Bidirectional MCP Server**

[中文文档](./README.md) · MIT License · Local-First · Built-in Bidirectional MCP Server

---

## Why Prompt Mama?

In Vibe Coding (Cursor, Claude Code, Codex), the biggest drain on time and tokens is rarely the frontier model—it is **starting with a vague prompt**, which traps you in endless *"continue / do what you think is best"* back-and-forth loops.

**Prompt Mama** splits the workflow into three clean, cost-efficient steps:

1. **Dynamic Decomposition into a Visual Tree & Relation Graph**: Configure any OpenAI-compatible, Anthropic, or local Ollama API with 1-click connection testing. Type a rough idea and stream a **visual horizontal feature tree & cross-module relation graph** (`depends`, `dataflow`, `sync`, `conflict`) grounded in your local codebase and modular **Skills**.
2. **Curate Visually & Edit Per-Node Prompts**:
   - Every node carries its own editable **module prompt** that you can refine with AI, expand deeper, or copy standalone.
   - Check/uncheck modules, drag-to-reparent nodes, Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), search canvas (`Ctrl+F`), and inspect obstacle-avoiding relation arcs.
   - Assemble or AI-polish into a unified spec with **line-level Diff view** and live `{{variable}}` slots.
3. **Hand Off Directly via Built-in MCP or Multi-Format Export**:
   - Built-in zero-dependency **MCP stdio Server (`@prompt-mama/mcp`)** with live bidirectional sync (`~/.prompt-mama/state.json`)—click **`MCP`** in the top bar for 1-click config for Cursor, Claude Code, and Codex.
   - Export to `Markdown (.md)`, `Cursor Rules (.mdc)`, `CLAUDE.md`, `AGENTS.md (Codex)`, or structured JSON, and save reusable trees to your local **Template Library**.

---

## Quick Start

### Download Prebuilt Installers
Grab the latest release from **GitHub Releases**:
- **Windows**: NSIS installer (`.exe`) or zero-install portable `.exe`
- **macOS**: `.dmg` (Apple Silicon & Intel)
- **Linux**: `.AppImage`

### Run from Source

```bash
pnpm install
pnpm start        # Build all 4 packages and launch Electron desktop app
pnpm dev:desktop  # Hot-reload desktop development mode
pnpm test         # Run unit tests (core + mcp)
```

### Package Installers Locally

```bash
pnpm dist:win     # Windows NSIS + portable
pnpm dist:mac     # macOS DMG + ZIP
pnpm dist:linux   # Linux AppImage
```

---

## Built-in MCP Server

Click **`MCP`** in the top bar to self-test the stdio handshake and copy ready-to-paste setup snippets for **Cursor / Antigravity**, **Claude Code**, and **Codex CLI**.

Exposed MCP tools:
- `get_active_prompt` — Read the active finalized prompt (with `{{variables}}` applied)
- `get_node_prompt` — Read a single module's dedicated prompt and direct relations
- `list_tree_modules` — Inspect the full tree hierarchy, checked status, and relations
- `list_sessions` / `list_templates` — Browse history and reusable prompt templates
- `update_module` — Bidirectionally update checked state, prompt, or append child nodes live on the canvas

---

## Privacy & License

- **100% Local-First**: API keys, sessions, templates, and `~/.prompt-mama/state.json` stay strictly on your machine.
- Inspired by [`linshenkx/prompt-optimizer`](https://github.com/linshenkx/prompt-optimizer) and Spec-Driven Development workflows.
- Licensed under the [MIT License](./LICENSE).
