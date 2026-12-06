import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {Miniflare} from "miniflare";
import worker from "../src/index.js";
import {importMedicalUnit01,recordMedicalApproval,validateMedicalUnit01,medicalDigest,MEDICAL_BYTES,recordMedicalSeriesApproval,revokeMedicalSeriesApproval,importMedicalSeriesUnit} from "../src/print-medical-import.js";
import {callPrintGrammarEdit} from "../src/print-grammar-edits.js";
import {readTextGrammarTest} from "../src/print-fixed-grammar.js";

const key="grammar-1000-medical", fakeKey="synthetic-test-key-not-production", origin="https://works.example";
const nonce=()=>randomBytes(32).toString("base64url");
const hash=x=>createHash("sha256").update(x).digest("base64url");
function makePacket() {
  let no=0;
  return {version:2,title:"医学部の英文法・語法1000",test:"01",unitTitle:"Unit 01",count:50,
    sections:["Grammar Review","Vocabulary Review","Exercise 1","Exercise 2"].map((label,i)=>({
      position:i+1,label,directions:"Synthetic directions",
      ...(i===2?{sharedOptions:["sample phrase","another phrase"],sharedOptionsPlacement:"after"}:{}),
      questions:Array.from({length:[30,10,5,5][i]},()=>{
        no++;
        const base={no,sourceLabel:String(no),stem:`Synthetic stem ${no}`,answer:"sample answer",explanation:"Sample explanation",translation:"練習用の訳です。"};
        return i<2 ? {...base,questionType:"A",kind:"choice",options:["sample answer","sample distractor"],optionLabels:["①","②"],answerLabel:1} :
         {...base,kind:"fill",options:[],answerLabel:null};
      }),
    }))};
}
const encode=x=>new TextEncoder().encode(JSON.stringify(x));
function database() {
  const sql=new DatabaseSync(":memory:");
  for(const f of ["0003_fixed_grammar_tests.sql","0004_fixed_grammar_section_context.sql","0005_fixed_grammar_print_format.sql","0007_fixed_grammar_question_types.sql","fixed-grammar-question-translations.sql"])
    sql.exec(readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  sql.exec("INSERT INTO fixed_grammar_tests(series_key,series_title,test_no,expected_questions,ready) VALUES ('grammar-1000','Existing',1,50,1)");
  const prepare=(query,...args)=>({
    bind(...bindings){return prepare(query,...bindings);},
    async first(){return sql.prepare(query).get(...args)??null;},
    async all(){return {results:sql.prepare(query).all(...args)};},
    async run(){return sql.prepare(query).run(...args);}
  });
  return {sql,prepare,async batch(arr){
    sql.exec("BEGIN");try{for(const s of arr)await s.run();sql.exec("COMMIT");}catch(e){sql.exec("ROLLBACK");throw e;}
  }};
}
const env=DB=>({DB,ALLOWED_ORIGIN:origin,ALLOWED_EMAIL:"owner@example.test",WORKS_API_KEY:fakeKey,SESSION_SECRET:"synthetic-session-secret-never-use-in-production"});
const approvePath="/oauth/print-medical-unit01/approve", importPath="/api/print/medical-unit01/import";
const request=(path,init={})=>new Request(origin+path,init);
const upload=(token,b)=>request(importPath,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:b});

test("payload rejects wrong material, unit, malformed key, wrong section count and arbitrary extra fields",()=>{
  const good=makePacket();assert.equal(validateMedicalUnit01(good).questions.length,50);
  const edits=[x=>x.test="02",x=>x.title="Existing",x=>x.sections.pop(),x=>x.sections[0].questions[0].answerLabel=2,x=>x.sections[2].questions[0].stem="",x=>x.sql="synthetic"];
  for(const edit of edits){const b=structuredClone(good);edit(b);assert.throws(()=>validateMedicalUnit01(b),/invalid_medical_unit01/);}
});

