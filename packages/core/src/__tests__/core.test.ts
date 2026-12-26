import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPromptVariables,
  assemblePromptFromTree,
  calculateSavings,
  CHILDREN_JSON_DELIMITER,
  computeLineDiff,
  countCheckedNodes,
  estimateTokens,
  extractJsonObject,
  extractPromptVariables,
  formatExportPrompt,
  parseNodeExpandOutput,
  parsePartialTreeNodes,
  parseTreeDecomposeOutput,
  serializeTreeToOutline,
  THINKING_DELIMITER,
  TREE_JSON_DELIMITER,
} from '../index.js';

test('extractJsonObject handles think tags, fences, and trailing commas', () => {
  const raw = `<think>analyze</think>\n\`\`\`json\n{"nodes": [{"label": "A",}],}\n\`\`\``;
  const parsed = extractJsonObject(raw);
  assert.ok(parsed);
  assert.ok(Array.isArray(parsed?.nodes));
});

test('parseTreeDecomposeOutput extracts thinking and nested FeatureNode tree', () => {
  const raw = `${THINKING_DELIMITER}
从音源、播控和界面三个维度拆解。
${TREE_JSON_DELIMITER}
{
  "nodes": [
    {
      "label": "音频内核",
      "checked": true,
      "children": [
        { "label": "本地 MP3/FLAC", "checked": true },
        { "label": "均衡器 EQ", "checked": false }
      ]
    }
  ]
}`;
  const res = parseTreeDecomposeOutput(raw);
  assert.ok(res.thinking.includes('三个维度'));
  assert.equal(res.nodes.length, 1);
  assert.equal(res.nodes[0].children.length, 2);
  assert.equal(res.nodes[0].children[1].checked, false);

  const counts = countCheckedNodes(res.nodes);
  assert.deepEqual(counts, { checked: 2, total: 3 });

  const checkedOnly = serializeTreeToOutline(res.nodes, { onlyChecked: true });
  assert.ok(checkedOnly.includes('本地 MP3/FLAC'));
  assert.ok(!checkedOnly.includes('均衡器 EQ'));
});

test('parseNodeExpandOutput parses deep-dive children cleanly', () => {
  const raw = `${THINKING_DELIMITER}
歌词需要考虑滚动冲突与双语解析。
${CHILDREN_JSON_DELIMITER}
{
  "children": [
    { "label": "双语 LRC 解析", "checked": true },
    { "label": "手动滚动暂停跟踪", "checked": true }
  ]
}`;
  const res = parseNodeExpandOutput(raw);
  assert.equal(res.children.length, 2);
  assert.ok(res.thinking.includes('滚动冲突'));
});

test('extractPromptVariables, applyPromptVariables and formatExportPrompt work cleanly', () => {
  const tpl = '为 {{项目名}} 实现 {{模块}}，再次强调 {{项目名}} 的约束。';
  assert.deepEqual(extractPromptVariables(tpl), ['项目名', '模块']);
  assert.equal(
    applyPromptVariables(tpl, { 项目名: 'Promptree', 模块: '权限系统' }),
    '为 Promptree 实现 权限系统，再次强调 Promptree 的约束。'
  );
  assert.equal(
    applyPromptVariables(tpl, { 项目名: 'Promptree' }),
    '为 Promptree 实现 {{模块}}，再次强调 Promptree 的约束。'
  );

  const mdc = formatExportPrompt({
    format: 'cursor-mdc',
    title: '音乐播放器',
    rawInput: '做一个音乐播放器',
    finalPrompt: '# 规格\n内容',
    tree: [],
    relations: [],
  });
  assert.ok(mdc.filename.endsWith('.mdc'));
  assert.ok(mdc.content.includes('alwaysApply: false'));

  const jsonOut = formatExportPrompt({
    format: 'json',
    title: '音乐播放器',
    rawInput: '做一个音乐播放器',
    finalPrompt: '# 规格',
    tree: [],
    relations: [],
  });
  assert.equal(JSON.parse(jsonOut.content).schema, 'promptree/v1');
});

test('parsePartialTreeNodes incrementally extracts nodes mid-stream', () => {
  const partial = `${THINKING_DELIMITER}
正在思考...
${TREE_JSON_DELIMITER}
{
  "nodes": [
    {
      "label": "模块A",
      "prompt": "实现模块A",
      "checked": true,
      "children": [
        { "label": "子项A1", "prompt": "实现A1", "checked": true }
      ]
    },
    {
      "label": "模块B",
      "prompt": "还在生成中`;
  const nodes = parsePartialTreeNodes(partial);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].label, '模块A');
  assert.equal(nodes[0].children.length, 1);

  const assembled = assemblePromptFromTree({ rawInput: '测试任务', nodes });
  assert.ok(assembled.includes('模块A'));
  assert.ok(assembled.includes('实现A1'));
});

test('parseTreeDecomposeOutput resolves cross-node relations by label', () => {
  const raw = `${THINKING_DELIMITER}
按核心模块与跨分支关系拆解。
${TREE_JSON_DELIMITER}
{
  "nodes": [
    {
      "label": "音频内核",
      "prompt": "底层音频播放",
      "checked": true,
      "children": [
        { "label": "播放与进度条", "prompt": "播控与seek", "checked": true }
      ]
    },
    {
      "label": "歌词系统",
      "prompt": "同步滚动歌词",
      "checked": true,
      "children": []
    }
  ],
  "relations": [
    { "from": "歌词系统", "to": "播放与进度条", "type": "depends", "label": "同步时间轴" }
  ]
}`;
  const res = parseTreeDecomposeOutput(raw);
  assert.equal(res.relations.length, 1);
  assert.equal(res.relations[0].type, 'depends');
  assert.equal(res.relations[0].label, '同步时间轴');

  const assembled = assemblePromptFromTree({
    rawInput: '做音乐播放器',
    nodes: res.nodes,
    relations: res.relations,
  });
  assert.ok(assembled.includes('模块间关系与协作约束'));
  assert.ok(assembled.includes('同步时间轴'));
});

test('computeLineDiff produces accurate added/removed/equal counts', () => {
  const diff = computeLineDiff('第一行\n旧第二行\n第三行', '第一行\n新第二行\n第三行\n第四行');
  assert.equal(diff.unchanged, 2);
  assert.equal(diff.removed, 1);
  assert.equal(diff.added, 2);
  assert.ok(diff.lines.some((l) => l.type === 'remove' && l.text === '旧第二行'));
  assert.ok(diff.lines.some((l) => l.type === 'add' && l.text === '第四行'));
});

test('cost comparison uses equal token counts unless a measured baseline is supplied', () => {
  assert.ok(estimateTokens('帮我做一个音乐播放器') > 4);
  const s = calculateSavings({
    cheapInputTokens: 3000,
    cheapOutputTokens: 1200,
    cheapModel: { inputPricePer1M: 0.27, outputPricePer1M: 1.1 },
    expensiveModel: { inputPricePer1M: 3.0, outputPricePer1M: 15.0 },
  });
  assert.equal(s.hypotheticalExpensiveCostUsd, 0.027);
  const model = { inputPricePer1M: 1, outputPricePer1M: 2 };
  const usage = { cheapInputTokens: 1, cheapOutputTokens: 2, cheapModel: model, expensiveModel: model };
  assert.equal(calculateSavings(usage).savedPercent, 0);
  assert.equal(calculateSavings({ ...usage, baselineUsage: {inputTokens: 2, outputTokens: 4} }).savedPercent, 50);
});
