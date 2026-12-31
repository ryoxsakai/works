import test from "node:test";
import assert from "node:assert/strict";
import {normalizePrintOutput,printOutputPlan,printOutputLabel} from "../../print/output-plan.mjs";

const plan=(s, options) => printOutputPlan([1,2,3],s,options).map(({set,isAnswer})=>[set,isAnswer]);
const q=n=>[n,false],a=n=>[n,true];

test("fixed print output permits answer-only and never leaves both unchecked",()=>{
  const settings={withQuestion:true,withAnswer:false};
  normalizePrintOutput(settings,{fixed:true});
  assert.deepEqual(plan(settings),[q(1),q(2),q(3)]);
  settings.withQuestion=false;
  normalizePrintOutput(settings,{fixed:true,changed:"withQuestion"});
  assert.deepEqual(plan(settings),[a(1),a(2),a(3)]);
  assert.equal(printOutputLabel(settings,true),"解答・解説のみ");
  settings.withAnswer=false;
  normalizePrintOutput(settings,{fixed:true,changed:"withAnswer"});
  assert.deepEqual(plan(settings),[q(1),q(2),q(3)]);
  assert.equal(printOutputLabel(settings),"問題のみ");
});

test("grouped and paired preserve complete sets and original order",()=>{
  assert.deepEqual(plan({withQuestion:true,withAnswer:true,outputOrder:"grouped"}),[q(1),q(2),q(3),a(1),a(2),a(3)]);
  const sampled={withAnswer:true,outputOrder:"paired"};
  assert.deepEqual(plan(sampled),[q(1),a(1),q(2),a(2),q(3),a(3)]);
  assert.equal(printOutputLabel(sampled,false,3),"問題＋解答・1セットずつ");
  assert.equal(printOutputLabel(sampled,false,1),"問題＋解答");
});

test("QR rendering validates the two parts in existing grouped order",()=>{
  const settings={withAnswer:true,withQuestion:false,outputOrder:"paired"};
  normalizePrintOutput(settings,{fixed:true,qr:true});
  assert.equal(settings.withQuestion,true);
  assert.deepEqual(plan(settings,{qr:true}),[q(1),q(2),q(3),a(1),a(2),a(3)]);
});
