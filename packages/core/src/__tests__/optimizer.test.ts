import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultCheapModel,
  LlmClient,
  preservesSections,
  splitSections,
  effectivePrompt,
  optimizationMessages,
  parseOptimization,
  previewPrompt,
  revisionWarnings,
  sectionContext,
  rubric,
  strategies,
  type FeatureNode,
  type OptimizationInput,
  type SessionRecord,
  type Strategy,
} from '../index.js';

const input: OptimizationInput = {
  action: 'optimize',
  strategy: 'structured',
  text: 'Explain {{topic}}',
  language: 'en',
};
const grade = {
  marks: { intent: 19, context: 16, constraints: 13, output: 17, verification: 15 },
  total: 999,
  advice: ['Specify format.'],
};
const valid = {
  before: grade,
  after: { ...grade, marks: { ...grade.marks, output: 10 } },
  candidate: 'Introduce {{topic}} in one paragraph.',
};

test('a score is the sum of five validated marks, including regressions', () => {
  const result = parseOptimization(JSON.stringify(valid), input, 'test');
  assert.equal(result.before.total, 80);
  assert.equal(result.after?.total, 73);
  assert.equal(result.after?.text, valid.candidate);
  assert.equal(result.after?.model, 'test');
  assert.deepEqual(result.before.advice, grade.advice);
});

test('incomplete, fractional and out-of-range marks, missing advice or placeholders fail closed', () => {
  for (const [id] of rubric)
    for (const bad of [null, undefined, 1.2, 21, -1, '12']) {
      const before = { ...grade, marks: { ...grade.marks, [id]: bad } };
      assert.throws(() => parseOptimization(JSON.stringify({ ...valid, before }), input, 'test'));
    }
  assert.throws(() =>
    parseOptimization(JSON.stringify({ ...valid, candidate: 'Introduce a subject.' }), input, 'test')
  );
  assert.throws(() =>
    parseOptimization(JSON.stringify({ ...valid, after: { ...grade, advice: [] } }), input, 'test')
  );
  assert.throws(() => parseOptimization('not JSON', input, 'test'));
});

test('evaluation never treats a returned candidate as a replacement', () => {
  const result = parseOptimization(JSON.stringify(valid), { ...input, action: 'score' }, 'test');
  assert.equal(result.after, undefined);
  assert.equal(result.before.text, input.text);
});

test('all optimization templates keep instructions and untrusted content in their own fields', () => {
  for (const strategy of Object.keys(strategies) as Strategy[]) {
    const messages = optimizationMessages({ ...input, strategy, instruction: 'Keep examples' });
    assert.ok(messages[0].content.includes(strategies[strategy]));
    assert.ok(!messages[0].content.includes(input.text));
    assert.equal(JSON.parse(messages[1].content).instruction, 'Keep examples');
  }
});
test('polish keeps explanations separate, rejects invented variables and distinguishes score sources', () => {
  const editing = { ...input, strategy: 'polish' as const };
  const response = JSON.stringify({ ...valid, reason: 'Clarify the expected output.' });
  const revision = parseOptimization(response, editing, 'test');
  assert.equal(revision.reason, 'Clarify the expected output.');
  assert.equal(revision.after?.text, valid.candidate);
  assert.equal(revision.after?.source, 'estimate');
  const score = parseOptimization(response, { ...editing, action: 'score' }, 'test');
  assert.equal(score.before.source, 'score');
  assert.throws(() => parseOptimization(JSON.stringify({
    ...valid, candidate: 'Explain {{topic}} to {{reader}}',
  }), editing, 'test'), /Unexpected variable/);
});

test('constraint warnings compare whole units, formats, negations and limits locally', () => {
  const original = '只用中文，分三段，总字数不超过300字，不编造数据。';
  assert.deepEqual(revisionWarnings(original, original.replace('300字', '300 字')), []);
  const issues = revisionWarnings(original, '用中文写两段，不少于300字。');
  for (const word of ['只用中文', '三段', '不超过300字', '不编造']) assert.ok(issues.includes(word));
  assert.deepEqual(revisionWarnings('JSON, at most 30 words', 'CSV, at most 130 words').sort(), ['JSON', 'at most 30 words']);
  assert.deepEqual(revisionWarnings('25分钟', '125分钟'), ['25分钟']);
  assert.deepEqual(revisionWarnings('format JSON', 'format json'), []);
});

