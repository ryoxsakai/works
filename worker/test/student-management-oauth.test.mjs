import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import worker from "../src/index.js";
import { hash } from "../src/oauth-refresh.js";
import { studentManagementTools, studentManagementReadTools } from "../src/student-management-mcp.js";

const origin="https://new-student.example.test", callback="https://app.example.test/callback";
const catalog="/api/student-management/catalog/mcp", manage="/api/student-management/manage/mcp";
const baseRoute=scope=>scope==="students:read"?catalog:manage;

test("fresh student grants are isolated, expressly consented, resource-bound, revocable and not upgradeable",async t=>{
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('fixture')}}",compatibilityDate:"2026-08-01",d1Databases:{DB:"new-student-fixture"}});
 t.after(()=>mf.dispose());
 const env={DB:await mf.getD1Database("DB"),ALLOWED_ORIGIN:origin,ALLOWED_EMAIL:"owner@example.test",SESSION_SECRET:"synthetic-secret",WORKS_API_KEY:"synthetic-key",WORKS_STUDENT_MANAGEMENT_ENABLED:"true",WORKS_PRINT_MANAGEMENT_ENABLED:"true",PRINT_MCP_WRITE_ENABLED:"true",PRINT_GRAMMAR1_IMPORT_ENABLED:"true"};
 for(const sql of [
    "CREATE TABLE students(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,calendar_tag TEXT,created_at TEXT DEFAULT 'seed')",
    "CREATE TABLE student_prefs(name TEXT PRIMARY KEY,print_name TEXT,memo TEXT,updated_at TEXT)",
    "CREATE TABLE goals(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,category TEXT NOT NULL,text TEXT NOT NULL,completed INTEGER DEFAULT 0,sort_order INTEGER DEFAULT 0,created_at TEXT DEFAULT 'seed')",
    "CREATE TABLE candidate_schools(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,school_name TEXT NOT NULL,school_type TEXT NOT NULL,rank INTEGER,created_at TEXT DEFAULT 'seed')",
    "CREATE TABLE materials(id INTEGER PRIMARY KEY,name TEXT,sort_order INTEGER)",
    "CREATE TABLE material_chapters(id INTEGER PRIMARY KEY,material_id INTEGER,name TEXT,sort_order INTEGER)",
    "CREATE TABLE student_materials(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,material_id INTEGER NOT NULL,sort_order INTEGER DEFAULT 0,created_at TEXT DEFAULT 'seed')",
    "CREATE TABLE chapter_progress(name TEXT NOT NULL,chapter_id INTEGER NOT NULL,completed INTEGER,updated_at TEXT,PRIMARY KEY(name,chapter_id))",
    "INSERT INTO students(name,calendar_tag) VALUES('Synthetic student','Synthetic key')",
    "INSERT INTO student_prefs VALUES('Synthetic key',NULL,'Original approach','old')"
 ]) await env.DB.prepare(sql).run();
 const request=(path,options={},override={})=>worker.fetch(new Request(origin+path,{...options,headers:{"CF-Connecting-IP":"192.0.2.17",...(options.headers||{})}}),{...env,...override});
 const rpc=(path,method,params,token,override={})=>request(path,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})},override);
 const registration=await request("/oauth/register",{method:"POST",body:JSON.stringify({redirect_uris:[callback]})});
 const {client_id}=await registration.json();
 assert.ok(client_id);
 const verifier="synthetic-verifier-at-least-forty-three-characters-long";
 const base={response_type:"code",client_id,redirect_uri:callback,code_challenge:await hash(verifier),code_challenge_method:"S256",state:"fixture"};
 async function form(scope,resource=origin+baseRoute(scope),override={}){
   const params=new URLSearchParams({...base,scope,...(resource?{resource}:{})});
   const response=await request("/oauth/authorize?"+params,{},override);
   const text=await response.text();
   if(response.status!==200)return {status:response.status,text};
   params.set("csrf_token",text.match(/name="csrf_token" value="([^"]+)"/)[1]);
   params.set("scope",text.match(/name="scope" value="([^"]+)"/)[1]);
   const cookie=response.headers.getSetCookie().find(x=>x.startsWith("__Host-works_mcp_csrf=")).split(";")[0];
   return {status:response.status,text,params,cookie};
 }
 const approve=(f,consent={allow_print_management:"1"})=>request("/oauth/authorize",{method:"POST",headers:{Origin:origin,Cookie:f.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...Object.fromEntries(f.params),api_key:env.WORKS_API_KEY,...consent}).toString()});
 const exchange=(code,resource,extra={})=>request("/oauth/token",{method:"POST",body:new URLSearchParams({grant_type:"authorization_code",client_id,redirect_uri:callback,code_verifier:verifier,code,...(resource?{resource}:{}),...extra}).toString()});
 async function authorize(scope,resource=origin+baseRoute(scope),consent={allow_print_management:"1"}) {
   const f=await form(scope,resource);assert.equal(f.status,200,f.text);
   const a=await approve(f,consent);assert.equal(a.status,302,await a.text());
   const code=new URL(a.headers.get("Location")).searchParams.get("code");
   const token=await exchange(code,resource);assert.equal(token.status,200);
   return token.json();
 }
 const refresh=(tokens,resource,scope)=>request("/oauth/token",{method:"POST",body:new URLSearchParams({grant_type:"refresh_token",client_id,refresh_token:tokens.refresh_token,...(resource?{resource}:{}),...(scope?{scope}:{})}).toString()});
 const ordinaryMetadata=await (await request("/.well-known/oauth-protected-resource")).json();
 assert.ok(!ordinaryMetadata.scopes_supported.includes("students:read") && !ordinaryMetadata.scopes_supported.includes("students:manage"));
 for(const [path,scope] of [[catalog,"students:read"],[manage,"students:manage"]]){
   const metadata=await (await request("/.well-known/oauth-protected-resource"+path)).json();
   assert.deepEqual(metadata.scopes_supported,[scope]);
   assert.equal(metadata.resource,origin+path);
   const unsigned=await rpc(path,"tools/call",{name:"arbitrary",arguments:{}});
   assert.equal(unsigned.status,401);
   assert.match(unsigned.headers.get("www-authenticate"),new RegExp(scope));
   const disabled=await rpc(path,"tools/list",{},null,{WORKS_STUDENT_MANAGEMENT_ENABLED:undefined});assert.equal(disabled.status,404);
 }
 const reads=studentManagementReadTools.map(x=>x.name);
 const writes=studentManagementTools.map(x=>x.name).filter(n=>!reads.includes(n));
 assert.ok(reads.length && writes.length);
 assert.deepEqual((await (await rpc(catalog,"tools/list",{})).json()).result.tools.map(x=>x.name),reads);
 assert.deepEqual((await (await rpc(manage,"tools/list",{})).json()).result.tools.map(x=>x.name),studentManagementTools.map(x=>x.name));
 assert.equal((await form("students:manage",origin+catalog)).status,400);
 assert.equal((await form("schedule:read students:manage",origin+manage)).status,400);
 assert.equal((await form("students:manage",null)).status,400);
 assert.equal((await form("students:manage",origin+manage,{WORKS_STUDENT_MANAGEMENT_ENABLED:undefined})).status,400);
 const f=await form("students:manage");assert.equal(f.status,200);assert.match(f.text,/allow_print_management/);
 assert.match(f.text,/生徒情報の閲覧・差分確認済み編集/);
 assert.equal((await approve(f,{})).status,403);
 const read=await authorize("students:read");
 const write=await authorize("students:manage");
 const legacy=await authorize("print:write",origin+"/api/print/mcp",{allow_print_write:"1"});
 const oldSchedule=await authorize("schedule:read",origin+"/mcp",{});
 const oldPrint=await authorize("print:manage",origin+"/api/print/manage/mcp");
 assert.equal(read.scope,"students:read");
 const profile={profile_key:"Synthetic key",student_id:1};
 const actual=await rpc(catalog,"tools/call",{name:"get_managed_student_profile",arguments:profile},read.access_token);
 assert.equal(actual.status,200);
 const actualBody=await actual.json();assert.equal(actualBody.result.isError,false,JSON.stringify(actualBody));
 assert.equal(actualBody.result.structuredContent.lesson_approach,"Original approach");
 assert.equal(write.scope,"students:manage");
 const scopedCall=async(name,args)=>{
   const res=await rpc(manage,"tools/call",{name,arguments:args},write.access_token);
   assert.equal(res.status,200);
   const payload=await res.json();assert.equal(payload.result.isError,false,JSON.stringify(payload));
   return payload.result.structuredContent;
 };
 const state=await scopedCall("get_managed_student_profile",profile);
 const plan=await scopedCall("preview_managed_student_updates",{...profile,revision:state.revision,shared_name_acknowledged:true,changes:[{kind:"lesson_approach",text:"Synthetic updated"}]});
 assert.equal((await scopedCall("get_managed_student_profile",profile)).lesson_approach,"Original approach");
 const changed=await scopedCall("apply_managed_student_updates",{profile_key:profile.profile_key,preview_id:plan.preview_id,proposal_hash:plan.proposal_hash,confirm:true});
 const now=await scopedCall("get_managed_student_profile",profile);
 assert.equal(now.lesson_approach,"Synthetic updated");
 const inverse=await scopedCall("preview_managed_student_restore",{...profile,revision:now.revision,shared_name_acknowledged:true,change_id:changed.id});
 await scopedCall("apply_managed_student_updates",{profile_key:profile.profile_key,preview_id:inverse.preview_id,proposal_hash:inverse.proposal_hash,confirm:true});
 assert.equal((await scopedCall("get_managed_student_profile",profile)).lesson_approach,"Original approach");
 for(const old of [legacy,oldSchedule,oldPrint]){
   assert.equal((await rpc(catalog,"tools/call",{name:reads[0]},old.access_token)).status,401);
   assert.equal((await rpc(manage,"tools/call",{name:writes[0]},old.access_token)).status,401);
 }
 assert.equal((await rpc(manage,"tools/call",{name:writes[0]},read.access_token)).status,401);
 assert.equal((await rpc("/mcp","tools/call",{name:"get_schedule"},write.access_token)).status,401);
 assert.equal((await rpc("/api/print/mcp","tools/call",{name:"get_print_grammar_questions"},write.access_token)).status,401);
 assert.equal((await (await rpc(catalog,"tools/call",{name:writes[0]},read.access_token)).json()).error.code,-32602);
 assert.equal((await refresh(read,origin+manage)).status,400);
 assert.equal((await refresh(read,null)).status,400);
 assert.equal((await refresh(read,origin+catalog,"students:manage")).status,400);
 const rotated=await refresh(read,origin+catalog);
 assert.equal(rotated.status,200);assert.equal((await rotated.json()).scope,"students:read");
 assert.equal((await request("/oauth/revoke",{method:"POST",body:new URLSearchParams({client_id,token:write.refresh_token}).toString()})).status,200);
 assert.equal((await rpc(manage,"tools/call",{name:reads[0]},write.access_token)).status,401);
});
