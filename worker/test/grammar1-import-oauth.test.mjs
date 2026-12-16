import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import worker from "../src/index.js";
import { hash } from "../src/oauth-refresh.js";

const origin="https://grammar1.example.test";
const path="/api/print/grammar1-import/mcp";
const scope="print:grammar1-import";
const device="/oauth/grammar1-import-device";
const formBody=values=>new URLSearchParams(values).toString();

async function fixture(t){
  const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('fixture')}}",compatibilityDate:"2026-08-01",d1Databases:{DB:"print-import"}});
  t.after(()=>mf.dispose());
  const env={DB:await mf.getD1Database("DB"),WORKS_API_KEY:"synthetic-key",SESSION_SECRET:"synthetic-secret",ALLOWED_EMAIL:"owner@example.test",ALLOWED_ORIGIN:origin,PRINT_MCP_WRITE_ENABLED:"true",PRINT_GRAMMAR1_IMPORT_ENABLED:"true"};
  const req=(target,options={},extra={})=>worker.fetch(new Request(origin+target,options),{...env,...extra});
  const postForm=(target,fields)=>req(target,{method:"POST",body:formBody(fields),headers:{"Content-Type":"application/x-www-form-urlencoded"}});
  const rpc=(target,method,params={},access,extra={})=>req(target,{method:"POST",headers:{"Content-Type":"application/json",...(access?{Authorization:"Bearer "+access}:{})},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})},extra);
  const verifier="synthetic-verifier-at-least-forty-three-characters-long";
  const getForm=async ({sc=scope,res=origin+path,callback=origin+device+"/approved",extra={}}={})=>{
    const {client_id}=await (await req("/oauth/register",{method:"POST",body:JSON.stringify({redirect_uris:[callback]})})).json();
    const params={client_id,response_type:"code",redirect_uri:callback,scope:sc,resource:res,code_challenge:await hash(verifier),code_challenge_method:"S256"};
    const response=await req("/oauth/authorize?"+formBody(params),{},extra);
    const html=await response.text();
    return {params,html,response,cookie:response.headers.getSetCookie()[0]?.split(";")[0]};
  };
  const approve=(f,fields={})=>req("/oauth/authorize",{method:"POST",headers:{Origin:origin,Cookie:f.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:formBody({...f.params,csrf_token:f.html.match(/name="csrf_token" value="([^"]+)"/)?.[1],api_key:env.WORKS_API_KEY,...fields})});
  const issue=async opts=>{
    const f=await getForm(opts);
    const c=await approve(f,{allow_grammar1_import:"1",allow_print_write:"1"});
    assert.equal(c.status,302);
    return {f,c};
  };
  const codeOf=c=>new URL(c.headers.get("Location")).searchParams.get("code");
  return {req,postForm,rpc,getForm,approve,issue,codeOf,verifier,DB:env.DB};
}

test("grammar I uses a separate explicit consent, resource, family and device-claim route",async t=>{
  const f=await fixture(t);
  const metadata=await f.req("/.well-known/oauth-protected-resource"+path);
  assert.deepEqual((await metadata.json()).scopes_supported,[scope]);
  assert.ok(!(await (await f.req("/.well-known/oauth-protected-resource")).json()).scopes_supported.includes(scope));
  assert.deepEqual((await (await f.req("/.well-known/oauth-protected-resource/api/print/mcp")).json()).scopes_supported,["print:write"]);
  assert.equal((await f.rpc(path,"tools/list",{},undefined,{PRINT_GRAMMAR1_IMPORT_ENABLED:"false"})).status,404);
  assert.equal((await f.getForm({extra:{PRINT_GRAMMAR1_IMPORT_ENABLED:"false"}})).response.status,400);
  assert.equal((await f.getForm({sc:"schedule:read "+scope})).response.status,400);
  assert.equal((await f.getForm({res:origin+"/mcp"})).response.status,400);
  assert.equal((await f.getForm({sc:"print:write",res:origin+"/api/print/mcp"})).response.status,400);
  assert.equal((await f.getForm({callback:origin+"/oauth/print-device/approved"})).response.status,400);
  const missing=await f.getForm();
  assert.match(missing.html,/name="allow_grammar1_import"/);
  assert.doesNotMatch(missing.html,/name="allow_print_write"/);
  assert.equal((await f.approve(missing,{allow_print_write:"1"})).status,403);
  const {f:issued,c}=await f.issue();
  const code=f.codeOf(c), client_id=issued.params.client_id;
  assert.equal((await f.req(device+"/approved?code="+code)).status,200);
  const pkce={client_id,code_verifier:f.verifier};
  const exchange={...pkce,code,grant_type:"authorization_code",redirect_uri:issued.params.redirect_uri,resource:origin+path};
  assert.equal((await f.postForm("/oauth/token",exchange)).status,400);
  assert.equal((await f.postForm("/oauth/print-device/claim",pkce)).status,400);
  const claim=await f.postForm(device+"/claim",pkce);
  assert.equal(claim.status,200);
  const token=await claim.json();
  assert.equal(token.scope,scope);
  assert.equal((await f.postForm(device+"/claim",pkce)).status,400);
  for(const route of ["/mcp","/api/print/mcp"]) assert.equal((await f.rpc(route,"tools/call",{name:"get_schedule"},token.access_token)).status,401);
  const denied=await f.rpc(path,"tools/call",{name:"get_schedule"});
  assert.equal(denied.status,401);
  assert.match(denied.headers.get("WWW-Authenticate"),/scope="print:grammar1-import"/);
  const notTool=await f.rpc(path,"tools/call",{name:"get_schedule"},token.access_token);
  assert.equal((await notTool.json()).error.code,-32602);
  const ls=await (await f.rpc(path,"tools/list")).json();
  assert.ok(ls.result.tools.length>=3);
  assert.ok(!ls.result.tools.some(row=>row.name==="get_print_grammar_questions"));
  const refresh={client_id,refresh_token:token.refresh_token,grant_type:"refresh_token"};
  assert.equal((await f.postForm("/oauth/token",refresh)).status,400);
  assert.equal((await f.postForm("/oauth/token",{...refresh,resource:origin+path,scope:"print:write"})).status,400);
  const renewed=await f.postForm("/oauth/token",{...refresh,resource:origin+path});
  assert.equal(renewed.status,200);
  const rotated=await renewed.json();
  const revoked=await f.postForm("/oauth/revoke",{client_id,token:rotated.refresh_token});
  assert.equal(revoked.status,200);
  assert.equal((await f.rpc(path,"tools/call",{name:"get_schedule"},rotated.access_token)).status,401);
});

test("unrelated OAuth family cannot call grammar I and oversized MCP body is rejected",async t=>{
  const f=await fixture(t);
  const callback="https://client.example.test/callback";
  const {f:issued,c}=await f.issue({callback,sc:"print:write",res:origin+"/api/print/mcp"});
  const res=await f.postForm("/oauth/token",{client_id:issued.params.client_id,code:f.codeOf(c),code_verifier:f.verifier,grant_type:"authorization_code",redirect_uri:callback,resource:origin+"/api/print/mcp"});
  assert.equal(res.status,200);
  assert.equal((await f.rpc(path,"tools/call",{name:"x"},(await res.json()).access_token)).status,401);
  const oversized=await f.rpc(path,"tools/call",{arguments:{value:"z".repeat(257*1024)}});
  assert.equal(oversized.status,413);
});

test("a scoped OAuth client previews, applies, and reads an import through the D1-backed MCP route", async t=>{
  const f=await fixture(t);
  for (const sql of [
    "CREATE TABLE grammar_books(id INTEGER PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER)",
    "CREATE TABLE grammar_units(id INTEGER PRIMARY KEY, book_id INTEGER NOT NULL REFERENCES grammar_books(id), name TEXT NOT NULL, sort_order INTEGER)",
    "CREATE TABLE grammar_questions(id INTEGER PRIMARY KEY, unit_id INTEGER NOT NULL REFERENCES grammar_units(id), no INTEGER NOT NULL, type TEXT NOT NULL, question TEXT NOT NULL, choices TEXT, answer TEXT NOT NULL, explanation TEXT, UNIQUE(unit_id,no))",
    "INSERT INTO grammar_books VALUES(1,'文法例文集',1),(2,'Independent synthetic book',2)",
  ]) await f.DB.prepare(sql).run();
  const {f:issued}=await f.issue();
  const token=await (await f.postForm(device+"/claim",{client_id:issued.params.client_id,code_verifier:f.verifier})).json();
  const call=async (name,args)=>{
    const r=await (await f.rpc(path,"tools/call",{name,arguments:args},token.access_token)).json();
    assert.equal(r.result?.isError,false,JSON.stringify(r));
    return r.result.structuredContent;
  };
  const chapters=[{chapter:7,title:"架空の章",questions:[{no:1,question:"This is a （　）.",choices:["test","tests","tested","testing"],answer:1,translation:"これはテストです。",explanation:"a に続く単数名詞。"}]}];
  const view=await call("preview_print_grammar1_import",{chapters});
  assert.equal(view.chapters[0].action,"insert");
  assert.deepEqual((await call("get_print_grammar1_catalog",{})).chapters,[]);
  const args={preview_id:view.preview_id,confirm:true};
  const result=await call("apply_print_grammar1_import",args);
  assert.equal(result.catalog.chapters[0].content_hash,view.chapters[0].content_hash);
  assert.equal((await call("apply_print_grammar1_import",args)).replayed,true);
  assert.deepEqual(await call("get_print_grammar1_catalog",{}),result.catalog);
  assert.equal((await f.DB.prepare("SELECT COUNT(*) AS n FROM grammar_questions").first()).n,1);
});
