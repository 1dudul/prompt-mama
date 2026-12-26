import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allNodes,
  applyMapChanges,
  impactContext,
  impactMessages,
  parseImpacts,
  mapMessages,
  normalizeRelations,
  reconcileTree,
  parseMapChanges,
  parseTreeDecomposeOutput,
  previewPrompt,
  type SessionRecord,
} from '../index.js';
function sample() {
  const { nodes, relations } = parseTreeDecomposeOutput(
    JSON.stringify({
      nodes: [
        { id: 'p', label: 'Player', children: [{ id: 'play', label: 'Play', prompt: 'Use {{name}}' }] },
        { id: 'q', label: 'Display', children: [{ id: 'line', label: 'Lyrics' }] },
        { id: 'x', label: 'Unrelated', prompt: 'Do not send this' },
      ],
      relations: [{ fromId: 'line', toId: 'play', type: 'sync' }],
    })
  );
  return { tree: nodes, relations, rawInput: 'music', scenario: 'idea' } as SessionRecord;
}
test('cross-branch links survive a scoped edit, which only receives relevant context', () => {
  const s = sample();
  const data = JSON.parse(mapMessages(s, 'clarify', 'play', true)[1].content);
  assert.deepEqual(
    data.nodes.map((n: { id: string }) => n.id),
    ['p', 'play', 'line']
  );
  const changes = parseMapChanges(
    JSON.stringify({
      changes: [
        { kind: 'edit', id: 'play', prompt: 'Keep {{name}}' },
        { kind: 'edit', id: 'line', prompt: 'should not be changed' },
        { kind: 'add', id: 'play', label: 'Seek', prompt: 'Jump' },
        { kind: 'omit', id: 'play' },
      ],
    }),
    s,
    'play'
  );
  assert.equal(changes.length, 2);
  assert.equal(s.tree[0].children[0].prompt, 'Use {{name}}');
  applyMapChanges(s, changes.slice(0, 1));
  assert.match(previewPrompt(s), /Keep \{\{name\}\}/);
  assert.equal(allNodes(s.tree).length, 5);
  assert.equal(s.relations[0].fromId, 'line');
});
test('global patches ignore invented nodes, dropped variables and protected descendants', () => {
  const s = sample();
  s.tree[1].children[0].decision = 'locked';
  const changes = parseMapChanges(
    JSON.stringify({
      changes: [
        { kind: 'edit', id: 'bad', prompt: 'x' },
        { kind: 'edit', id: 'play', prompt: 'lost variable' },
        { kind: 'omit', id: 'q' },
        { kind: 'add', id: 'line', label: 'x', prompt: 'x' },
        { kind: 'link', id: 'p', to: 'bad', type: 'depends' },
        { kind: 'omit', id: 'x' },
        { kind: 'link', id: 'play', to: 'q', type: 'dataflow' },
      ],
    }),
    s,
    null
  );
  assert.deepEqual(
    changes.map((c) => c.kind),
    ['omit', 'link']
  );
  applyMapChanges(s, changes);
  assert.equal(s.tree[2].checked, false);
  assert.equal(s.tree[1].checked, true);
  assert.equal(s.relations.length, 2);
});
test('questions are limited, never pre-answered and are not exported as requirements', () => {
  const { nodes } = parseTreeDecomposeOutput(
    JSON.stringify({
      nodes: Array.from({ length: 5 }, (_, i) => ({
        label: 'Node' + i,
        clarification: {
          question: 'Choose?',
          options: ['a', 'a', false, 'b'],
          status: 'answered',
          answer: 'a',
        },
      })),
    })
  );
  assert.equal(nodes.filter((n) => n.clarification).length, 3);
  assert.deepEqual(nodes[0].clarification, {
    question: 'Choose?',
    options: ['a', 'b'],
    multiple: false,
    status: 'pending',
  });
  assert.doesNotMatch(
    previewPrompt({ tree: nodes, relations: [], rawInput: 'app' } as unknown as SessionRecord),
    /Choose/
  );
  nodes[1].label = nodes[0].label;
  assert.equal(normalizeRelations([{ from: 'Node0', to: 'Node2' }], nodes).length, 0);
});

test('symmetric links deduplicate, while reverse data flows remain distinct', () => {
  const s = sample();
  const changes = parseMapChanges(
    JSON.stringify({
      changes: ['sync', 'dataflow', 'dataflow'].map((type, i) => ({
        kind: 'link',
        id: i === 2 ? 'line' : 'play',
        to: i === 2 ? 'play' : 'line',
        type,
      })),
    }),
    s,
    null
  );
  assert.equal(changes.length, 2);
  applyMapChanges(s, changes);
  assert.equal(s.relations.length, 3);
});

test('model ids cannot collide with the center or silently rewire an ambiguous link', () => {
  const result = parseTreeDecomposeOutput(
    JSON.stringify({
      nodes: [
        { id: '__root__', label: 'First' },
        { id: 'b', label: 'Second' },
        { id: 'b', label: 'Third' },
      ],
      relations: [{ fromId: 'b', to: 'First', type: 'sync' }],
    })
  );
  assert.equal(new Set(result.nodes.map((n) => n.id)).size, 3);
  assert.ok(result.nodes.every((n) => n.id !== '__root__'));
  assert.equal(result.relations.length, 0);
});

