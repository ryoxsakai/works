import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {callGrammar1Import as call} from "../src/print-grammar1-import.js";
const names = ["get_print_grammar1_catalog","preview_print_grammar1_import","apply_print_grammar1_import"];
function fixture(){
 const sqlite=new DatabaseSync(":memory:");
 sqlite.exec(`CREATE TABLE grammar_books(id INTEGER PRIMARY KEY, name TEXT, sort_order INTEGER);
 CREATE TABLE grammar_units(id INTEGER PRIMARY KEY, book_id INTEGER, name TEXT, sort_order INTEGER);
 CREATE TABLE grammar_questions(id INTEGER PRIMARY KEY, unit_id INTEGER, no INTEGER, type TEXT, question TEXT, choices TEXT, answer TEXT, explanation TEXT, UNIQUE(unit_id,no));
 INSERT INTO grammar_books VALUES(1,'Other',1),(5,'文法例文集',3);`);
 const db={
   prepare(sql){
    function stmt(vals){return {run:()=>sqlite.prepare(sql).run(...vals),first:async()=>sqlite.prepare(sql).get(...vals),bind:(...args)=>stmt(args)};}
    return stmt([]);
   },
   async batch(stmts){
    sqlite.exec("BEGIN");
    try {const res=stmts.map(s=>s.run());sqlite.exec("COMMIT");return res;}
    catch(e){sqlite.exec("ROLLBACK");throw e;}
   }
 };
 const env={DB:db,PRINT_GRAMMAR1_IMPORT_ENABLED:"true",ALLOWED_EMAIL:"synthetic@example.test"};
 const auth={email:env.ALLOWED_EMAIL,scope:"print:grammar1-import",fid:"synthetic"};
 return {sqlite,env,auth,go:(i,a={},token=auth)=>call(env,names[i],a,token)};
}
const q=(n=1)=>({no:n,question:`A fox （　） near tree ${n}.`,choices:["walks","stroll","stop","runs into"],answer:1,translation:"キツネが木の近くを歩く。",explanation:"四択の例です。"});
const data=(n=2,count=1)=>({chapter:n,title:`架空の章${n}`,questions:Array.from({length:count},(_,i)=>q(i+1))});
const input=(...chapters)=>({chapters});
const submit=(d,p)=>d.go(2,{confirm:true,preview_id:p.preview_id});
test("existing book, 71 synthetic questions, replay, catalog readback, unchanged retry",async()=>{
 const d=fixture();
 const args=input(data(2,13),data(15,33),data(16,25));
 const p=await d.go(1,args);
 assert.deepEqual((await d.go(0)).chapters,[]);
 const out=await submit(d,p);
 assert.deepEqual(out.catalog.chapters.map(c=>c.count),[13,33,25]);
 assert.deepEqual(out.catalog.chapters.map(c=>c.content_hash),p.chapters.map(c=>c.content_hash));
 assert.equal((await submit(d,p)).replayed,true);
 const pp=await d.go(1,args);
 assert.deepEqual(pp.chapters.map(c=>c.action),["unchanged","unchanged","unchanged"]);
 await submit(d,pp);
 assert.equal(d.sqlite.prepare("SELECT count(*) AS n FROM grammar_questions").get().n,71);
 assert.equal(d.sqlite.prepare("SELECT id FROM grammar_books WHERE name='Other'").get().id,1);
});
test("narrow scope, owner, family, flag, explicit confirm, malformed payload",async()=>{
 const d=fixture(), args=input(data());
 for(const token of [{...d.auth,scope:"print:write"},{...d.auth,email:"x@example.test"},{...d.auth,fid:null}])
  await assert.rejects(d.go(1,args,token),{status:403});
 d.env.PRINT_GRAMMAR1_IMPORT_ENABLED="false";
 await assert.rejects(d.go(1,args),{status:403});
 d.env.PRINT_GRAMMAR1_IMPORT_ENABLED="true";
 const p=await d.go(1,args);
 await assert.rejects(d.go(2,{confirm:false,preview_id:p.preview_id}),{status:400});
 await assert.rejects(d.go(2,{confirm:true,preview_id:p.preview_id},{...d.auth,fid:"different"}),{status:404});
 for(const patch of [{answer:5},{choices:["Same","same","Other","Different"]},{question:"<script>"}]){
  const a=input(data()); Object.assign(a.chapters[0].questions[0],patch);
  await assert.rejects(d.go(1,a),{status:400});
 }
 await assert.rejects(d.go(1,input(data(2,51),data(3,50))),{status:400});
});
test("concurrency, conflicting chapter, expiration and batch failure do not partially write",async()=>{
 const d=fixture(), args=input(data(),data(3));
 const p=await d.go(1,args);
 const other=await d.go(1,input(data(7)));
 await submit(d,other);
 await assert.rejects(submit(d,p),{status:409});
 const r=await d.go(1,args);
 d.sqlite.exec(`CREATE TRIGGER reject_artificial BEFORE INSERT ON grammar_questions WHEN NEW.unit_id IN (SELECT id FROM grammar_units WHERE sort_order=3) BEGIN SELECT RAISE(ABORT,'synthetic'); END`);
 await assert.rejects(submit(d,r),{status:500});
 assert.deepEqual((await d.go(0)).chapters.map(c=>c.chapter),[7]);
 d.sqlite.exec("DROP TRIGGER reject_artificial");
 await submit(d,r);
 await assert.rejects(d.go(1,input({...data(3),title:"別の題名"})),{status:409});
 const x=await d.go(1,input(data(8)));
 d.sqlite.prepare("UPDATE mcp_print_grammar1_import_preview SET expires=1 WHERE id=?").run(x.preview_id);
 await assert.rejects(submit(d,x),{status:404});
 assert.deepEqual((await d.go(0)).chapters.map(c=>c.chapter),[2,3,7]);
});