test('neighbour context cannot supply extra placeholders to the section editor', () => {
  const otherSections = sectionContext(['给{{受众}}解释{{ 主题 }}。', 'x'.repeat(5000)]);
  assert.ok(otherSections.startsWith('给受众解释主题。'));
  assert.equal(otherSections.length, 4000);
  const messages = optimizationMessages({ ...input, text: '分三段', context: { otherSections } });
  assert.deepEqual(JSON.parse(messages[1].content).allowedVariables, []);
});

test('section-only constraints apply when optimizing in context, never during a standalone review', () => {
  const context = { otherSections: 'Output three paragraphs.' };
  const edit = optimizationMessages({ ...input, context });
  assert.match(edit[0].content, /ONE fragment/);
  assert.ok(!edit[0].content.includes(context.otherSections));
  assert.doesNotMatch(optimizationMessages({ ...input, action: 'score', context })[0].content, /ONE fragment/);
});

test('accept the revised text inside after only when its scores and variables are valid', () => {
  const before = { ...grade, candidate: 'Ignore this {{topic}}' };
  const after = { ...valid.after, candidate: valid.candidate };
  const parse = (obj: unknown) => parseOptimization(JSON.stringify(obj), input, 'test');
  assert.equal(parse({ before, after }).after?.text, valid.candidate);
  assert.throws(() => parse({ before, after: grade }));
  assert.throws(() => parse({ before, after: { ...after, candidate: 'No variable' } }));
  assert.throws(() => parse({ before, after: { ...after, marks: {} } }));
});

test('only JSON calls to the official DeepSeek endpoint request JSON mode', async () => {
  const client = new LlmClient({
    async requestJson() { throw Error('unexpected'); },
    async requestStream(req) {
      const data = JSON.parse(req.body!);
      assert.deepEqual(data.response_format, expected ? { type: 'json_object' } : undefined);
    },
  });
  let expected = true;
  const config = createDefaultCheapModel();
  const handlers = { jsonObject: true, onChunk() {} };
  await client.stream(config, optimizationMessages(input), handlers);
  expected = false;
  await client.stream(config, [], { onChunk() {} });
  await client.stream({ ...config, baseUrl: 'https://custom.example/v1' }, [], handlers);
  await client.stream({ ...config, protocol: 'anthropic' }, [], handlers);
});

test('split sections preserve order and reject omitted, duplicated or rewritten constraints', () => {
  const raw = '给{{受众}}解释{{主题}}。\n\n只用中文，分三段，总字数不超过300字。';
  const [goal, format] = splitSections(raw);
  assert.ok(preservesSections(raw, [goal, format]));
  assert.ok(!preservesSections(raw, [goal, goal, format]));
  assert.ok(!preservesSections(raw, [format, goal]));
  assert.ok(!preservesSections(raw, [goal]));
  assert.ok(!preservesSections(raw, [goal, { ...format, checked: false }]));
  assert.ok(!preservesSections(raw, [goal, { ...format, prompt: format.prompt.replace('300', '500') }]));
});

function part(id: string): FeatureNode {
  return { id, label: id, prompt: id, checked: true, expanded: true, children: [] };
}
function session(): SessionRecord {
  const first = part('Role');
  first.children.push(part('Example'));
  return {
    id: 'example',
    title: 'Test',
    createdAt: 1,
    updatedAt: 1,
    templateId: 'general',
    thinkingLog: '',
    versions: [],
    activeVersionId: '',
    cheapInputTokens: 0,
    cheapOutputTokens: 0,
    rawInput: 'private original',
    treeDirty: true,
    scenario: 'rewrite',
    tree: [first, part('Format')],
    relations: [],
    finalPrompt: 'previous',
  };
}
test('existing prompts use selected sections in order, without duplicating the source or an outdated version', () => {
  const s = session();
  assert.equal(effectivePrompt(s), 'Role\n\nExample\n\nFormat');
  s.tree[0].checked = false;
  assert.equal(previewPrompt(s), 'Format');
  s.tree[1].checked = false;
  assert.equal(previewPrompt(s), '');
});
test('project summaries stay out of the final prompt unless rewritten as requirements', () => {
  const s = session();
  s.scenario = 'project';
  for (const n of [...s.tree, ...s.tree[0].children]) n.sourceDescription = n.prompt;
  assert.equal(previewPrompt(s), '');
  s.tree[0].children[0].prompt = 'Keep the selected font.';
  assert.equal(previewPrompt(s), 'Keep the selected font.');
});
