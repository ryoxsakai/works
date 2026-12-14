import assert from "node:assert/strict";
import test from "node:test";
import { buildSampledSets, grammarUnitBatches, grammarUnitLabel, pickQuestions } from "../../print/sampled-sets.mjs";

test("combined grammar subtitles compress adjacent chapter numbers only", () => {
  const label = (...names) => grammarUnitLabel(names.map(name => ({ name })));
  assert.equal(label("第17章 A", "第23章 B"), "17章・23章");
  assert.equal(label("第12章 A", "第13章 B", "第14章 C", "第15章 D"), "12〜15章");
  assert.equal(label("第１章", "第2章", "第4章", "第10章", "第11章"), "1〜2章・4章・10〜11章");
  assert.equal(label("第17章 A"), "第17章 A");
  assert.equal(label("第1章 A", "補足"), "第1章 A・補足");
  assert.equal(label("第1章 A", "第1章 B"), "第1章 A・第1章 B");
});

const pool = [
  ...Array.from({ length: 100 }, (_, i) => ({ no: i + 1, section: 1 })),
  ...Array.from({ length: 12 }, (_, i) => ({ no: 201 + i, section: 3 })),
];
const groups = [{ id: 1, label: "Section 01" }, { id: 2, label: "Section 02" }, { id: 3, label: "Section 03" }];
const args = { groups, label: "Section 01–03", groupOf: x => x.section, count: 50, order: "random", seed: 12 };

test("sampled batches take up to the count separately, preserve catalog order and report empty groups", () => {
  const sets = buildSampledSets(pool, {...args, split:true});
  assert.deepEqual(sets.map(x=>[x.groupId,x.label,x.available,x.questions.length]), [
    ["1","Section 01",100,50], ["2","Section 02",0,0], ["3","Section 03",12,12],
  ]);
  assert.ok(sets[0].questions.every(x=>x.section===1));
  assert.ok(sets[2].questions.every(x=>x.section===3));
  assert.equal(new Set(sets[0].questions).size, 50);
  assert.notDeepEqual(sets[0].questions, [...sets[0].questions].sort((a,b)=>a.no-b.no));
  assert.deepEqual(buildSampledSets(pool, {...args, split:true, groups:groups.slice(0,1)})[0], sets[0]);
  assert.notDeepEqual(buildSampledSets(pool, {...args, split:true, seed:13})[0].questions, sets[0].questions);
});

test("combined and ordered output use one pool and retain the prior ordering policy", () => {
  const sets = buildSampledSets(pool, {...args, split:false, order:"seq"});
  assert.deepEqual(sets.map(x=>[x.groupId,x.label,x.available,x.questions.length]), [[null,"Section 01–03",112,50]]);
  assert.deepEqual(sets[0].questions, pickQuestions(pool,50,"seq",12));
  assert.deepEqual(sets[0].questions, [...sets[0].questions].sort((a,b)=>a.no-b.no));
  assert.deepEqual(pickQuestions(pool,500,"seq",12), pool);
});

// Maximum normal request sizes match the existing read limits of the API.
test("grammar pools batch at both read limits, and never silently crop an oversized unit", () => {
  const unit=(id, question_count)=>({id, name:`Unit ${id}`, question_count});
  assert.deepEqual(grammarUnitBatches([unit(3,4990),unit(1,10),unit(4,12)]), [[3,1],[4]]);
  assert.deepEqual(grammarUnitBatches(Array.from({length:101},(_,i)=>unit(i+1,1))).map(x=>x.length), [100,1]);
  assert.deepEqual(grammarUnitBatches([]), []);
  assert.throws(()=>grammarUnitBatches([unit(3,5001)]),/Unit 3/);
});

test("two vocabulary sections independently draw fifty prompts", () => {
  const pool=Array.from({length:200},(_,i)=>({no:i+1}));
  const groups=[{id:1,label:"Section 01"},{id:2,label:"Section 02"}];
  const output=buildSampledSets(pool, {groups,groupOf:row=>Math.ceil(row.no/100),
    split:true,label:"Section 01–02",count:50,order:"random",seed:71});
  assert.deepEqual(output.map(set=>set.questions.length),[50,50]);
  assert.ok(output[0].questions.every(row=>row.no<=100));
  assert.ok(output[1].questions.every(row=>row.no>100));
  assert.notDeepEqual(output[0].questions.map(row=>row.no),output[0].questions.map(row=>row.no).sort((a,b)=>a-b));
});
