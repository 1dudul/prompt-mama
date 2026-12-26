<p align="center"><img src="./packages/desktop/build/icon.png" width="64" alt=""></p>
<h1 align="center">promptree</h1>
<p align="center"><strong>Build a prompt from an idea, an existing project or a draft. Improve one section at a time, then copy the result.</strong></p>
<p align="center"><a href="https://github.com/1dudul/promptree/releases/tag/v0.4.0">Download v0.4.0</a> · <a href="README.md">简体中文</a> · <a href="docs/examples/player-en.json">Example project</a></p>

![Playback, playlist and lyrics nodes connected across a mind map](docs/images/mind-map.png)

This screenshot shows the Windows app using the DeepSeek API. See the release page for Windows, macOS and Linux downloads.

## Choose a starting point

| Input | Workflow |
| --- | --- |
| New idea | Type a goal and build a tree manually or by API. Check branches to include in your prompt. Click a node to edit it, expand it or move it under another node. Use the arrows to reorder siblings. |
| Existing project | Choose a folder and map it. Select a feature, describe the change and choose **Draft change prompt**. Accept the draft to include it in the preview. The app only reads source files. |
| Existing prompt | Paste your prompt. Optimize it directly, split paragraphs locally or use the API to identify sections. Compare with the original as you edit. |

Press Ctrl / ⌘ + F to find a section. **Preview** shows the combined text. Fill variables before copying or exporting Markdown. JSON export includes the tree and relations. Use **Settings → General & Data** to import the example backup.

## Work on the map

1. Start with a music player and leave the platform and music source undecided. **Questions** takes you to a node with an open decision. Choose an option, type an answer, skip it or ask for a recommendation. Initial generation can include up to three questions.
2. Click the seek control and ask for a testable requirement. The local input can revise the selected fragment or add direct children. **Polish & score** opens a detailed editor.
3. Select **Link** or hold **Shift** while dragging to another node. Use data flow for playback position driving lyric highlighting, dependency for prerequisites, sync for coordinated behavior and conflict for incompatible choices. Follow links from the card. Switch between map and tree without changing the output order.
4. Use the bottom input for changes across branches. Review suggestions individually, protect branches with a lock and undo with **Ctrl / ⌘ + Z**. Project nodes keep their source-aware editor.

![Answering a question about the target platform](docs/images/map-choice.png)

Local suggestions send the node, ancestor path, direct children, linked neighbors and relations within this group. Global suggestions send the entire map, including unchecked and locked sections. A lock protects content from editing. It may still be sent as context.

### Which other nodes need to change?

**Auto check** is selected by default for new AI-generated idea maps. For existing sessions, manual maps, rewrites and projects, enable it on the canvas. After adding or editing a node, the model checks related requirements and can suggest links to previously unconnected branches. For ambiguous requests, the model can ask a question first. Accept it to choose an answer on the node card and check its impact. **Review suggestions** shows the reason for each edit or link. All impact proposals start unchecked. Discarding or undoing the suggestions preserves your original change. Accepting them does not start another check.

Each check makes an extra API call. Rapid edits are grouped. Only selected, unprotected fragments, relevant links and the previous text of the change are sent for this check. Long maps prioritize linked and downstream nodes. Changing model destinations disables automatic checks. For one-off reviews use **Check related nodes with AI** on a node card.

![DeepSeek suggests updating both time and lyric highlighting after a seek while paused](docs/images/impact-review.png)

In this live DeepSeek test, a read-only progress bar became seekable while paused. The changes to time and lyric highlighting can be reviewed separately. [Adding a sleep timer](docs/images/impact-add.png) produced a proposed playlist exception and a dependency on playback control.

## Optimization and evaluation

Existing prompts default to **Polish**, which clarifies the expected answer and how to check it. You can also choose structured, concise, clarification, system or user prompts. Supply optional instructions. Score the current text or request a revision. Compare the diff, accept or discard each suggestion and use feedback to refine it again. Whole-prompt edits retain previous versions. Editing the tree returns the preview to the selected content.

Batch actions send one API request per selected, editable section, including nested sections. Project batches include authored change prompts only. Stop a batch at any time. Review the lowest scoring sections first.

The model awards 0–20 points each for intent, context, constraints, output and verification. The client validates the marks and sums them. Optimization returns both assessments in the same request. **Score separately** sends two additional requests without previous feedback, the other draft or section context. During section editing and scoring, up to 4,000 characters from the other selected editable sections provide context. Revisions cannot add or drop variables. Changes to common quantities, formats and prohibitions may require individual acceptance. These wording checks cannot detect every change in meaning. Scores are estimates. They do not measure downstream performance. The app reviews placeholders before filling their values.

![Reviewing a proposed change and its scores before accepting it](docs/images/revision.png)

## A/B test

Choose **A/B test** on a pending suggestion. Fill the shared test variables or append sample input. When revising a selected section of an existing prompt, both previews include the other selected sections. Check the previews before sending them to your model. **Run both** makes two separate calls with the same settings. Stop, retry a failed side, or copy either answer.

Scores describe the prompts. Editable local checks count non-whitespace characters and nonempty lines and can validate strict JSON. Check facts and tone yourself. **Keep original** discards this suggestion. **Accept revision** saves the revised template. Closing clears the sample and answers without saving them in the session.

![Live DeepSeek A/B test with fictional meeting notes in the Chinese interface](docs/images/ab-trial.png)

Both answers fit the limit. The original retained who proposed the launch date, while the revision grouped action items by responsibility.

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
