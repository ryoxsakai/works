import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare} from "miniflare";
import worker from "../src/index.js";

const ALLOWED_ORIGIN="https://works.example.test", SESSION_SECRET="synthetic-chart-test-secret", ALLOWED_EMAIL="owner@example.test";
const endpoint=ALLOWED_ORIGIN+"/api/student-chart-headings";
async function token(claims={}) {
  const payload=Buffer.from(JSON.stringify({email:ALLOWED_EMAIL,exp:Date.now()+600000,...claims})).toString("base64url");
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(SESSION_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return payload+"."+Buffer.from(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(payload))).toString("base64url");
}
async function setup(t) {
  const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response(null)}}",compatibilityDate:"2026-08-01",d1Databases:{DB:"chart-headings"}});
  t.after(()=>mf.dispose());
  const env={DB:await mf.getD1Database("DB"),ALLOWED_ORIGIN,SESSION_SECRET,ALLOWED_EMAIL};
  const bearer=await token();
  const call=(path,method="GET",input,extra={})=>worker.fetch(new Request(endpoint+path,{method,headers:{Authorization:"Bearer "+bearer,Origin:ALLOWED_ORIGIN,"Content-Type":"application/json",...extra},body:input===undefined?undefined:JSON.stringify(input)}),env);
  const query=(group,name)=>"?"+new URLSearchParams({group,name});
  return {env,call,query};
}
const input={group:"教室A",name:"サンプル生徒",revision:0,title:"個別レポート",print_name:"印刷氏名"};
test("browser login and same-origin only; defaults and atomic revisions isolated by group and name",async t=>{
  const {env,call,query}=await setup(t);
  const q=query(input.group,input.name);
  assert.equal((await call(q,"GET",undefined,{Authorization:""})).status,401);
  assert.equal((await call(q,"GET",undefined,{Authorization:"Bearer "+await token({scope:"schedule:read"})})).status,401);
  assert.equal((await call("","PUT",input,{Origin:"https://wrong.example.test"})).status,403);
  assert.equal((await call("","PUT",{...input,title:"x".repeat(73)})).status,400);
  assert.equal((await call("","PUT",{...input,print_name:24})).status,400);
  assert.equal((await call("","POST",input)).status,405);
  const read=await call(q);
  assert.equal(read.headers.get("Cache-Control"),"private, no-store");
  assert.deepEqual(await read.json(),{title:null,print_name:null,revision:0});
  assert.equal(await env.DB.prepare("SELECT name FROM sqlite_master WHERE name='student_chart_headings'").first(),null);
  const contenders=await Promise.all(["A","B"].map(title=>call("","PUT",{...input,title})));
  assert.deepEqual(contenders.map(x=>x.status).sort(),[200,409]);
  const initial=await contenders.find(x=>x.ok).json();
  assert.equal(initial.revision,1);
  assert.deepEqual(await (await call(q)).json(),initial);
  for(const other of [query("別教室",input.name),query(input.group,"別生徒")]) assert.deepEqual(await (await call(other)).json(),{title:null,print_name:null,revision:0});
  const updates=await Promise.all([null,"新しい見出し"].map(title=>call("","PUT",{...input,revision:1,title})));
  assert.deepEqual(updates.map(x=>x.status).sort(),[200,409]);
  assert.equal((await call("","PUT",{...input,revision:1})).status,409);
  const reset=await call("","PUT",{...input,revision:2,title:null,print_name:null});
  assert.deepEqual(await reset.json(),{title:null,print_name:null,revision:3});
});