test("exact approval is needed, D1 batch readback matches all 50 items; replay does not write again",async()=>{
  const db=database(), b=encode(makePacket()),c=nonce(), digest=await medicalDigest(b);
  await assert.rejects(importMedicalUnit01(db,b,c,1000),/approval_required/);
  await recordMedicalApproval(db,c,digest,1000);
  const changed=makePacket();changed.sections[0].questions[0].translation="意図しない変更";
  await assert.rejects(importMedicalUnit01(db,encode(changed),c,1001),/approval_required/);
  await assert.rejects(importMedicalUnit01(db,b,c,601001),/approval_required/);
  assert.equal(await readTextGrammarTest({DB:db},key,1),null);
  const r=await importMedicalUnit01(db,b,c,1002);
  assert.equal(r.replayed,false);
  const again=await importMedicalUnit01(db,b,c,1003);
  assert.equal(again.replayed,true); assert.equal(again.importedAt,r.importedAt);
  const live=await readTextGrammarTest({DB:db},key,1);
  assert.equal(live.sections.flatMap(s=>s.questions).length,50);
  assert.deepEqual(live.sections.map(s=>s.label),["Grammar Review","Vocabulary Review","Exercise 1","Exercise 2"]);
  assert.equal(live.sections[2].sharedOptionsPlacement,"after");
  for(const [i,q] of live.sections.flatMap(s=>s.questions).entries()){
    assert.equal(q.no,i+1);assert.equal(q.stem,`Synthetic stem ${i+1}`);
    assert.equal(q.answer,"sample answer"); assert.equal(q.explanation,"「練習用の訳です。」\nSample explanation");
  }
  assert.equal(await readTextGrammarTest({DB:db},key,2),null);
  await assert.rejects(callPrintGrammarEdit({DB:db,PRINT_MCP_WRITE_ENABLED:"true"},"get_print_grammar_questions",{series_key:key,test_no:1},{fid:"existing",scope:"print:write"}),/登録済み/);
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM fixed_grammar_tests WHERE series_key='grammar-1000' AND ready=1").get().n,1);
  assert.deepEqual(db.sql.prepare("PRAGMA foreign_key_check").all(),[]);
});

