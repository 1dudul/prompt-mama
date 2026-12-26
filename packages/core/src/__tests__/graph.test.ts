import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allNodes, assemblePromptFromTree, impactOf, parseTreeDecomposeOutput, protectedPath,
  readyTasks, reconcileTree, recordEvent, setChecked, validateTree,
  type FeatureNode, type NodeRelation,
} from '../index.js';

function node(id: string, props: Partial<FeatureNode> = {}): FeatureNode {
  return { id, label: id, checked: true, expanded: true, children: [], prompt: 'Build ' + id, ...props };
}
function link(fromId: string, toId: string, type = 'depends'): NodeRelation {
  return {id: fromId + '-' + toId, fromId, toId, type};
}

test('excluded and undecided decisions survive bulk selection and never appear as work', () => {
  const locked = node('engine', {decision: 'locked', children: [node('seek')]});
  const excluded = node('sync', {decision: 'excluded', checked: false});
  const maybe = node('lyrics', {decision: 'undecided', checked: false});
  const tree = [node('player', {children: [locked, excluded, maybe, node('list')]})];
  assert.equal(setChecked(tree, 'player', false), false);
  assert.equal(protectedPath(tree, 'seek'), true);
  assert.equal(setChecked(tree, 'seek', false), false);
  assert.equal(setChecked(tree, 'player', true), true);
  assert.deepEqual(allNodes(tree).filter(n => n.checked).map(n => n.id), ['player','engine','seek','list']);
  const result = assemblePromptFromTree({nodes: tree, rawInput: 'player'});
  assert.match(result, /明确排除.*sync/);
  assert.match(result, /尚待用户确认.*lyrics/);
  assert.doesNotMatch(result, /Build (sync|lyrics)/);
});

test('invalid choices are surfaced in assembled specs and blocked in the queue', () => {
  const nodes = [node('sync'), node('login', {checked:false}), node('radio'), node('offline')];
  const relations = [link('sync','login'), link('radio','offline','conflict')];
  assert.deepEqual(validateTree(nodes, relations).map(i => i.type), ['depends','conflict']);
  assert.equal(readyTasks(nodes, relations).length, 0);
  const text = assemblePromptFromTree({nodes, relations, rawInput:'player'});
  assert.match(text, /缺少依赖.*sync.*login/);
  assert.doesNotMatch(text, /Build login/);
  assert.match(text, /互斥.*radio.*offline/);
});

test('cycles terminate and do not block unrelated tasks; file reservations release on review', () => {
  const tree = [node('a'), node('b'), node('c', {files:['f']}), node('d', {status:'running', files:['f']})];
  const links = [link('a','b'),link('b','a')];
  assert.deepEqual(validateTree(tree, links).map(i => i.type), ['cycle','cycle']);
  assert.deepEqual(readyTasks(tree, links), []);
  tree[3].status = 'review';
  assert.deepEqual(readyTasks(tree, links).map(n => n.id), ['c']);
});

test('impact follows consumers, synchronization and parent integration, even with loops', () => {
  const tree = [node('shell',{children:[node('ui')]}),node('api'),node('state'),node('log'),node('other')];
  const links = [link('ui','api'),link('api','state','dataflow'),link('state','log','sync')];
  assert.deepEqual(impactOf(tree,links,'api').map(n => n.id), ['shell','ui','state','log']);
  assert.deepEqual(impactOf(tree,links,'ui').map(n => n.id), ['shell']);
});

test('queue respects branch prerequisites and waits for child acceptance before integration', () => {
  const tree = [node('app',{children:[node('panel')]}),node('store')];
  const links = [link('app','store')];
  const queue = () => readyTasks(tree, links).map(n => n.id);
  assert.deepEqual(queue(), ['store']);
  tree[1].status = 'accepted';
  assert.deepEqual(queue(), ['panel']);
  tree[0].children[0].status = 'accepted';
  assert.deepEqual(queue(), ['app']);
});

test('refinement preserves protected subtrees, IDs, file history and relation endpoints', () => {
  const locked = node('api',{decision:'locked', children:[node('v1')]});
  const excluded = node('login',{decision:'excluded', checked:false});
  const original = node('ui',{files:['ui.ts'], criteria:['A'], status:'accepted'});
  recordEvent(original, 'user', 'first');
  const proposed = parseTreeDecomposeOutput(JSON.stringify({nodes:[
    {label:'api',prompt:'changed',checked:false}, {label:'ui',prompt:'redesign',criteria:['B']},
    {label:'new', criteria:['C'], children:[{label:'login'}]},
  ], relations:[{from:'new', to:'ui',type:'dataflow'}]}));
  const result = reconcileTree([locked,excluded,original],[link('ui','api')],proposed);
  assert.deepEqual(result.nodes[0], locked);
  assert.equal(allNodes(result.nodes).filter(n => n.label === 'login').length,1);
  assert.equal(result.nodes[1].originalPrompt, original.prompt);
  assert.equal(result.nodes[1].status,'todo');
  assert.equal(result.nodes[1].history?.length,2);
  assert.deepEqual(result.nodes[1].criteria,['A']);
  assert.deepEqual(result.nodes[2].criteria,['C']);
  assert.deepEqual(result.relations.map(r => r.toId), ['ui','api']);
  assert.deepEqual(result.nodes.at(-1), excluded);
});

test('empty selections do not revert to an executable raw goal', () => {
  const text = assemblePromptFromTree({rawInput:'erase goal', nodes:[node('x',{checked:false})]});
  assert.doesNotMatch(text,/erase goal/);
  assert.match(text,/请勿执行/);
});
