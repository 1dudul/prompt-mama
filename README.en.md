<p align="center"><img src="packages/desktop/build/icon.png" width="64" alt=""></p>
<h1 align="center">promptree</h1>
<p align="center"><strong>Write prompts on a mind map. When you edit one section, AI flags others that may need to change.</strong></p>
<p align="center">Start with an idea, a codebase or a draft. Polish individual nodes and copy the sections you select as one prompt.</p>
<p align="center">
  <a href="https://github.com/1dudul/promptree/releases/tag/v0.4.0"><strong>Download v0.4.0</strong></a> ·
  <a href="docs/examples/seek-en.json">Example map</a> ·
  <a href="#prompt-optimization">Before and after</a> ·
  <a href="README.md">简体中文</a>
</p>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/v0.4.0/mind-map-en.png">
  <img src="docs/images/v0.4.0/demo-en.gif" width="100%" alt="Editing the seek bar, reviewing two related changes to elapsed time and lyrics, then previewing the assembled prompt">
</picture>

<p align="center"><sub>Windows v0.4.0 · 18-second demo · <a href="docs/images/v0.4.0/mind-map-en.png">View the map</a> · <a href="docs/images/v0.4.0/preview-en.png">See the final prompt</a></sub></p>

## Write on a mind map

Imagine writing the requirements for a music player. The seek bar used to be read-only. Now you want listeners to **seek while paused**. Two existing rules would leave the clock and the highlighted lyric stuck at the old position.