test("database failure rolls back the full unit, data, and one-time approval consumption",async()=>{
  const db=database(), b=encode(makePacket()),c=nonce();
  await recordMedicalApproval(db,c,await medicalDigest(b),1000);
  db.sql.exec("CREATE TRIGGER break_question BEFORE INSERT ON fixed_grammar_questions WHEN NEW.source_no=30 BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
  await assert.rejects(importMedicalUnit01(db,b,c,1001),/unit_not_imported/);
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM fixed_grammar_tests").get().n,1);
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM fixed_grammar_questions").get().n,0);
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM print_medical01_approvals").get().n,1);
  db.sql.exec("DROP TRIGGER break_question");
  assert.equal((await importMedicalUnit01(db,b,c,1002)).count,50);
  const other=nonce();await recordMedicalApproval(db,other,await medicalDigest(b),1003);
  await assert.rejects(importMedicalUnit01(db,b,other,1004),/unit_not_imported/);
});

test("full worker route requires explicit same-origin owner approval and the private one-use verifier",async()=>{
  const db=database(), e=env(db), b=encode(makePacket()), verifier=nonce(), challenge=hash(verifier),digest=await medicalDigest(b);
  const qs=new URLSearchParams({code_challenge:challenge,state:digest});
  assert.equal((await worker.fetch(upload(verifier,b),e)).status,403);
  assert.equal((await worker.fetch(upload(verifier,new Uint8Array(MEDICAL_BYTES+1)),e)).status,413);
  const form=await worker.fetch(request(approvePath+"?"+qs),e);
  assert.equal(form.status,200);
  const body=await form.text(), csrf=body.match(/name="csrf_token" value="([A-Za-z0-9_-]{43})"/)?.[1];
  assert.ok(csrf);
  assert.equal(body.includes(verifier),false);
  const cookie=form.headers.get("Set-Cookie").split(";")[0];
  const post=(originHeader,fields={})=>request(approvePath,{method:"POST",headers:{Origin:originHeader,Cookie:cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({...Object.fromEntries(qs),csrf_token:csrf,approve:"1",api_key:fakeKey,...fields})});
  assert.equal((await worker.fetch(post("https://wrong.example"),e)).status,403);
  assert.equal((await worker.fetch(post(origin,{state:"0".repeat(64)}),e)).status,403);
  assert.equal((await worker.fetch(post(origin,{approve:"0"}),e)).status,403);
  assert.equal((await worker.fetch(post(origin),e)).status,200);
  assert.equal((await worker.fetch(post(origin),e)).status,403);
  assert.equal((await worker.fetch(upload(challenge,b),e)).status,403);
  const live=await worker.fetch(upload(verifier,b),e);assert.equal(live.status,200,await live.clone().text());
  assert.deepEqual(Object.keys(await live.json()).sort(),["count","importedAt","replayed","series","unit"]);
});

test("local D1 accepts the JSON projection and transactional batch",async t=>{
  const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('ok')}}",
    compatibilityDate:"2026-08-01",d1Databases:{DB:"synthetic-medical-print"}});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB");
  for(const file of ["0003_fixed_grammar_tests.sql","0004_fixed_grammar_section_context.sql","0005_fixed_grammar_print_format.sql","0007_fixed_grammar_question_types.sql","fixed-grammar-question-translations.sql"]){
    const schema=readFileSync(new URL("../migrations/"+file,import.meta.url),"utf8");
    await db.batch(schema.replace(/^--.*$/gm,"").split(";").filter(x=>x.trim()).map(x=>db.prepare(x)));
  }
  const packet=encode(makePacket()), proof=nonce();
  await recordMedicalApproval(db,proof,await medicalDigest(packet));
  const r=await importMedicalUnit01(db,packet,proof);
  assert.equal(r.count,50);
  const printed=await readTextGrammarTest({DB:db},key,1);
  assert.equal(printed.sections.flatMap(s=>s.questions).length,50);
});

function nextPacket(n) {
  const p=makePacket();
  p.test=String(n).padStart(2,"0");p.unitTitle="Unit "+p.test;
  for(const section of p.sections) for(const item of section.questions)
    item.sourceLabel=String((n-1)*50+item.no).padStart(3,"0");
  return p;
}

test("one separate grant allows only successive new units, cannot replace content, and can be revoked",async()=>{
  const db=database(), c=nonce(), c2=nonce(), now=Date.now();
  const choiceOnly=nextPacket(2);
  Object.assign(choiceOnly.sections[0].questions[0],{stem:"[[options-only]]",options:["[[u:sample]] answer","sample distractor"]});
  const u1=encode(makePacket()),u2=encode(choiceOnly),u3=encode(nextPacket(3)),u4=encode(nextPacket(4));
  await recordMedicalApproval(db,c,await medicalDigest(u1),now);
  await importMedicalUnit01(db,u1,c,now+1);
  await assert.rejects(importMedicalSeriesUnit(db,u2,c,now+2),/approval_required/);
  await recordMedicalSeriesApproval(db,c2,now+3);
  await assert.rejects(importMedicalSeriesUnit(db,u1,c2,now+4),/invalid_medical_unit/);
  await assert.rejects(importMedicalSeriesUnit(db,u3,c2,now+4),/unit_not_imported/);
  assert.deepEqual(db.sql.prepare("SELECT test_no FROM fixed_grammar_tests WHERE series_key=? AND ready=1").all(key).map(x=>x.test_no),[1]);
  const first=await importMedicalSeriesUnit(db,u2,c2,now+5);
  assert.equal(first.unit,"02");assert.equal(first.count,50);
  assert.equal((await readTextGrammarTest({DB:db},key,2)).sections[0].questions[0].stem,"");
  const replay=await importMedicalSeriesUnit(db,u2,c2,now+6);
  assert.equal(replay.replayed,true);assert.equal(replay.importedAt,first.importedAt);
  const changed=nextPacket(2);changed.sections[0].questions[0].explanation="edited";
  await assert.rejects(importMedicalSeriesUnit(db,encode(changed),c2,now+7),/unit_not_imported/);
  await assert.rejects(importMedicalSeriesUnit(db,encode(nextPacket(21)),c2,now+7),/invalid_medical_unit/);
  const third=await importMedicalSeriesUnit(db,u3,c2,now+8);
  assert.equal(third.unit,"03");
  await assert.rejects(importMedicalSeriesUnit(db,u4,c2,now+14*86400_000+4),/approval_required/);
  const c3=nonce();
  await recordMedicalSeriesApproval(db,c3,now+9);
  await assert.rejects(recordMedicalSeriesApproval(db,c2,now+10),/approval_conflict/);
  await assert.rejects(importMedicalSeriesUnit(db,u4,c2,now+11),/approval_required/);
  await revokeMedicalSeriesApproval(db,c3,now+12);
  await assert.rejects(importMedicalSeriesUnit(db,u4,c3,now+13),/approval_required/);
  assert.deepEqual(db.sql.prepare("SELECT test_no FROM fixed_grammar_tests WHERE series_key=? AND ready=1").all(key).map(x=>x.test_no),[1,2,3]);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM fixed_grammar_tests WHERE series_key='grammar-1000'").get().n,1);
});

