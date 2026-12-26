import test from 'node:test';
import assert from 'node:assert/strict';
import {
  effectivePrompt,
  optimizationMessages,
  parseOptimization,
  previewPrompt,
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
