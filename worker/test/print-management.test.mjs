import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {Miniflare} from "miniflare";
import {callPrintManagement,printManagementTools} from "../src/print-management.js";
const owner="owner@example.test", manage={email:owner,fid:"fixture-family",scope:"print:manage"}, read={...manage,scope:"print:read"};
async function fixture(t){
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('fixture')}}",compatibilityDate:"2026-08-01",
  d1Databases:{DB:"print",MATERIALS_DB:"materials"},r2Buckets:["MATERIALS_BUCKET"]});
 t.after(()=>mf.dispose());
 const env={DB:await mf.getD1Database("DB"),MATERIALS_DB:await mf.getD1Database("MATERIALS_DB"),MATERIALS_BUCKET:await mf.getR2Bucket("MATERIALS_BUCKET"),ALLOWED_EMAIL:owner,WORKS_PRINT_MANAGEMENT_ENABLED:"true",WORKS_PRIVATE_PRINT_PACKETS:"1"};
 for(const name of ["0002_test_print.sql","word-book-sections.sql","0003_fixed_grammar_tests.sql","0004_fixed_grammar_section_context.sql","0005_fixed_grammar_print_format.sql","0006_fixed_word2_tests.sql","0007_fixed_grammar_question_types.sql","fixed-grammar-question-translations.sql","0008_fixed_last_minute_vocab_tests.sql","0009_fixed_target_finish_tests.sql"]){
  const sql=await readFile(new URL("../migrations/"+name,import.meta.url),"utf8");
  for(const s of sql.replace(/^--.*$/gm,"").split(";").map(x=>x.trim()).filter(Boolean))await env.DB.prepare(s).run();
 }
 const materials=await readFile(new URL("../material-schema.sql",import.meta.url),"utf8");
 for(const s of materials.split(";").map(x=>x.trim()).filter(Boolean))await env.MATERIALS_DB.prepare(s).run();
 for(const statement of [
  "INSERT INTO word_books(id,name) VALUES(1,'Fixture words'),(2,'Unrelated')",
  "INSERT INTO word_entries(book_id,no,kind,headword,meaning) VALUES(1,1,'word','apple','fruit'),(2,1,'word','test','other')",
  "INSERT INTO grammar_books(id,name) VALUES(1,'Fixture grammar')",
  "INSERT INTO grammar_units(id,book_id,name) VALUES(1,1,'Unit')",
  "INSERT INTO grammar_questions(unit_id,no,type,question,choices,answer,explanation) VALUES(1,1,'choice','Sample ( ).','[\"a\",\"b\",\"c\",\"d\"]','1','Original')",
  "INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready) VALUES(1,'grammar-1000','Fixture',1,1,1)",
  "INSERT INTO fixed_grammar_sections(id,test_id,position,directions) VALUES(1,1,1,'Review')",
  "INSERT INTO fixed_grammar_questions(id,test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation) VALUES(1,1,1,1,1,'choice','A ( ).','[\"red\",\"blue\"]',1,'red','Original')",
  "INSERT INTO fixed_grammar_question_format VALUES(1,'001',NULL,NULL)",
  "INSERT INTO fixed_grammar_question_translations VALUES(1,'訳')",
 ])await env.DB.prepare(statement).run();
 const call=(name,args={},auth=manage,over={})=>callPrintManagement({...env,...over},name,args,auth);
 const get=target=>call("get_print_item",{target});
 const edit=async(target,changes,operation="update")=>({target,expected_revision:(await get(target)).revision,changes,operation});
 const preview=(edits)=>call("preview_print_changes",{edits,reason:"Fixture reviewed correction"});
 const apply=p=>call("apply_print_changes",{preview_id:p.preview_id,proposal_hash:p.proposal_hash,confirm:true});
 return {env,call,get,edit,preview,apply};
}
const w={kind:"word1",book_id:1,no:1}, w2={kind:"word1",book_id:1,no:2},g={kind:"grammar1",unit_id:1,no:1},g2={kind:"grammar2",series_key:"grammar-1000",test_no:1,no:1};
test("catalog, exact get and bounded search; read scope cannot stage or see history",async t=>{
 const f=await fixture(t);
 const catalog=await f.call("list_print_catalog",{},read);
 assert.equal(catalog.word1[0].id,1);assert.equal(catalog.grammar1[0].units[0].id,1);
 assert.ok(catalog.reading1.some(r=>r.series_key==="english-interpretation-basic"));
 const result=await f.call("search_print_items",{kind:"word1",book_id:1,query:"ap"},read);
 assert.equal(result.items.length,1);assert.equal(result.items[0].value.headword,"apple");assert.equal(result.next,null);
 assert.match((await f.get(w2)).revision,/^[a-f0-9]{64}$/);assert.equal((await f.get(w2)).value,null);
 await assert.rejects(f.call("get_print_item",{target:w},{...read,scope:"schedule:read"}),e=>e.status===403);
 await assert.rejects(f.call("preview_print_changes",{edits:[],reason:"No"},read),e=>e.status===403);
 await assert.rejects(f.call("get_print_change_history",{change_id:crypto.randomUUID()},read),e=>e.status===403);
 await assert.rejects(f.call("get_print_item",{target:w},{...manage,email:"someone@example.test"}),e=>e.status===403);
 await assert.rejects(f.call("get_print_item",{target:w},read,{WORKS_PRINT_MANAGEMENT_ENABLED:"false"}),e=>e.status===403);
});
test("all-or-nothing mixed correction and new item, receipt replay, confirmed restore",async t=>{
 const f=await fixture(t);
 const p=await f.preview([await f.edit(w,{meaning:"new meaning"}),await f.edit(w2,{kind:"word",headword:"added",meaning:"new"},"add"),await f.edit(g,{explanation:"New note"}),await f.edit(g2,{answer_label:2,answer_text:"blue",translation:"新訳"})]);
 assert.equal(p.changed,4);assert.equal((await f.get(w)).value.meaning,"fruit");
 await assert.rejects(f.call("apply_print_changes",{preview_id:p.preview_id,proposal_hash:p.proposal_hash,confirm:false}),e=>e.status===400);
 await assert.rejects(f.call("apply_print_changes",{preview_id:p.preview_id,proposal_hash:p.proposal_hash,confirm:true},{...manage,fid:"other"}),e=>e.status===409);
 const a=await f.apply(p);assert.equal(a.replayed,false);assert.equal((await f.apply(p)).replayed,true);
 assert.equal((await f.get(w)).value.meaning,"new meaning");assert.equal((await f.get(w2)).value.headword,"added");
 assert.equal((await f.get(g)).value.explanation,"New note");assert.equal((await f.get(g2)).value.translation,"新訳");assert.equal((await f.get(g2)).value.answer_label,2);
 assert.equal((await f.get({...w,book_id:2})).value.meaning,"other");
 const history=await f.call("get_print_change_history",{change_id:a.id});assert.equal(history.verification.every(x=>x.matches_applied),true);
 const restore=await f.call("prepare_print_restore",{change_id:a.id,reason:"Restore exact known previous values"});await f.apply(restore);
 assert.equal((await f.get(w)).value.meaning,"fruit");assert.equal((await f.get(w2)).value,null);
 assert.equal((await f.get(g)).value.explanation,"Original");assert.equal((await f.get(g2)).value.translation,"訳");
 const afterHistory=await f.call("get_print_change_history",{change_id:a.id});assert.equal(afterHistory.verification.every(x=>!x.matches_applied),true);
 await assert.rejects(f.call("prepare_print_restore",{change_id:a.id,reason:"Reject stale"}),e=>e.status===409);
});
test("concurrent second-row changes abort preceding mutations and history",async t=>{
 const f=await fixture(t);
 const p=await f.preview([await f.edit(w,{meaning:"new"}),await f.edit(g,{explanation:"new"})]);
 await f.env.DB.prepare("UPDATE grammar_questions SET explanation='other writer' WHERE unit_id=1 AND no=1").run();
 await assert.rejects(f.apply(p),e=>e.status===409);
 assert.equal((await f.get(w)).value.meaning,"fruit");assert.equal((await f.get(g)).value.explanation,"other writer");
 await assert.rejects(f.call("get_print_change_history",{change_id:p.preview_id}),e=>e.status===404);
});
test("fixed Word II validated new test and update; exact identity and D1 hash",async t=>{
 const f=await fixture(t);
 const w={kind:"word2",series_key:"target-head",test_no:1};
 const payload={book:"target-head",range:"01",directions:Array(4).fill("Direction"),matching:Array(8).fill("sample"),meanings:Array(8).fill("meaning"),
  context:Array(4).fill(["a","b","c",true,true]),initial:Array(4).fill("a ( b )"),choice:Array(4).fill(["a ( )",["yes","no","hi","bye"]]),
  keys:{matching:"abcdefgh",context:Array(4).fill("meaning"),initial:Array(4).fill("begin"),choice:"abcd"}};
 await assert.rejects(f.preview([await f.edit(w,{payload:{...payload,range:"02"}},"add")]),e=>e.status===400);
 const q=await f.preview([await f.edit(w,{payload},"add")]);const added=await f.apply(q);
 assert.deepEqual((await f.get(w)).print_payload,payload);
 const revised=structuredClone(payload);revised.keys.choice="aaaa";
 const next=await f.preview([await f.edit(w,{payload:revised})]);await f.apply(next);
 assert.equal((await f.get(w)).value.payload.keys.choice,"aaaa");
 await assert.rejects(f.call("prepare_print_restore",{change_id:added.id,reason:"Stale addition"}),e=>e.status===409);
});
test("private packet selection uses exact validators; legacy fallback is private, edits use overlays",async t=>{
 const f=await fixture(t);
 const unit={id:"01",title:"Fixture",order:"A [sample phrase] ends.",orderKey:"A sample phrase ends.",
  items:Array.from({length:10},()=>({ja:"訳",en:"A {{s}} phrase.",key:"sample"}))};
 await f.env.MATERIALS_BUCKET.put("print-private-v1/grammar3-review-v1.json",JSON.stringify({version:1,units:[unit]}));
 const target={kind:"grammar3",series_key:"rapid",test_no:1};
 const got=await f.call("get_print_item",{target},read);assert.deepEqual(got.unit,unit);assert.equal(got.storage,"private_packet");assert.equal(got.editable,true);
 const fileId="12345678-1234-1234-1234-123456789abc",folder=crypto.randomUUID();
 const blob=JSON.stringify({version:1,units:[unit]});
 await f.env.MATERIALS_DB.prepare("INSERT INTO material_folders(id,name,parent_id) VALUES(?, 'テスト印刷・文法Ⅲ',NULL)").bind(folder).run();
 await f.env.MATERIALS_DB.prepare("INSERT INTO material_files(id,folder_id,name,object_key,size) VALUES(?,?,?,?,?)").bind(fileId,folder,"grammar3-units-v1.json","materials/"+fileId,new TextEncoder().encode(blob).length).run();
 await f.env.MATERIALS_BUCKET.put("materials/"+fileId,blob);
 const legacy=await f.call("get_print_item",{target:{kind:"grammar3",series_key:"units",test_no:1}},read);
 assert.equal(legacy.storage,"legacy_material_file");assert.deepEqual(legacy.unit,unit);
 await assert.rejects(f.call("get_print_item",{target:{...target,series_key:"../arbitrary"}},read),e=>e.status===400);
 assert.ok(printManagementTools.every(tool=>tool.annotations.openWorldHint===false));
});