test('a recommended choice requires approval and remains on the matching node after rebuilding', () => {
  const s = sample();
  const node = s.tree[0].children[0];
  node.clarification = {
    question: 'Platform?',
    options: ['Web', 'Desktop'],
    status: 'pending',
    multiple: false,
  };
  const changes = parseMapChanges(
    JSON.stringify({
      changes: [
        { kind: 'answer', id: 'play', answer: 'Mobile', prompt: 'Mobile {{name}}' },
        { kind: 'answer', id: 'play', answer: 'Web', prompt: 'Web {{name}}' },
      ],
    }),
    s,
    'play',
    true
  );
  assert.equal(node.clarification.status, 'pending');
  applyMapChanges(s, changes);
  assert.equal(node.clarification.answer, 'Web');
  assert.match(previewPrompt(s), /Web/);
  const result = reconcileTree(
    s.tree,
    s.relations,
    parseTreeDecomposeOutput(
      JSON.stringify({
        nodes: [
          { label: 'Player', children: [{ label: 'Play', prompt: 'New' }] },
          { label: 'Display', children: [{ label: 'Lyrics' }] },
        ],
      })
    )
  );
  assert.equal(result.nodes[0].children[0].prompt, 'Web {{name}}');
  assert.deepEqual(result.relations, s.relations);
});

test('impact review prioritizes connected nodes, includes unrelated candidates but excludes unchecked and locked text', () => {
  const s = sample();
  s.tree[2].checked = false;
  s.tree.push({
    ...s.tree[2],
    checked: true,
    label: 'Private',
    id: 'z',
    decision: 'locked',
    prompt: 'Hidden content',
  });
  const context = impactContext(s, [{ id: 'play', before: { label: 'Play', prompt: 'Old {{name}}' } }])!;
  assert.equal(context.nodes[1].id, 'line');
  assert.equal(context.nodes[1].role, 'linked');
  assert.equal(context.sources[0].kind, 'edit');
  const serialized = impactMessages(context, true)[1].content;
  assert.match(serialized, /Old/);
  assert.doesNotMatch(serialized, /Do not send|Hidden content|Private/);
  assert.equal(impactContext(s, [{ id: 'z' }]), undefined);
});

test('an unlinked addition can trigger independent suggested links and edits without changing the source', () => {
  const s = sample();
  const ctx = impactContext(s, [{ id: 'x' }])!;
  assert.equal(ctx.sources[0].kind, 'add');
  const proposal = {
    kind: 'edit',
    sourceId: 'x',
    id: 'play',
    prompt: 'Jump {{name}}',
    reason: 'Seek affects playback',
  };
  const link = { kind: 'link', sourceId: 'x', id: 'line', to: 'x', type: 'dataflow', reason: 'Supplies time' };
  const changes = parseImpacts(
    JSON.stringify({
      changes: [
        proposal,
        link,
        { ...link, id: 'p', to: 'line' },
        { ...proposal, id: 'x' },
        { ...proposal, id: 'line', prompt: 'new {{var}}' },
        { ...proposal, id: 'q', reason: '' },
        { ...proposal, id: 'p', sourceId: 'bad' },
        { kind: 'omit', id: 'q', reason: 'No', sourceId: 'x' },
      ],
    }),
    s,
    ctx
  );
  assert.deepEqual(
    changes.map((x) => x.change.kind),
    ['edit', 'link']
  );
  assert.equal(s.relations.length, 1);
  applyMapChanges(s, [changes[1].change]);
  assert.equal(s.relations.length, 2);
  assert.equal(s.tree[0].children[0].prompt, 'Use {{name}}');
  assert.equal(s.tree[2].prompt, 'Do not send this');
});

test('impact review skips omitted context, invalid links, lost variables and edits to a confirmed choice', () => {
  const s = sample();
  s.tree[2].prompt = 'x'.repeat(30000);
  s.tree[1].clarification = {
    status: 'answered',
    answer: 'Desktop',
    question: 'Platform?',
    multiple: false,
    options: ['Desktop'],
  };
  const ctx = impactContext(s, [{ id: 'line', manual: true }])!;
  assert.equal(ctx.omitted, 1);
  const edit = { kind: 'edit', sourceId: 'line', id: 'play', reason: 'Why', prompt: 'No variables' };
  const link = { kind: 'link', sourceId: 'line', id: 'line', to: 'q', type: 'depends', reason: 'Why' };
  assert.deepEqual(
    parseImpacts(
      JSON.stringify({
        changes: [
          edit,
          { ...edit, id: 'q' },
          { ...edit, id: 'x' },
          link,
          { ...link, to: 'play', type: 'sync' },
        ],
      }),
      s,
      ctx
    ),
    []
  );
  assert.throws(() => parseImpacts('invalid', s, ctx));
  assert.deepEqual(parseImpacts('{"changes":[]}', s, ctx), []);
});