1. Download promptree for [Windows, macOS or Linux](https://github.com/1dudul/promptree/releases/tag/v0.4.0). Open the [music player example](docs/examples/seek-en.json) and choose **Download raw file** to save the JSON.
2. Open **Settings → General & Data → Import JSON** in promptree. Select **Seek bar** and follow the two green links to **Elapsed time** and **Lyrics**.
3. For AI suggestions, configure a model and turn on **Auto check** in the top left of the canvas. Edit **Seek bar**, paste the following requirement and save.

> Allow seeking while playing or paused. On release, jump to the new position without changing the playback state.

**Try it offline.** Edit a node, uncheck **Appearance** and open **Preview**. The theme requirement drops out of the prompt. Check it again to bring it back.

## AI suggestions for related nodes

Yellow outlines highlight the two sections that may need attention. Open **Review suggestions** to see what triggered each suggestion, the original wording and the proposed replacement.

<p align="center"><img src="docs/images/v0.4.0/impact-en.png" width="620" alt="Proposed updates for the elapsed time and highlighted lyric after a seek while paused, both selected for review"></p>

**You choose which changes to keep.** Suggestions start unchecked. Select just the clock change or accept both. Discarding the suggestions preserves your seek bar edit. Adding a node can trigger a review too. AI can spot related branches without links or ask a clarifying question first.

## Prompt optimization

Select a node and choose **Polish & score** to work on a single section. For a complete draft, choose **Existing prompt → Polish prompt**. Try this meeting summary request.

> Summarize {{notes}} for the project team in at most 200 characters. Do not invent names or dates.

Which details should the summary cover? What if nobody assigned an owner? The revision asks for **decisions, tasks and owners** and marks missing details as “not mentioned.”

<p align="center"><img src="docs/images/v0.4.0/polish-en.png" width="545" alt="Meeting summary prompt with the original and revised text, a self-rating of 55 and 78, and the A/B test option"></p>

**55 → 78 is the model’s own rating of the prompts.** Use **A/B test** to see how the answers differ on the same notes. In this example the original kept the name of the person who proposed the launch date. The revision made it easier to find task owners. [See the two answers in Chinese](docs/images/v0.4.0/ab-zh.png).

> Captured in the Windows desktop build of promptree v0.4.0. The English demo replays translations of earlier DeepSeek responses with the original scores. The A/B screenshot replays the Chinese originals. Replay times do not reflect live API latency.

## Choose a starting point

| What you have | Where to start | What you get |
| --- | --- | --- |
| An idea | **New idea** → start manually or create a map with AI | Requirements, dependencies and acceptance criteria you can select individually |
| A draft | **Existing prompt** → split locally or analyze with AI | Sections you can score, revise and rearrange |
| A codebase | **Existing project** → map a folder, choose a feature and describe a change | A prompt with relative paths, current behavior and acceptance checks. Source access is read-only |

Open **Preview**, fill in `{{variables}}` and copy the prompt into any AI tool. Export Markdown for text or JSON for the map and links.

## Usage and development

Manual mapping, editing and copying work offline. To enable AI, configure a streaming OpenAI Chat Completions or Anthropic Messages compatible endpoint under **Settings → Model API**. Choose a model that can return JSON. **Auto check makes additional API calls that may incur charges.**

<details>
<summary>Editing, links and keyboard shortcuts</summary>

Drag nodes to change their parent and use the arrows to reorder siblings. Press **Ctrl / ⌘ + F** to find a node. The [favorites and sync example](docs/examples/player-en.json) includes a locked branch and a dependency.

1. Start with a music player and leave the platform and music source undecided. **Questions** takes you to a node with an open decision. Choose an option, type an answer, skip it or ask for a recommendation. Initial generation can include up to three questions.
2. Click the seek control and ask for a testable requirement. The local input can revise the selected fragment or add direct children. **Polish & score** opens a detailed editor.
3. Select **Link** or hold **Shift** while dragging to another node. Use data flow for playback position driving lyric highlighting, dependency for prerequisites, sync for coordinated behavior and conflict for incompatible choices. Follow links from the card. Switch between map and tree without changing the output order.
4. Use the bottom input for changes across branches. Review suggestions individually, protect branches with a lock and undo with **Ctrl / ⌘ + Z**. Project nodes keep their source-aware editor.

</details>

<details>
<summary>When AI checks run and what they send</summary>

**Auto check** is selected by default for new AI-generated idea maps. For existing sessions, manual maps, rewrites and projects, enable it on the canvas. After adding or editing a node, the model checks related requirements and can suggest links to previously unconnected branches. For ambiguous requests, the model can ask a question first. Accept it to choose an answer on the node card and check its impact. **Review suggestions** shows the reason for each edit or link. All impact proposals start unchecked. Discarding or undoing the suggestions preserves your original change. Accepting them does not start another check.

Each check makes an extra API call. Rapid edits are grouped. Only selected, unprotected fragments, relevant links and the previous text of the change are sent for this check. Long maps prioritize linked and downstream nodes. Changing model destinations disables automatic checks. For one-off reviews use **Check related nodes with AI** on a node card.

Local suggestions send the node, ancestor path, direct children, linked neighbors and relations within this group. Global suggestions send the entire map, including unchecked and locked sections. A lock protects content from editing. It may still be sent as context.

</details>

<details>
<summary>Batch optimization, five scoring criteria and A/B tests</summary>

Existing prompts default to **Polish**, which clarifies the expected answer and how to check it. You can also choose structured, concise, clarification, system or user prompts. Supply optional instructions. Score the current text or request a revision. Compare the diff, accept or discard each suggestion and use feedback to refine it again. Whole-prompt edits retain previous versions. Editing the tree returns the preview to the selected content.

Batch actions send one API request per selected, editable section, including nested sections. Project batches include authored change prompts only. Stop a batch at any time. Review the lowest scoring sections first.

The model awards 0–20 points each for intent, context, constraints, output and verification. The client validates the marks and sums them. Optimization returns both assessments in the same request. **Score separately** sends two additional requests without previous feedback, the other draft or section context. During section editing and scoring, up to 4,000 characters from the other selected editable sections provide context. Revisions cannot add or drop variables. Changes to common quantities, formats and prohibitions may require individual acceptance. These wording checks cannot detect every change in meaning. Scores are estimates. They do not measure downstream performance. The app reviews placeholders before filling their values.

**A/B testing**

Choose **A/B test** on a pending suggestion. Fill the shared test variables or append sample input. When revising a selected section of an existing prompt, both previews include the other selected sections. Check the previews before sending them to your model. **Run both** makes two separate calls with the same settings. Stop, retry a failed side, or copy either answer.

Scores describe the prompts. Editable local checks count non-whitespace characters and nonempty lines and can validate strict JSON. Check facts and tone yourself. **Keep original** discards this suggestion. **Accept revision** saves the revised template. Closing clears the sample and answers without saving them in the session.

</details>

<details>
<summary>Project access, storage and privacy</summary>

The app stores settings and sessions locally. Backups exclude model credentials but can contain project paths and prompt content.

- **Map locally** extracts files, symbols and imports offline. The desktop app watches for changes. **Infer with AI** sends only checked excerpts and relative paths for a one-time snapshot.
- The optional desktop **Live API map** sends excerpts of all scanned source files, independent of the file selection. Later updates include changed and related excerpts, paths and feature summaries. Pause sync to avoid further calls. Changing models or endpoints requires confirmation before resuming.
- Drafting a change prompt for a connected feature sends the request, feature context and linked source excerpts. Only connect projects you can share. Desktop scanning is limited to 350 files, 10 directory levels and the first 80 KiB per file. Verify the model's inferences against the source.

</details>

<details>
<summary>Run locally, test and package</summary>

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

</details>

---

Optimization and review workflows are independently implemented, inspired by [Prompt Optimizer](https://github.com/linshenkx/prompt-optimizer). [MIT license](LICENSE).
