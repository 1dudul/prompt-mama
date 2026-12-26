import test from 'node:test';
import assert from 'node:assert/strict';
import { allNodes, applyFeaturePatch, buildLocalProjectTree, compareSources, editRequest, initializeSource,
  mergeLocalMap, parseProjectAnalysis, sourceContext, type SessionRecord } from '../index.js';

function fixture() {
  const { nodes } = parseProjectAnalysis(JSON.stringify({nodes:[
    {label:'Settings',children:[{label:'Theme',prompt:'Day mode',files:['theme.ts','layout.ts']}]},
    {label:'Backup',files:['backup.ts']},
  ]}),['theme.ts','layout.ts','backup.ts']);
  initializeSource(nodes);
  const [parent,node,other] = allNodes(nodes);
  return {tree:nodes,parent,node,other};
}

test('feature patch retains identity, manual prompts, event history and unrelated modules', () => {
  const {tree,parent,node,other} = fixture();
  const id = node.id;
  node.checked = false;
  node.prompt = 'My own instructions';
  node.assignee = 'Ada';
  node.history = [{at:1,actor:'Me',message:'memo'}];
  const old = structuredClone(other);
  const delta = compareSources({'theme.ts':'old'},{'theme.ts':'new','timer.ts':'new'});
  const response = JSON.stringify({updates:[
    {id,files:['theme.ts','fake.ts'],prompt:'Night mode',status:'accepted'},
    {id:other.id,files:['backup.ts'],prompt:'Unrelated overwrite'},
  ],additions:[
    {parentId:parent.id,label:'Timer',files:['timer.ts'],prompt:'Counts down',id:'fake'},
    {label:'Unrelated',files:['../fake.ts'],prompt:'no'},
  ]});
  applyFeaturePatch(tree,delta,['theme.ts','layout.ts','timer.ts','backup.ts'],response);
  assert.deepEqual(other,old);
  assert.equal(node.id,id);
  assert.equal(node.sourceDescription,'Night mode');
  assert.equal(node.status,undefined);
  assert.equal(node.assignee,'Ada');
  assert.equal(node.history[0].message,'memo');
  assert.equal(node.prompt,'My own instructions');
  assert.equal(node.checked,false);
  assert.deepEqual(node.files,['theme.ts','layout.ts']);
  assert.equal(parent.children[1].sourceState,'new');
  assert.notEqual(parent.children[1].id,'fake');
  assert.equal(allNodes(tree).length,4);
});

test('unmatched removals are flagged, moved sources keep links, locks block updates and edits', () => {
  const {tree,node,other,parent} = fixture();
  const change = compareSources({'theme.ts':'a','backup.ts':'b'},{'new.ts':'a'});
  applyFeaturePatch(tree,change,['new.ts','layout.ts'],'{"updates":[],"additions":[]}');
  assert.deepEqual(node.files,['new.ts','layout.ts']);
  assert.equal(other.sourceState,'missing');
  const session = {tree,relations:[]} as unknown as SessionRecord;
  const request = editRequest(session,node.id,'Enable night mode','en');
  assert.match(request,/Enable night mode/);
  assert.match(request,/new.ts/);
  parent.decision = 'locked';
  assert.throws(()=>editRequest(session,node.id,'Modify','en'));
  applyFeaturePatch(tree,compareSources({'new.ts':'a'},{'new.ts':'b'}),['new.ts'],JSON.stringify({
    updates:[{id:node.id,prompt:'ignore lock',files:['new.ts']}], additions:[],
  }));
  assert.equal(node.prompt,'Day mode');
  assert.throws(()=>applyFeaturePatch(tree,change,[],'not JSON'));
});

test('offline sync recognizes renames, changed symbols, additions and deleted files', () => {
  const file = (path:string,content:string) => ({path,content,size:content.length,included:false});
  const before = buildLocalProjectTree([file('a.ts',''),file('b.ts',''),file('c.ts','')],'en');
  initializeSource(before.nodes);
  const session = {tree:before.nodes,relations:[]} as unknown as SessionRecord;
  const [a,b,c] = before.nodes[0].children;
  const id = a.id;
  const after = buildLocalProjectTree([file('x.ts',''),file('b.ts','export function play() {}'),file('d.ts','')],'en');
  mergeLocalMap(session,compareSources({'a.ts':'1','b.ts':'2','c.ts':'3'},{'x.ts':'1','b.ts':'4','d.ts':'5'}),after);
  assert.equal(a.id,id);
  assert.deepEqual(a.files,['x.ts']);
  assert.match(b.prompt,/play/);
  assert.equal(c.sourceState,'missing');
  assert.equal(allNodes(session.tree).filter(n=>n.sourceState==='new').length,1);
});

test('analysis context includes bounded excerpts from large files',()=>{
  const excerpt = sourceContext([{path:'a.ts',content:'abc'.repeat(40000)},{path:'b.ts',content:'export function play() {}'}],1200);
  assert.ok(excerpt.length < 1400);
  assert.match(excerpt,/play/);
});
