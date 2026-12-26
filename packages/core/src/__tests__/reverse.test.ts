import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalProjectTree, buildProjectAnalysis, parseProjectAnalysis } from '../reverse.js';

const file = (path: string, content: string, included = false) => ({
  path, content, included, size: content.length,
});

test('local mapping links source modules, relative imports, aliases and Python symbols', () => {
  const project = buildLocalProjectTree([
    file('src/App.vue', "import './lib/save.js';\nimport '@/lib/save';\nimport 'external';"),
    file('src/lib/save.ts', 'export function save() { return "private literal"; }'),
    file('worker/run.py', 'from .task import run'),
    file('worker/task.py', 'def run(): pass'),
    file('README.md', 'Docs'),
    file('bundle.min.js', 'skip'),
  ], 'zh');
  const leaves = project.nodes.flatMap(n => n.children);
  assert.deepEqual(leaves.map(n => n.files?.[0]), ['src/App.vue', 'src/lib/save.ts', 'worker/run.py', 'worker/task.py']);
  assert.match(leaves[1].prompt, /符号 save/);
  assert.match(leaves[3].prompt, /符号 run/);
  assert.ok(!JSON.stringify(project).includes('private literal'));
  assert.deepEqual(project.relations.map(r => [r.fromId, r.toId, r.type]), [
    [leaves[0].id, leaves[1].id, 'depends'], [leaves[2].id, leaves[3].id, 'depends'],
  ]);
});

test('AI mapping uses only selected nonempty excerpts and enforces an overall text budget', () => {
  const files = Array.from({ length: 12 }, (_, i) => file(i + '.ts', 'x'.repeat(9000), true));
  files.push(file('private.ts', 'not for analysis'), file('empty.ts', ' ', true));
  const { paths, messages } = buildProjectAnalysis(files, 'en');
  assert.equal(paths.length, 12);
  assert.doesNotMatch(JSON.stringify(messages), /private.ts|not for analysis|empty.ts/);
  const excerpts = JSON.parse(messages[1].content) as Array<{ excerpt: string }>;
  assert.equal(excerpts.reduce((n, x) => n + x.excerpt.length, 0), 24000);
});

test('AI map rejects fabricated references and task state, preserves grounded features and relations', () => {
  const { nodes, relations } = parseProjectAnalysis(JSON.stringify({
    nodes: [
      { label: 'App', children: [
        { label: 'Editor', files: ['edit.ts', '../outside.ts'], status: 'accepted', id: 'fake', criteria: ['Saves'] },
        { label: 'Cloud', files: ['unknown.ts'] },
      ] },
      { label: 'Storage', files: ['store.ts'] },
    ],
    relations: [{ from: 'Editor', to: 'Storage', type: 'depends' }, { from: 'Cloud', to: 'Storage', type: 'sync' }],
  }), ['edit.ts', 'store.ts']);
  assert.equal(nodes[0].children.length, 1);
  const editor = nodes[0].children[0];
  assert.deepEqual(editor.files, ['edit.ts']);
  assert.deepEqual(editor.criteria, ['Saves']);
  assert.equal(editor.status, undefined);
  assert.notEqual(editor.id, 'fake');
  assert.equal(relations.length, 1);
  assert.equal(relations[0].fromId, editor.id);
  assert.equal(relations[0].toId, nodes[1].id);
  assert.deepEqual(parseProjectAnalysis('invalid output', ['edit.ts']), { nodes: [], relations: [] });
});
