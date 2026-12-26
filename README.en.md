<p align="center"><img src="./packages/desktop/build/icon.png" width="64" alt=""></p>
<h1 align="center">promptree</h1>
<p align="center"><strong>Build a prompt from an idea, an existing project or a draft. Improve one section at a time, then copy the result.</strong></p>
<p align="center"><a href="README.md">简体中文</a> · <a href="docs/examples/player-en.json">Example project</a></p>

![Selecting playback controls and reviewing a five-part evaluation in the Chinese desktop interface](docs/images/studio.png)

This screenshot shows the desktop app with responses from a local test fixture. The v0.3.0 installers still use the previous interface. Build from source to try this version.

## Choose a starting point

| Input | Workflow |
| --- | --- |
| New idea | Type a goal and build a tree manually or by API. Check branches to include in your prompt. Click a node to edit it, expand it or move it under another node. Use the arrows to reorder siblings. |
| Existing project | Choose a folder and map it. Select a feature, describe the change and choose **Draft change prompt**. Accept the draft to include it in the preview. The app only reads source files. |
| Existing prompt | Paste your prompt. Optimize it directly, split paragraphs locally or use the API to identify sections. Compare with the original as you edit. |

Press Ctrl / ⌘ + F to find a section. **Preview** shows the combined text. Fill variables before copying or exporting Markdown. JSON export includes the tree and relations. Use **Settings → General & Data** to import the example backup.

## Optimization and evaluation

Choose structured, concise, clarification, system or user prompts. Supply optional instructions. Score the current text or request a revision. Compare the diff, accept or discard each suggestion and use feedback to refine it again. Whole-prompt edits retain previous versions. Editing the tree returns the preview to the selected content.

Batch actions send one API request per selected, editable section, including nested sections. Project batches include authored change prompts only. Stop a batch at any time. Review the lowest scoring sections first.

The model awards 0–20 points each for intent, context, constraints, output and verification. The client validates the marks and sums them. Optimization returns both assessments in the same request. Scores are estimates. They do not measure downstream performance. The app reviews placeholders before filling their values.

![Reviewing a proposed change and its scores before accepting it](docs/images/revision.png)

## Models and privacy

Configure an OpenAI Chat Completions or Anthropic Messages compatible streaming endpoint that can return JSON. Compatible local models also work. The app stores settings and sessions locally. Backups exclude model credentials but can contain project paths and prompt content.

- **Map locally** extracts files, symbols and imports offline. The desktop app watches for changes. **Infer with AI** sends only checked excerpts and relative paths for a one-time snapshot.
- The optional desktop **Live API map** sends excerpts of all scanned source files, independent of the file selection. Later updates include changed and related excerpts, paths and feature summaries. Pause sync to avoid further calls. Changing models or endpoints requires confirmation before resuming.
- Drafting a change prompt for a connected feature sends the request, feature context and linked source excerpts. Only connect projects you can share. Desktop scanning is limited to 350 files, 10 directory levels and the first 80 KiB per file. Verify the model's inferences against the source.

## Run locally

Use Node.js 22 and pnpm 10.

~~~sh
pnpm install --frozen-lockfile
pnpm start
~~~

For a browser build run `pnpm build:core && pnpm dev:web`. Browser APIs require CORS and project imports are snapshots.

~~~sh
pnpm build
pnpm test
pnpm typecheck
pnpm test:desktop
~~~

Desktop integration tests use a temporary profile, a copy of this project's source and a loopback API. Build on each target OS with `pnpm dist:win`, `pnpm dist:mac` or `pnpm dist:linux`.

Optimization and review workflows are independently implemented, inspired by [Prompt Optimizer](https://github.com/linshenkx/prompt-optimizer). [MIT license](LICENSE).
