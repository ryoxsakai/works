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
test("private packet selection uses exact validators; legacy fallback is private and not editable",async t=>{
 const f=await fixture(t);
 const unit={id:"01",title:"Fixture",order:"A [sample phrase] ends.",orderKey:"A sample phrase ends.",
  items:Array.from({length:10},()=>({ja:"訳",en:"A {{s}} phrase.",key:"sample"}))};
 await f.env.MATERIALS_BUCKET.put("print-private-v1/grammar3-review-v1.json",JSON.stringify({version:1,units:[unit]}));
 const target={kind:"grammar3",series_key:"rapid",test_no:1};
 const got=await f.call("get_print_item",{target},read);assert.deepEqual(got.unit,unit);assert.equal(got.storage,"private_packet");assert.equal(got.editable,false);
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