test("series approval browser form distinguishes one grant for new units and a revoke action",async()=>{
  const e=env(database()), c=nonce(), h=hash(c);
  const path="/oauth/print-medical-series/approve";
  const body=async ()=>{
    const page=await worker.fetch(request(path+"?"+new URLSearchParams({code_challenge:h})),e);
    assert.equal(page.status,200);
    const html=await page.text();
    assert.ok(html.includes("14日間")&&html.includes("Unit 02〜20の新規登録を許可"));
    const csrf=html.match(/name="csrf_token" value="([A-Za-z0-9_-]{43})"/)[1];
    return {cookie:page.headers.get("Set-Cookie").split(";")[0],fields:{csrf_token:csrf,code_challenge:h,api_key:fakeKey}};
  };
  const go=async (originHeader,mode)=>{
    const {cookie,fields}=await body();
    return worker.fetch(request(path,{method:"POST",headers:{Origin:originHeader,Cookie:cookie,"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({...fields,approve:mode})}),e);
  };
  assert.equal((await go("https://wrong.invalid","1")).status,403);
  assert.equal((await go(origin,"1")).status,200);
  assert.equal(e.DB.sql.prepare("SELECT revoked_at FROM print_medical_series_grants WHERE id=?").get(h).revoked_at,null);
  assert.equal((await go(origin,"revoke")).status,200);
  assert.ok(e.DB.sql.prepare("SELECT revoked_at FROM print_medical_series_grants WHERE id=?").get(h).revoked_at);
});


test("medical editions with one Exercise preserve their 30/10/10 layout",async()=>{
  const db=database(),c=nonce(),now=Date.now();
  for(let unit=1;unit<=4;unit++) db.sql.prepare("INSERT INTO fixed_grammar_tests(series_key,series_title,test_no,expected_questions,ready) VALUES(?,?,?,?,?)")
    .run(key,"医学部の英文法・語法1000",unit,50,1);
  await recordMedicalSeriesApproval(db,c,now);
  await assert.rejects(importMedicalSeriesUnit(db,encode(nextPacket(5)),c,now+1),/invalid_medical_unit01/);
  const p=nextPacket(5), tail=p.sections.pop();
  p.sections[2]={position:3,label:"Exercise",directions:"Synthetic exercise",questions:[...p.sections[2].questions,...tail.questions]};
  assert.equal((await importMedicalSeriesUnit(db,encode(p),c,now+2)).unit,"05");
  const out=await readTextGrammarTest({DB:db},key,5);
  assert.deepEqual(out.sections.map(s=>[s.label,s.questions.length]),[["Grammar Review",30],["Vocabulary Review",10],["Exercise",10]]);
});