test('a clarification supersedes guessed edits or links only for the ambiguous source', () => {
  const s = sample();
  const ctx = impactContext(s, [{ id: 'x' }, { id: 'p' }])!;
  const question = {
    kind: 'question',
    id: 'x',
    sourceId: 'x',
    reason: 'Timing differs',
    clarification: { question: 'When?', options: ['Now', 'Later'] },
  };
  const edit = { kind: 'edit', id: 'line', sourceId: 'x', reason: 'Jump', prompt: 'Changed' };
  const link = { kind: 'link', id: 'x', sourceId: 'x', to: 'line', type: 'dataflow', reason: 'Position' };
  const safe = parseImpacts(
    JSON.stringify({ changes: [edit, link, question, { ...edit, sourceId: 'p', prompt: 'Safe' }] }),
    s,
    ctx
  );
  assert.deepEqual(
    safe.map((i) => i.change.kind),
    ['question', 'edit']
  );
  applyMapChanges(
    s,
    safe.map((i) => i.change)
  );
  assert.equal(s.tree[1].children[0].prompt, 'Safe');
  assert.equal(s.tree[2].clarification?.status, 'pending');
  assert.equal(s.tree[2].prompt, 'Do not send this');
  const answered = impactContext(s, [{ id: 'x', before: { label: 'Unrelated', prompt: 'Do not send this' } }])!;
  const source = answered.nodes.find((n) => n.id === 'x')!;
  assert.doesNotMatch(impactMessages(answered, true)[0].content, /follow-up to a clarification/);
  source.confirmed = 'Pause takes priority over advance';
  assert.equal(JSON.parse(impactMessages(answered, true)[1].content).priorityCases[0].mustNotRun, 'advance');
  source.confirmed = '停止优先于自动续播。';
  assert.equal(JSON.parse(impactMessages(answered, false)[1].content).priorityCases[0].mustRun, '停止');
  assert.match(impactMessages(answered, true)[0].content, /follow-up to a clarification/);
  assert.equal(parseImpacts(JSON.stringify({ changes: [question] }), s, ctx).length, 0);
});

test('impact review rejects circular dependencies even across proposals and malformed questions', () => {
  const s = sample();
  const ctx = impactContext(s, [{ id: 'x' }])!;
  const link = {
    kind: 'link',
    id: 'x',
    sourceId: 'x',
    to: 'line',
    type: 'depends',
    reason: 'Requires the lyrics',
  };
  const q = {
    kind: 'question',
    id: 'x',
    sourceId: 'x',
    reason: 'Test',
    clarification: { question: 'When?', options: ['A', 'A'] },
  };
  const rows = parseImpacts(JSON.stringify({ changes: [q, link, { ...link, id: 'line', to: 'x' }] }), s, ctx);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].change.kind, 'link');
});

test('separate impact response sections prioritize questions and keep edits independently selectable', () => {
  const s = sample();
  const ctx = impactContext(s, [{ id: 'x' }])!;
  const draft = {
    questions: [],
    edits: [{ sourceId: 'x', id: 'line', reason: 'Outdated line', prompt: 'Recalculate after seeking' }],
    links: [
      { sourceId: 'x', id: 'x', to: 'p', type: 'conflict', reason: 'Priority is not mutual exclusion' },
      ...['play', 'line', 'q'].map((to) => ({
        sourceId: 'x',
        id: 'x',
        to,
        type: 'dataflow',
        reason: 'Consumes event',
      })),
    ],
  };
  const proposed = parseImpacts(JSON.stringify(draft), s, ctx);
  assert.deepEqual(
    proposed.map((i) => i.change.kind),
    ['edit', 'link', 'link']
  );
  assert.equal(
    proposed.some((i) => i.change.kind === 'link' && i.change.type === 'conflict'),
    false
  );
  const questions = [
    { sourceId: 'x', question: 'At what time?', options: ['Before', 'After'], reason: 'Changes the event' },
  ];
  const paused = parseImpacts(JSON.stringify({ ...draft, questions }), s, ctx);
  assert.deepEqual(
    paused.map((i) => i.change.kind),
    ['question']
  );
  assert.deepEqual(parseImpacts(JSON.stringify({ questions: [], edits: [], links: [] }), s, ctx), []);
  assert.throws(() => parseImpacts(JSON.stringify({ edits: 'bad' }), s, ctx));
  const quote = (evidence: string) =>
    parseImpacts(JSON.stringify({ edits: [{ ...draft.edits[0], evidence }] }), s, ctx);
  assert.equal(quote('invented words').length, 0);
  assert.equal(quote('Do not send this')[0].evidence, 'Do not send this');
  assert.deepEqual(
    parseImpacts(
      JSON.stringify({ edits: [{ ...draft.edits[0], oldOutcome: 'Keep', newOutcome: 'keep' }] }),
      s,
      ctx
    ),
    []
  );
});
