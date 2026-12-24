import {DatabaseSync} from "node:sqlite";
import fs from "node:fs";
import {createHash} from "node:crypto";
import {callPrintIntegration} from "../src/print-integration-mcp.js";

function database(migrations) {
  const db=new DatabaseSync(":memory:");
  for(const file of migrations) db.exec(fs.readFileSync(new URL("../"+file,import.meta.url),"utf8"));
  const wrapper={prepare(sql) {
    const statement=db.prepare(sql);
    return {
      bind(...values) {return {all:async()=>({results:statement.all(...values)}),first:async()=>statement.get(...values)??null};},
      all:async()=>({results:statement.all()}),first:async()=>statement.get()??null
    };
  }};
  return {db,wrapper};
}
const word2={book:"target-head",range:"01",directions:["語義","空所","頭文字","選択"],matching:Array.from({length:8},(_,i)=>"dummy "+i),meanings:Array.from({length:8},(_,i)=>"意味"+i),context:Array.from({length:4},()=>["The ","fixture"," moves.",false,false]),initial:Array(4).fill("Example"),choice:Array.from({length:4},()=>["Which?",["one","two","three","four"]]),keys:{matching:"abcdefgh",context:Array(4).fill("fixture"),initial:Array(4).fill("Example"),choice:"abcd"}};
const grammar3={version:1,units:[{id:"01",title:"合成テスト",order:"We [ read / books ] every day.",orderKey:"We read books every day.",items:Array.from({length:10},()=>({ja:"私は本を読む。",en:"I {{r}} books.",key:"read"}))}]};
const reading={version:1,series:"basic-interpretation",edition:"standard",rounds:Array.from({length:25},(_,i)=>({round:i+1,questions:Array.from({length:4},(_,j)=>({no:i*4+j+1,body:"I read books.",marked:"I read books.",roles:[{start:0,end:1,label:"S"},{start:2,end:6,label:"V"},{start:7,end:12,label:"O"}],translation:"私は本を読む。",points:["SVOの例"]}))}))};

export function createPrintFixture() {
  const {db,wrapper:DB}=database(["migrations/0002_test_print.sql","migrations/word-book-sections.sql","migrations/0003_fixed_grammar_tests.sql","migrations/0006_fixed_word2_tests.sql"]);
  db.exec("INSERT INTO word_books(id,name) VALUES(10,'Target 1900 Fixture'),(11,'文法ポイント集'); INSERT INTO word_book_sections(book_id,section_no,first_no,last_no) VALUES(10,1,1,120),(11,2,1,1); INSERT INTO grammar_books(id,name) VALUES(20,'Fixture Grammar'); INSERT INTO grammar_units(id,book_id,name) VALUES(49,20,'Fixture Unit'); INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready) VALUES(1,'random-review-basic','Fixture',1,1,1); INSERT INTO fixed_grammar_sections(id,test_id,position,directions) VALUES(1,1,1,'Choose');");
  const word=db.prepare("INSERT INTO word_entries(book_id,no,headword,meaning) VALUES(?,?,?,?)");
  for(let i=1;i<=120;i++)word.run(10,i,"word "+i,"合成語義"+i);
  word.run(11,1,"translate A ( ) B","into／AをBに翻訳する");
  const grammar=db.prepare("INSERT INTO grammar_questions(unit_id,no,question,choices,answer,explanation) VALUES(?,?,?,?,?,?)");
  for(let i=1;i<=20;i++)grammar.run(49,i,"A ( ) book.",JSON.stringify(["blue","red","green","black"]),"1","簡単な説明");
  db.prepare("INSERT INTO fixed_grammar_questions(test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation) VALUES(1,1,1,1,'choice','A ( ) book.',?,1,'blue','Explanation')").run(JSON.stringify(["blue","red"]));
  db.prepare("INSERT INTO fixed_word2_tests(book_key,range_no,payload,ready) VALUES('target-head',1,?,1)").run(JSON.stringify(word2));
  const {db:materials,wrapper:MATERIALS_DB}=database(["material-schema.sql"]);
  const folder="00000000-0000-4000-8000-000000000001",file="00000000-0000-4000-8000-000000000002",pdfId="00000000-0000-4000-8000-000000000003";
  materials.prepare("INSERT INTO material_folders(id,name) VALUES(?,?)").run(folder,"テスト印刷・長文Ⅰデータ");
  const readingJson=JSON.stringify(reading), pdf="%PDF-1.7\nSynthetic test\n%%EOF";
  materials.prepare("INSERT INTO material_files(id,folder_id,name,object_key,size,mime_type) VALUES(?,?,?,?,?,?)").run(file,folder,"works-reading1-english-standard-25.json","materials/"+file,Buffer.byteLength(readingJson),"application/json");
  materials.prepare("INSERT INTO material_files(id,folder_id,name,object_key,size,mime_type) VALUES(?,?,?,?,?,?)").run(pdfId,null,"fixture.pdf","materials/"+pdfId,Buffer.byteLength(pdf),"application/pdf");
  const objects=new Map([["print-private-v1/grammar3-review-v1.json",JSON.stringify(grammar3)],["materials/"+file,readingJson],["materials/"+pdfId,pdf]]);
  const MATERIALS_BUCKET={async get(key,{range}={}){const value=objects.get(key);if(value===undefined)return null;const body=new Response(range?value.slice(range.offset,range.offset+range.length):value).body;return {body,size:Buffer.byteLength(value),etag:"fixture",json:async()=>JSON.parse(value), text:async()=>value};}};
  const env={DB,MATERIALS_DB,MATERIALS_BUCKET,WORKS_PRINT_MANAGEMENT_ENABLED:"true",WORKS_MATERIAL_MANAGEMENT_ENABLED:"true",WORKS_PRIVATE_PRINT_PACKETS:"1",ALLOWED_EMAIL:"owner@example.test",ALLOWED_ORIGIN:"https://works.example.test"};
  const auth={scope:"print:read",fid:"isolated-fixture",email:env.ALLOWED_EMAIL};
  function activateReadingOverlay(){
    const packet=structuredClone(reading);
    packet.rounds[24].questions[0].translation="新しい合成版";
    const raw=JSON.stringify(packet),sha=text=>createHash("sha256").update(text).digest("hex");
    const hash=sha(raw),base_revision=sha(JSON.stringify(["legacy_material_file",file,"standard",sha(readingJson)]));
    objects.set("print-management-v1/packets/"+hash+".json",raw);
    db.exec("CREATE TABLE IF NOT EXISTS mcp_print_packet_pointers(id TEXT PRIMARY KEY,pointer TEXT NOT NULL)");
    db.prepare("INSERT INTO mcp_print_packet_pointers(id,pointer) VALUES(?,?)").run("reading1/basic-interpretation",JSON.stringify({sha256:hash,size:Buffer.byteLength(raw),edition:"standard",base_revision,activation:crypto.randomUUID()}));
    return {packet,changeBase:()=>{const changed=structuredClone(reading);changed.rounds[24].questions[0].translation="異なる合成版";const r=JSON.stringify(changed);objects.set("materials/"+file,r);materials.prepare("UPDATE material_files SET size=? WHERE id=?").run(Buffer.byteLength(r),file);}};
  }
  return {env,auth,db,materials,pdfId,activateReadingOverlay,prepare:args=>callPrintIntegration(env,"prepare_works_test_print",args,auth),close:()=>{db.close();materials.close();}};
}
