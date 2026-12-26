import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectAnswer, suggestTrialRules, trialTemplates, splitSections, type SessionRecord } from '../index.js';

test('suggestions use the original template and only supported limits', () => {
  assert.deepEqual(suggestTrialRules('只用中文，分三段，总字数不超过300字，不编造数据。'),
    { maxChars: 300, paragraphs: 3, json: false });
  assert.deepEqual(suggestTrialRules('Write in 2 paragraphs, at most 160 characters.'),
    { maxChars: 160, paragraphs: 2, json: false });
  assert.equal(suggestTrialRules('只输出 JSON').json, true);
  assert.equal(suggestTrialRules('分析 JSON，至少 3 字').maxChars, undefined);
  assert.equal(suggestTrialRules('解释 JSON 的意义').json, false);
});
test('answers count Unicode code points and nonempty lines, strict JSON rejects fences', () => {
  const rules = { maxChars: 3, paragraphs: 2, json: true };
  assert.deepEqual(inspectAnswer(' A😀\r\n   \n字', rules),
    { chars: 3, paragraphs: 2, lengthOK: true, paragraphsOK: true, json: false });
  assert.equal(inspectAnswer('{"a":1}', rules).json, true);
  assert.equal(inspectAnswer('text {}', rules).json, false);
  assert.equal(inspectAnswer('four', rules).lengthOK, false);
  assert.equal(inspectAnswer('four', {json:false}).lengthOK, undefined);
});
test('section trials change only the requested occurrence and never modify a session', () => {
  const tree = splitSections('A\n\nA\n\nprivate');
  tree[2].checked = false;
  const s = { scenario: 'rewrite', tree } as SessionRecord;
  assert.deepEqual(trialTemplates(s, 'A', 'B', tree[1].id), {a:'A\n\nA', b:'A\n\nB', combined:true});
  assert.equal(tree[1].prompt, 'A');
  assert.deepEqual(trialTemplates(s, 'X', 'Y'), {a:'X', b:'Y', combined:false});
  assert.deepEqual(trialTemplates({...s, scenario:'project'}, 'A', 'B', tree[1].id), {a:'A', b:'B', combined:false});
});
