const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { planChanges, writeChanges } = require('../dist/changes');
const { cliArgs } = require('../dist/projectCli');
const { scanWorkspaceDirectory } = require('../dist/scanner');

test('project CLIs accept only known providers and disable write tools',()=>{
  const claude = cliArgs('claude'), codex = cliArgs('codex');
  assert.ok(claude.includes('--strict-mcp-config'));
  assert.deepEqual(claude.slice(claude.indexOf('--tools'),claude.indexOf('--tools')+2),['--tools','']);
  assert.ok(claude.includes('--no-session-persistence'));
  assert.equal(codex[codex.indexOf('--sandbox')+1],'read-only');
  assert.throws(()=>cliArgs('other'),/Unknown project CLI/);
});

async function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(),'promptree-plan-')));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const a = join(root,'a.ts'), b = join(root,'b.ts');
  writeFileSync(a,'const size = 1;\r\nconst mode = 1;\r\n');
  writeFileSync(b,'let enabled = true;');
  const ctx = await scanWorkspaceDirectory(root);
  const revisions = Object.fromEntries(ctx.files.map(f=>[f.path,f.revision]));
  return {root,a,b,revisions};
}
const edits = [{path:'a.ts',before:'const size = 1;\n',after:'const size = 2;\n'},
  {path:'b.ts',before:'true',after:'false'}];

test('reviewed changes keep CRLF and detect same-size edits',async t=>{
  const {root,a,b,revisions} = await fixture(t);
  writeChanges(await planChanges(root,edits,revisions));
  assert.equal(readFileSync(a,'utf8'),'const size = 2;\r\nconst mode = 1;\r\n');
  assert.equal(readFileSync(b,'utf8'),'let enabled = false;');
  await assert.rejects(planChanges(root,edits,revisions),/Refresh/);
});

test('a concurrent change cannot be overwritten and previous writes roll back',async t=>{
  const {root,a,b,revisions} = await fixture(t);
  const plan = await planChanges(root,edits,revisions);
  writeFileSync(b,'user change');
  assert.throws(()=>writeChanges(plan),/File changed/);
  assert.match(readFileSync(a,'utf8'),/size = 1/);
  assert.equal(readFileSync(b,'utf8'),'user change');
});

test('rejects ambiguous, missing, overlapping and out-of-project replacements',async t=>{
  const {root,revisions} = await fixture(t);
  for (const before of ['1','missing','']) {
    await assert.rejects(planChanges(root,[{...edits[0],before}],revisions));
  }
  await assert.rejects(planChanges(root,[edits[0],edits[0]],revisions),/Overlapping/);
  await assert.rejects(planChanges(root,[{...edits[0],path:'../outside.ts'}],revisions));
});