const sampleUnit=(id="01",title="Fixture")=>({id,title,order:"A [sample phrase] ends.",orderKey:"A sample phrase ends.",
  items:Array.from({length:10},()=>({ja:"訳",en:"A {{s}} phrase.",key:"sample"}))});
const packetKey="print-private-v1/grammar3-review-v1.json";
const packetTarget={kind:"grammar3",series_key:"rapid",test_no:1};
const packetPreview=async(f,target,changes,operation="update",revision)=>{
 const expected_revision=revision??(await f.get(target)).revision;
 return f.call("preview_print_packet_change",{target,expected_revision,operation,changes,reason:"Fixture reviewed packet correction"});
};
const packetApply=(f,p,auth=manage)=>f.call("apply_print_packet_change",{preview_id:p.preview_id,proposal_hash:p.proposal_hash,confirm:true},auth);
async function browserRead(f,path,auth=true){
 const {createHmac}=await import("node:crypto");
 const worker=(await import("../src/index.js")).default;
 const origin="https://print-overlay.example.test",secret="synthetic-print-secret";
 const body=Buffer.from(JSON.stringify({email:owner,exp:Date.now()+60000})).toString("base64url");
 const sig=createHmac("sha256",secret).update(body).digest("base64url");
 return worker.fetch(new Request(origin+"/api/print/private-packets/"+path,{headers:auth?{Authorization:"Bearer "+body+"."+sig}:{}}),{...f.env,ALLOWED_ORIGIN:origin,SESSION_SECRET:secret});
}
test("private packet has no live mutation during preview, verified immutable activation, actual browser API, exact restore",async t=>{
 const f=await fixture(t),unit=sampleUnit(),raw=JSON.stringify({version:1,units:[unit]});
 await f.env.MATERIALS_BUCKET.put(packetKey,raw);
 const original=await f.get(packetTarget);
 assert.equal(original.unit.title,"Fixture");
 const revised=sampleUnit("01","Updated");
 const p=await packetPreview(f,packetTarget,{unit:revised});
 assert.equal(p.diff.before.title,"Fixture");assert.equal(p.diff.after.title,"Updated");
 assert.equal((await f.get(packetTarget)).unit.title,"Fixture");
 assert.equal((await f.env.MATERIALS_BUCKET.list({prefix:"print-management-v1/"})).objects.length,0);
 await assert.rejects(packetApply(f,p,{...manage,fid:"different"}),e=>e.status===409);
 const a=await packetApply(f,p);assert.equal(a.active_verified,true);assert.equal(a.replayed,false);
 assert.equal((await packetApply(f,p)).replayed,true);
 assert.equal((await f.env.MATERIALS_BUCKET.get(packetKey)).size,new TextEncoder().encode(raw).length);
 assert.equal(await (await f.env.MATERIALS_BUCKET.get(packetKey)).text(),raw);
 assert.equal((await f.get(packetTarget)).storage,"managed_private_packet");
 assert.equal((await f.get(packetTarget)).unit.title,"Updated");
 const browser=await browserRead(f,"grammar3/rapid");
 assert.equal(browser.status,200);assert.equal(browser.headers.get("Cache-Control"),"private, no-store");
 assert.equal((await browser.json()).packet.units[0].title,"Updated");
 assert.equal((await browserRead(f,"grammar3/rapid",false)).status,401);
 assert.equal((await browserRead(f,"grammar3/rapid?key=arbitrary")).status,404);
 const restore=await f.call("prepare_print_packet_restore",{change_id:a.id,reason:"Restore previous confirmed original"});
 await assert.rejects(f.call("get_print_packet_change_history",{change_id:a.id},read),e=>e.status===403);
 assert.equal((await packetApply(f,restore)).active_verified,true);
 assert.equal((await f.get(packetTarget)).unit.title,"Fixture");
 assert.notEqual((await f.get(packetTarget)).revision,original.revision); // tombstone prevents ABA
 assert.equal((await (await browserRead(f,"grammar3/rapid")).json()).packet.units[0].title,"Fixture");
 assert.equal((await f.env.MATERIALS_BUCKET.list({prefix:"print-management-v1/"})).objects.length,1);
});
test("packet preview races, stale restore, outside source replacement, corrupted immutable object all fail closed",async t=>{
 const f=await fixture(t),unit=sampleUnit();
 await f.env.MATERIALS_BUCKET.put(packetKey,JSON.stringify({version:1,units:[unit]}));
 const r=(await f.get(packetTarget)).revision;
 const one=await packetPreview(f,packetTarget,{unit:sampleUnit("01","First")},"update",r);
 const two=await packetPreview(f,packetTarget,{unit:sampleUnit("01","Second")},"update",r);
 const a=await packetApply(f,one);
 await assert.rejects(packetApply(f,two),e=>e.status===409);
 const three=await packetPreview(f,packetTarget,{unit:sampleUnit("01","Third")});
 await packetApply(f,three);
 await assert.rejects(f.call("prepare_print_packet_restore",{change_id:a.id,reason:"Refuse stale restore"}),e=>e.status===409);
 const pointer=JSON.parse((await f.env.DB.prepare("SELECT pointer FROM mcp_print_packet_pointers WHERE id='grammar3/rapid'").first()).pointer);
 const exactKey="print-management-v1/packets/"+pointer.sha256+".json";
 const saved=await (await f.env.MATERIALS_BUCKET.get(exactKey)).text();
 await f.env.MATERIALS_BUCKET.put(exactKey,"tampered");
 await assert.rejects(f.get(packetTarget),e=>e.status===409);
 assert.equal((await browserRead(f,"grammar3/rapid")).status,409);
 await f.env.MATERIALS_BUCKET.put(exactKey,saved);
 await f.env.MATERIALS_BUCKET.put(packetKey,JSON.stringify({version:1,units:[sampleUnit("01","External replacement")]}));
 await assert.rejects(f.get(packetTarget),e=>e.status===409);
 assert.equal((await browserRead(f,"grammar3/rapid")).status,409);
 assert.equal((await f.call("get_print_packet_change_history",{change_id:a.id})).active_verified,false);
});
test("new known packet and new Grammar III unit add with exact revisions, restore leaves private history objects",async t=>{
 const f=await fixture(t),tgt={kind:"grammar3",series_key:"units"};
 const missing=await f.get(tgt);assert.equal(missing.available,false);
 const p=await packetPreview(f,tgt,{packet:{version:1,units:[sampleUnit()]}},"add",missing.revision);
 const a=await packetApply(f,p);assert.equal(a.active_verified,true);
 const second={...tgt,test_no:2};
 assert.equal((await f.get(second)).unit,null);
 const q=await packetPreview(f,second,{unit:sampleUnit("02","New unit")},"add");
 const added=await packetApply(f,q);assert.equal((await f.get(second)).unit.title,"New unit");
 await assert.rejects(f.call("prepare_print_packet_restore",{change_id:a.id,reason:"Later edit"}),e=>e.status===409);
 const undoUnit=await f.call("prepare_print_packet_restore",{change_id:added.id,reason:"Restore previous unit set"});
 await packetApply(f,undoUnit);
 assert.equal((await f.get(second)).unit,null);
 // The previous activation ID is intentionally not resurrected, preventing
 // ABA even when the visible content is identical to the first publication.
 await assert.rejects(f.call("prepare_print_packet_restore",{change_id:a.id,reason:"Activation no longer current"}),e=>e.status===409);
});
test("Reading I interpretation legacy source is exact, one round overlay matches the real browser route and restores",async t=>{
 const f=await fixture(t);
 const series="english-interpretation-basic",filename="works-reading1-english-basic-10.json";
 const packet={version:1,series,edition:"basic",rounds:Array.from({length:10},(_,i)=>({round:i+1,questions:Array.from({length:4},(_,j)=>({
  no:i*4+j+1,body:"Birds fly.",marked:"Birds fly.",roles:[{start:0,end:5,label:"S"},{start:6,end:9,label:"V"}],translation:"鳥が飛ぶ。",points:["主語と動詞。"]
 }))}))};
 const raw=JSON.stringify(packet),folder=crypto.randomUUID(),id=crypto.randomUUID();
 await f.env.MATERIALS_DB.prepare("INSERT INTO material_folders(id,name,parent_id) VALUES(?,'テスト印刷・長文Ⅰデータ',NULL)").bind(folder).run();
 await f.env.MATERIALS_DB.prepare("INSERT INTO material_files(id,folder_id,name,object_key,size) VALUES(?,?,?,?,?)").bind(id,folder,filename,"materials/"+id,new TextEncoder().encode(raw).length).run();
 await f.env.MATERIALS_BUCKET.put("materials/"+id,raw);
 const target={kind:"reading1",series_key:series,test_no:1};
 const before=await f.get(target);assert.equal(before.storage,"legacy_material_file");
 assert.equal((await browserRead(f,"reading1/"+series)).status,404); // no managed version, UI retains legacy fallback
 const unit=structuredClone(before.unit);unit.questions[0].translation="飛ぶ鳥。";
 const p=await packetPreview(f,target,{unit});const a=await packetApply(f,p);
 assert.equal(a.active_verified,true);
 const browser=await browserRead(f,"reading1/"+series);assert.equal(browser.status,200);
 const result=await browser.json();assert.equal(result.edition,"basic");assert.equal(result.packet.rounds[0].questions[0].translation,"飛ぶ鳥。");
 assert.equal(result.packet.rounds[1].questions[0].translation,"鳥が飛ぶ。");
 assert.equal(await (await f.env.MATERIALS_BUCKET.get("materials/"+id)).text(),raw);
 const badUnit=structuredClone(unit);badUnit.questions[0].roles[0].end=999;
 await assert.rejects(packetPreview(f,target,{unit:badUnit}),e=>e.status===400);
 const restore=await f.call("prepare_print_packet_restore",{change_id:a.id,reason:"Restore previous reading source"});
 await packetApply(f,restore);
 assert.equal((await browserRead(f,"reading1/"+series)).status,404);assert.equal((await f.get(target)).unit.questions[0].translation,"鳥が飛ぶ。");
});
