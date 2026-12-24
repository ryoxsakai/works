import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { readFile } from "node:fs/promises";
import worker from "../src/index.js";
import { hash } from "../src/oauth-refresh.js";
import { printIntegrationTools } from "../src/print-integration-mcp.js";
import { printManagementTools, printManagementReadTools } from "../src/print-management.js";

const origin="https://new-print.example.test", callback="https://app.example.test/callback";
const catalog="/api/print/catalog/mcp", manage="/api/print/manage/mcp";
const baseRoute=scope=>scope==="print:read"?catalog:manage;

test("fresh print grants are isolated, expressly consented, resource-bound, revocable and not upgradeable",async t=>{
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('fixture')}}",compatibilityDate:"2026-08-01",d1Databases:{DB:"new-print-fixture"}});
 t.after(()=>mf.dispose());
 const env={DB:await mf.getD1Database("DB"),ALLOWED_ORIGIN:origin,ALLOWED_EMAIL:"owner@example.test",SESSION_SECRET:"synthetic-secret",WORKS_API_KEY:"synthetic-key",WORKS_PRINT_MANAGEMENT_ENABLED:"true",PRINT_MCP_WRITE_ENABLED:"true",PRINT_GRAMMAR1_IMPORT_ENABLED:"true"};
 const migration=await readFile(new URL("../migrations/0002_test_print.sql",import.meta.url),"utf8");
 for(const sql of migration.replace(/^--.*$/gm,"").split(";").map(s=>s.trim()).filter(Boolean)) await env.DB.prepare(sql).run();
 await env.DB.prepare("CREATE TABLE word_book_sections(book_id INTEGER,section_no INTEGER,first_no INTEGER,last_no INTEGER)").run();
 await env.DB.prepare("INSERT INTO word_books(id,name) VALUES (1,'Synthetic vocabulary')").run();
 await env.DB.prepare("INSERT INTO word_entries(book_id,no,headword,meaning) VALUES(1,1,'example','例')").run();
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
 assert.ok(!ordinaryMetadata.scopes_supported.includes("print:read") && !ordinaryMetadata.scopes_supported.includes("print:manage"));
 for(const [path,scope] of [[catalog,"print:read"],[manage,"print:manage"]]){
   const metadata=await (await request("/.well-known/oauth-protected-resource"+path)).json();
   assert.deepEqual(metadata.scopes_supported,[scope]);
   assert.equal(metadata.resource,origin+path);
   const unsigned=await rpc(path,"tools/call",{name:"arbitrary",arguments:{}});
   assert.equal(unsigned.status,401);
   assert.match(unsigned.headers.get("www-authenticate"),new RegExp(scope));
   const disabled=await rpc(path,"tools/list",{},null,{WORKS_PRINT_MANAGEMENT_ENABLED:undefined});assert.equal(disabled.status,404);
 }
 const reads=[...printManagementReadTools,...printIntegrationTools].map(x=>x.name);
 const writes=printManagementTools.map(x=>x.name).filter(n=>!reads.includes(n));
 assert.ok(reads.length && writes.length);
 assert.deepEqual((await (await rpc(catalog,"tools/list",{})).json()).result.tools.map(x=>x.name),reads);
 assert.deepEqual((await (await rpc(manage,"tools/list",{})).json()).result.tools.map(x=>x.name),[...printManagementTools,...printIntegrationTools].map(x=>x.name));
 assert.equal((await form("print:manage",origin+catalog)).status,400);
 assert.equal((await form("schedule:read print:manage",origin+manage)).status,400);
 assert.equal((await form("print:manage",null)).status,400);
 assert.equal((await form("print:manage",origin+manage,{WORKS_PRINT_MANAGEMENT_ENABLED:undefined})).status,400);
 const f=await form("print:manage");assert.equal(f.status,200);assert.match(f.text,/allow_print_management/);
 assert.match(f.text,/テスト印刷の教材全般の閲覧と編集/);
 assert.equal((await approve(f,{})).status,403);
 const read=await authorize("print:read");
 const write=await authorize("print:manage");
 const legacy=await authorize("print:write",origin+"/api/print/mcp",{allow_print_write:"1"});
 const oldSchedule=await authorize("schedule:read",origin+"/mcp",{});
 assert.equal(read.scope,"print:read");
 const actual=await rpc(catalog,"tools/call",{name:"get_print_item",arguments:{target:{kind:"word1",book_id:1,no:1,sub_no:0}}},read.access_token);
 assert.equal(actual.status,200);
 const actualBody=await actual.json();assert.equal(actualBody.result.isError,false,JSON.stringify(actualBody));
 assert.match(JSON.stringify(actualBody.result.structuredContent),/example/);
 const print=await rpc(catalog,"tools/call",{name:"prepare_works_test_print",arguments:{raw:"WTEST1:V1:1:R1-1:A4P:S:0:N:BW:1-S-M-314"}},read.access_token);
 const printBody=await print.json();assert.equal(printBody.result.isError,false,JSON.stringify(printBody));
 assert.equal(printBody.result.structuredContent.physical_print,false);
 assert.equal(printBody.result.structuredContent.validation_level,"data_validated_not_rendered");
 assert.equal(write.scope,"print:manage");
 const target={kind:"word1",book_id:1,no:1,sub_no:0};
 const scopedCall=async(name,args,token=write.access_token)=>{
   const res=await rpc(manage,"tools/call",{name,arguments:args},token);
   assert.equal(res.status,200);
   const payload=await res.json();assert.equal(payload.result.isError,false,JSON.stringify(payload));
   return payload.result.structuredContent;
 };
 const state=await scopedCall("get_print_item",{target});
 const plan=await scopedCall("preview_print_changes",{reason:"Synthetic correction",edits:[{target,expected_revision:state.revision,operation:"update",changes:{meaning:"変更例"}}]});
 assert.equal((await scopedCall("get_print_item",{target})).value.meaning,"例");
 const changed=await scopedCall("apply_print_changes",{preview_id:plan.preview_id,proposal_hash:plan.proposal_hash,confirm:true});
 assert.equal((await scopedCall("get_print_item",{target})).value.meaning,"変更例");
 const prior=await scopedCall("get_print_change_history",{change_id:changed.id});assert.ok(prior.verification[0].matches_applied);
 const inverse=await scopedCall("prepare_print_restore",{change_id:changed.id,reason:"Restore fixture"});
 await scopedCall("apply_print_changes",{preview_id:inverse.preview_id,proposal_hash:inverse.proposal_hash,confirm:true});
 assert.equal((await scopedCall("get_print_item",{target})).value.meaning,"例");
 for(const old of [legacy,oldSchedule]){
   assert.equal((await rpc(catalog,"tools/call",{name:reads[0]},old.access_token)).status,401);
   assert.equal((await rpc(manage,"tools/call",{name:writes[0]},old.access_token)).status,401);
 }
 assert.equal((await rpc(manage,"tools/call",{name:writes[0]},read.access_token)).status,401);
 assert.equal((await rpc("/mcp","tools/call",{name:"get_schedule"},write.access_token)).status,401);
 assert.equal((await rpc("/api/print/mcp","tools/call",{name:"get_print_grammar_questions"},write.access_token)).status,401);
 assert.equal((await (await rpc(catalog,"tools/call",{name:writes[0]},read.access_token)).json()).error.code,-32602);
 assert.equal((await refresh(read,origin+manage)).status,400);
 assert.equal((await refresh(read,null)).status,400);
 assert.equal((await refresh(read,origin+catalog,"print:manage")).status,400);
 const rotated=await refresh(read,origin+catalog);
 assert.equal(rotated.status,200);assert.equal((await rotated.json()).scope,"print:read");
 assert.equal((await request("/oauth/revoke",{method:"POST",body:new URLSearchParams({client_id,token:write.refresh_token}).toString()})).status,200);
 assert.equal((await rpc(manage,"tools/call",{name:reads[0]},write.access_token)).status,401);
});
