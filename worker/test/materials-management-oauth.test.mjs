import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import worker from "../src/index.js";
import { hash } from "../src/oauth-refresh.js";
import { materialPrintIntegrationTools } from "../src/print-integration-mcp.js";
import { materialsManagementTools, materialsManagementReadTools } from "../src/materials-management-mcp.js";

const origin="https://new-material.example.test", callback="https://app.example.test/callback";
const catalog="/api/material-library/catalog/mcp", manage="/api/material-library/manage/mcp";
const baseRoute=scope=>scope==="materials:read"?catalog:manage;

test("fresh material grants are isolated, expressly consented, resource-bound, revocable and not upgradeable",async t=>{
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('fixture')}}",compatibilityDate:"2026-08-01",d1Databases:{DB:"new-material-fixture",MATERIALS_DB:"new-material-db"},r2Buckets:{MATERIALS_BUCKET:"new-material-fixture"}});
 t.after(()=>mf.dispose());
 const env={DB:await mf.getD1Database("DB"),MATERIALS_DB:await mf.getD1Database("MATERIALS_DB"),MATERIALS_BUCKET:await mf.getR2Bucket("MATERIALS_BUCKET"),ALLOWED_ORIGIN:origin,ALLOWED_EMAIL:"owner@example.test",SESSION_SECRET:"synthetic-secret",WORKS_API_KEY:"synthetic-key",WORKS_MATERIAL_MANAGEMENT_ENABLED:"true",WORKS_PRINT_MANAGEMENT_ENABLED:"true",PRINT_MCP_WRITE_ENABLED:"true",PRINT_GRAMMAR1_IMPORT_ENABLED:"true"};
 await env.MATERIALS_DB.batch([
    env.MATERIALS_DB.prepare("CREATE TABLE material_folders(id TEXT PRIMARY KEY,name TEXT NOT NULL,parent_id TEXT,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT(datetime('now')))"),
    env.MATERIALS_DB.prepare("CREATE TABLE material_files(id TEXT PRIMARY KEY,folder_id TEXT,name TEXT NOT NULL,object_key TEXT NOT NULL UNIQUE,mime_type TEXT,size INTEGER NOT NULL DEFAULT 0,sort_order INTEGER NOT NULL DEFAULT 0,material_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT(datetime('now')))"),
    env.MATERIALS_DB.prepare("INSERT INTO material_folders(id,name) VALUES('a0000000-0000-4000-8000-000000000001','Synthetic folder')")
 ]);
 const pdfId="b0000000-0000-4000-8000-000000000001", pdf="%PDF-1.7\nSynthetic example\n%%EOF";
 await env.MATERIALS_DB.prepare("INSERT INTO material_files(id,name,folder_id,object_key,mime_type,size) VALUES(?,?,?,?,?,?)").bind(pdfId,"fixture.pdf","a0000000-0000-4000-8000-000000000001","materials/"+pdfId,"application/pdf",Buffer.byteLength(pdf)).run();
 await env.MATERIALS_BUCKET.put("materials/"+pdfId,pdf);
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
 assert.ok(!ordinaryMetadata.scopes_supported.includes("materials:read") && !ordinaryMetadata.scopes_supported.includes("materials:manage"));
 for(const [path,scope] of [[catalog,"materials:read"],[manage,"materials:manage"]]){
   const metadata=await (await request("/.well-known/oauth-protected-resource"+path)).json();
   assert.deepEqual(metadata.scopes_supported,[scope]);
   assert.equal(metadata.resource,origin+path);
   const unsigned=await rpc(path,"tools/call",{name:"arbitrary",arguments:{}});
   assert.equal(unsigned.status,401);
   assert.match(unsigned.headers.get("www-authenticate"),new RegExp(scope));
   const disabled=await rpc(path,"tools/list",{},null,{WORKS_MATERIAL_MANAGEMENT_ENABLED:undefined});assert.equal(disabled.status,404);
 }
 const reads=[...materialsManagementReadTools,...materialPrintIntegrationTools].map(x=>x.name);
 const writes=materialsManagementTools.map(x=>x.name).filter(n=>!reads.includes(n));
 assert.ok(reads.length && writes.length);
 assert.deepEqual((await (await rpc(catalog,"tools/list",{})).json()).result.tools.map(x=>x.name),reads);
 assert.deepEqual((await (await rpc(manage,"tools/list",{})).json()).result.tools.map(x=>x.name),[...materialsManagementTools,...materialPrintIntegrationTools].map(x=>x.name));
 assert.equal((await form("materials:manage",origin+catalog)).status,400);
 assert.equal((await form("schedule:read materials:manage",origin+manage)).status,400);
 assert.equal((await form("materials:manage",null)).status,400);
 assert.equal((await form("materials:manage",origin+manage,{WORKS_MATERIAL_MANAGEMENT_ENABLED:undefined})).status,400);
 const f=await form("materials:manage");assert.equal(f.status,200);assert.match(f.text,/allow_print_management/);
 assert.match(f.text,/非公開の教材PDFとフォルダの閲覧・登録・置換/);
 assert.equal((await approve(f,{})).status,403);
 const read=await authorize("materials:read");
 const write=await authorize("materials:manage");
 const legacy=await authorize("print:write",origin+"/api/print/mcp",{allow_print_write:"1"});
 const oldSchedule=await authorize("schedule:read",origin+"/mcp",{});
 const oldPrint=await authorize("print:manage",origin+"/api/print/manage/mcp");
 assert.equal(read.scope,"materials:read");
 const actual=await rpc(catalog,"tools/call",{name:"list_material_pdf_folders",arguments:{folder_id:null}},read.access_token);
 assert.equal(actual.status,200);
 const actualBody=await actual.json();assert.equal(actualBody.result.isError,false,JSON.stringify(actualBody));
 assert.equal(actualBody.result.structuredContent.folders[0].name,"Synthetic folder");
 const pdfPreview=await rpc(catalog,"tools/call",{name:"prepare_works_material_print",arguments:{file_id:pdfId,settings:{layout:"N",paper:"A4",up:1,sides:"S"}}},read.access_token);
 const pdfPreviewBody=await pdfPreview.json();assert.equal(pdfPreviewBody.result.isError,false,JSON.stringify(pdfPreviewBody));
 assert.equal(pdfPreviewBody.result.structuredContent.physical_print,false);
 assert.equal(write.scope,"materials:manage");
 const scopedCall=async(name,args)=>{
   const res=await rpc(manage,"tools/call",{name,arguments:args},write.access_token);
   assert.equal(res.status,200);
   const payload=await res.json();assert.equal(payload.result.isError,false,JSON.stringify(payload));
   return payload.result.structuredContent;
 };
 const plan=await scopedCall("prepare_material_pdf_change",{operation:"create_folder",folder_id:null,name:"Synthetic new"});
 assert.equal((await scopedCall("list_material_pdf_folders",{folder_id:null})).folders.length,1);
 const changed=await scopedCall("apply_material_pdf_change",{preview_id:plan.preview_id,diff_hash:plan.diff_hash,confirm:true});
 assert.equal(changed.verified,true);
 assert.equal((await scopedCall("list_material_pdf_folders",{folder_id:null})).folders.length,2);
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
 assert.equal((await refresh(read,origin+catalog,"materials:manage")).status,400);
 const rotated=await refresh(read,origin+catalog);
 assert.equal(rotated.status,200);assert.equal((await rotated.json()).scope,"materials:read");
 assert.equal((await request("/oauth/revoke",{method:"POST",body:new URLSearchParams({client_id,token:write.refresh_token}).toString()})).status,200);
 assert.equal((await rpc(manage,"tools/call",{name:reads[0]},write.access_token)).status,401);
});
