import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Miniflare } from "miniflare";
import worker from "../src/index.js";
import { hash } from "../src/oauth-refresh.js";


const origin = "https://print-write.example.test";
const callback = "https://client.example.test/callback";
const writeScope = "print:write";
async function fixture(t) {
  const mf = new Miniflare({ modules: true, script: "export default {fetch(){return new Response('fixture')}}", compatibilityDate: "2026-08-01", d1Databases: { DB: "print-write" } });
  t.after(() => mf.dispose());
  const env = { DB: await mf.getD1Database("DB"), WORKS_API_KEY: "synthetic-write-key", SESSION_SECRET: "synthetic-write-secret", ALLOWED_EMAIL: "owner@example.test", ALLOWED_ORIGIN: origin, PRINT_MCP_WRITE_ENABLED: "true" };
  const DB = env.DB;
  const sign = payload => {
    const encoded = Buffer.from(JSON.stringify({ email: env.ALLOWED_EMAIL, exp: Date.now() + 3600000, ...payload })).toString("base64url");
    return encoded + "." + createHmac("sha256", env.SESSION_SECRET).update(encoded).digest("base64url");
  };
  const request = (path, options = {}, override = {}) => worker.fetch(new Request(origin + path, options), { ...env, ...override });
  const { client_id } = await (await request("/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: [callback] }) })).json();
  const verifier = "synthetic-verifier-at-least-forty-three-characters-long";
  const base = { response_type: "code", client_id, redirect_uri: callback, code_challenge: await hash(verifier), code_challenge_method: "S256", state: "write-fixture" };
  const getForm = async (scope = writeScope, cookie = "", override = {}, resource) => {
    const params = new URLSearchParams({ ...base, ...(scope ? {scope} : {}), ...(resource===undefined ? {} : {resource}) });
    const response = await request("/oauth/authorize?" + params, { headers: { Cookie: cookie } }, override);
    const html = await response.text();
    if (response.status === 200) {
      params.set("csrf_token", html.match(/name="csrf_token" value="([^"]+)"/)[1]);
      params.set("scope", html.match(/name="scope" value="([^"]+)"/)[1]);
      const csrf = response.headers.getSetCookie().find(c => c.startsWith("__Host-works_mcp_csrf="));
      cookie = [cookie.split("; ").filter(c => !c.startsWith("__Host-works_mcp_csrf=")).join("; "), csrf.split(";")[0]].filter(Boolean).join("; ");
    }
    return { params, html, cookie, status: response.status };
  };
  const postForm = (form, extra = {}, override = {}) => request("/oauth/authorize", { method: "POST", headers: { Origin: origin, Cookie: form.cookie, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...Object.fromEntries(form.params), ...extra }).toString() }, override);
  const exchange = (code, extra = {}) => request("/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, client_id, redirect_uri: callback, code_verifier: verifier, ...extra }).toString() });
  const authorize = async (scope = writeScope) => {
    const form = await getForm(scope);
    const response = await postForm(form, { api_key: env.WORKS_API_KEY, ...(scope === writeScope ? { allow_print_write: "1" } : {}) });
    assert.equal(response.status, 302);
    const exchanged = await exchange(new URL(response.headers.get("Location")).searchParams.get("code"));
    assert.equal(exchanged.status, 200);
    const tokens = await exchanged.json();
    const payload = JSON.parse(Buffer.from(tokens.access_token.split(".")[0], "base64url"));
    return { ...tokens, payload };
  };
  const refresh = (tokens, extra = {}) => request("/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", client_id, refresh_token: tokens.refresh_token, ...extra }).toString() });
  const rpc = async (method, params, token, override = {}) => request("/api/print/mcp", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, override);
  const call = async (name, args, token, override = {}) => {
    const response = await rpc("tools/call", { name, arguments: args }, token, override);
    return { status: response.status, ...(await response.json()) };
  };
  const api = (path, token = sign({})) => request("/api/print/" + path, {headers:{Authorization:"Bearer "+token}});
  for(const file of ["0003_fixed_grammar_tests.sql","0004_fixed_grammar_section_context.sql","0005_fixed_grammar_print_format.sql","0007_fixed_grammar_question_types.sql","fixed-grammar-question-translations.sql"]){
    const source=await readFile(new URL("../migrations/"+file,import.meta.url),"utf8");
    for(const statement of source.replace(/^--.*$/gm,"").split(";").map(s=>s.trim()).filter(Boolean)) await DB.prepare(statement).run();
  }
  for(const sql of [
    "INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready) VALUES (1,'grammar-1000','Synthetic',1,2,1), (2,'grammar-1000','Unpublished',2,1,0)",
    "INSERT INTO fixed_grammar_sections(id,test_id,position,directions) VALUES (1,1,1,'Review'),(2,2,1,'Review')",
    `INSERT INTO fixed_grammar_questions(id,test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation)
      VALUES (101,1,1,1,1,'choice','A ( ).','["blue","red"]',1,'blue','Original one'),
      (102,1,1,2,2,'fill','Other prompt.',NULL,NULL,'answer','Original two')`,
    "INSERT INTO fixed_grammar_question_format VALUES(101,'001',NULL,NULL),(102,'002',NULL,NULL)",
    "INSERT INTO fixed_grammar_question_translations VALUES(102,'前の和訳')",
  ]) await DB.prepare(sql).run();
  const count = async table => (await DB.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;
  const good = response => { assert.equal(response.status, 200); assert.equal(response.result?.isError, false, JSON.stringify(response)); return response.result.structuredContent; };
  const bad = (response, pattern) => { assert.equal(response.result?.isError, true, JSON.stringify(response)); if (pattern) assert.match(response.result.content[0].text, pattern); };
  return { env, DB, sign, request, getForm, postForm, exchange, authorize, refresh, rpc, call, api, count, good, bad, client_id };
}

const target={series_key:"grammar-1000",test_no:1};
const live="grammar2/grammar-1000/text/01";
const get="get_print_grammar_questions", plan="preview_print_grammar_changes", save="apply_print_grammar_changes", history="get_print_grammar_change";

test("print OAuth requires separate consent and does not grant existing Works access",async t=>{
  const f=await fixture(t);
  const m=await f.request("/.well-known/oauth-protected-resource/api/print/mcp");
  assert.equal(m.status,200);
  assert.deepEqual((await m.json()).scopes_supported,[writeScope]);
  const unauth=await f.rpc("tools/call",{name:get,arguments:target});
  assert.equal(unauth.status,401);
  assert.match(unauth.headers.get("www-authenticate"),/scope="print:write"/);
  const form=await f.getForm();
  assert.match(form.html,/name="allow_print_write"/);
  assert.equal((await f.postForm(form,{api_key:f.env.WORKS_API_KEY})).status,403);
  const denied=await f.getForm(writeScope,"",{PRINT_MCP_WRITE_ENABLED:undefined});
  assert.equal(denied.status,400);
  const noMixed=await f.getForm("schedule:read print:write");
  assert.equal(noMixed.status,400);
  const ordinary=await f.authorize("schedule:read");
  assert.equal((await f.call(get,target,ordinary.access_token)).status,401);
  const auth=await f.authorize();
  assert.equal(auth.scope,writeScope);
  assert.equal((await f.request("/mcp",{method:"POST",headers:{Authorization:"Bearer "+auth.access_token},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"get_schedule"}})})).status,401);
  assert.equal((await f.request("/api/workflow/execution",{method:"POST",headers:{Authorization:"Bearer "+auth.access_token}})).status,401);
  assert.equal((await f.api(live,auth.access_token)).status,401);
  const ls=await (await f.rpc("tools/list",{})).json();
  assert.deepEqual(ls.result.tools.map(t=>t.name),[get,plan,save,history]);
  assert.equal((await f.rpc("tools/list",{},undefined,{PRINT_MCP_WRITE_ENABLED:undefined})).status,404);
  assert.equal((await f.refresh(auth)).status,200);
});

test("confirmed patch is atomic, isolated, repeatable and shown by the print read route",async t=>{
  const f=await fixture(t),auth=await f.authorize(),other=await f.authorize();
  const call=(n,a,token=auth.access_token)=>f.call(n,a,token);
  const current=f.good(await call(get,target));
  assert.equal(current.count,2);
  assert.equal(current.questions[0].source_label,"001");
  assert.equal(current.questions[1].translation,"前の和訳");
  const [one,two]=current.questions;
  const edit=[{no:1,revision:one.revision,changes:{stem:"A new ( ).",translation:"新しい和訳"}},{no:2,revision:two.revision,changes:{translation:null,explanation:"Revised explanation."}}];
  const args={...target,edits:edit};
  const preview=f.good(await call(plan,args));
  assert.equal(preview.changed,2);
  assert.equal(preview.diff[0].before.stem,"A ( ).");
  assert.equal((await (await f.api(live)).json()).sections[0].questions[0].stem,"A ( ).");
  const saving={preview_id:preview.preview_id,confirm:true};
  f.bad(await call(save,{...saving,confirm:false}),/confirm/);
  f.bad(await call(save,saving,other.access_token),/この接続/);
  await f.DB.prepare("UPDATE fixed_grammar_questions SET explanation='Concurrent' WHERE id=102").run();
  f.bad(await call(save,saving),/保存されません/);
  assert.equal(await f.count("mcp_print_grammar_changes"),0);
  assert.equal((await (await f.api(live)).json()).sections[0].questions[0].stem,"A ( ).");
  f.bad(await call(plan,args),/更新されています/);
  edit[1].revision=f.good(await call(get,{...target,question_nos:[2]})).questions[0].revision;
  const ready=f.good(await call(plan,args));
  assert.equal(ready.changed,2);
  const commit=f.good(await call(save,{preview_id:ready.preview_id,confirm:true}));
  assert.equal(commit.already_applied,false);
  assert.equal(await f.count("mcp_print_grammar_changes"),1);
  assert.deepEqual(f.good(await call(history,{change_id:commit.id})).diff,preview.diff.map((v,i)=>i===1?{...v,before:{...v.before,explanation:"Concurrent"}}:v));
  const replay=f.good(await call(save,{preview_id:ready.preview_id,confirm:true}));
  assert.equal(replay.already_applied,true);
  assert.equal(await f.count("mcp_print_grammar_changes"),1);
  const rendered=(await (await f.api(live)).json()).sections[0].questions;
  assert.deepEqual(rendered.map(q=>[q.stem,q.answer,q.explanation]),[["A new ( ).","blue","「新しい和訳」\nOriginal one"],["Other prompt.","answer","Revised explanation."]]);
  f.bad(await call(get,{...target,test_no:2}),/公開済み/);
  f.bad(await call(plan,{...target,edits:[{no:1,revision:f.good(await call(get,target)).questions[0].revision,changes:{options:["only"]}}]}),/件数/);
});

test("authorization-code exchange and refresh enforce the advertised resource without breaking old clients",async t=>{
  const f=await fixture(t);
  const print=origin+"/api/print/mcp", legacy=origin+"/mcp";
  assert.equal((await f.getForm(writeScope,"",{},legacy)).status,400);
  assert.equal((await f.getForm("schedule:read","",{},print)).status,400);
  const printForm=await f.getForm(null,"",{},print);
  assert.match(printForm.html,/name="scope" value="print:write"/);
  assert.equal((await f.postForm(printForm,{resource:legacy,api_key:f.env.WORKS_API_KEY,allow_print_write:"1"})).status,400);
  assert.equal((await f.postForm(printForm,{resource:legacy,scope:"schedule:read",api_key:f.env.WORKS_API_KEY})).status,403);
  for(const [resource,scope,wrong] of [[print,writeScope,legacy],[legacy,"schedule:read",print]]) {
    const form=await f.getForm(scope,"",{},resource);
    const granted=await f.postForm(form,{api_key:f.env.WORKS_API_KEY,...(scope===writeScope?{allow_print_write:"1"}:{})});
    assert.equal(granted.status,302);
    const code=new URL(granted.headers.get("Location")).searchParams.get("code");
    assert.equal((await (await f.exchange(code,{resource:wrong})).json()).error,"invalid_target");
    assert.equal((await (await f.exchange(code,{resource:"https://other.example.test/mcp"})).json()).error,"invalid_target");
    const valid=await f.exchange(code,{resource});
    assert.equal(valid.status,200);
    const tokens=await valid.json();
    assert.equal(tokens.scope,scope);
    assert.equal((await (await f.refresh(tokens,{resource:wrong})).json()).error,"invalid_target");
    const rotated=await f.refresh(tokens,{resource});
    assert.equal(rotated.status,200);
    const after=await rotated.json();
    assert.equal(after.scope,scope);
    assert.equal((await f.refresh(after)).status,200);
  }
});

test("phone consent connects a cloud device without copying credentials", async t=>{
  const f=await fixture(t);
  const same=origin+"/oauth/print-device/approved";
  const client=(await (await f.request("/oauth/register",{method:"POST",body:JSON.stringify({redirect_uris:[same]})})).json()).client_id;
  const verifier="phone-consent-synthetic-verifier-only-1234567890123456789";
  const claim=(code_verifier=verifier,client_id=client)=>f.request("/oauth/print-device/claim",{method:"POST",body:new URLSearchParams({client_id,code_verifier})});
  const targetResource=origin+"/api/print/mcp";
  const args={response_type:"code",client_id:client,redirect_uri:same,resource:targetResource,scope:writeScope,code_challenge_method:"S256",code_challenge:await hash(verifier),state:"phone-private-test"};
  const req=p=>f.request("/oauth/authorize?"+new URLSearchParams(p));
  assert.equal((await req({...args,scope:"schedule:read",resource:origin+"/mcp"})).status,400);
  assert.equal((await req({...args,resource:""})).status,400);
  assert.equal((await (await claim()).json()).error,"authorization_pending");
  const page=await req(args);
  assert.equal(page.status,200);
  const csrf=(await page.text()).match(/name="csrf_token" value="([^"]+)"/)[1];
  const cookie=page.headers.getSetCookie().find(c=>c.startsWith("__Host-works_mcp_csrf=")).split(";")[0];
  const consent=await f.request("/oauth/authorize",{method:"POST",headers:{Cookie:cookie,Origin:origin},body:new URLSearchParams({...args,csrf_token:csrf,api_key:f.env.WORKS_API_KEY,allow_print_write:"1"})});
  assert.equal(consent.status,302);
  const approved=new URL(consent.headers.get("Location"));
  assert.equal(approved.pathname,"/oauth/print-device/approved");
  const done=await f.request(approved.pathname+approved.search);
  assert.match(await done.text(),/テスト印刷の接続を許可しました/);
  assert.equal((await (await claim("incorrect-but-valid-looking-verifier-of-44-characters",client)).json()).error,"authorization_pending");
  assert.equal((await (await claim(verifier,f.client_id)).json()).error,"authorization_pending");
  const result=await claim();
  assert.equal(result.status,200);
  const x=await result.json();
  assert.equal(x.scope,"print:write");
  assert.equal(f.good(await f.call(get,{...target,limit:1},x.access_token)).questions.length,1);
  assert.equal((await (await claim()).json()).error,"authorization_pending");
  assert.equal((await f.refresh({...x,refresh_token:x.refresh_token},{resource:targetResource})).status,400); // legacy helper uses another client
  const rotate=await f.request("/oauth/token",{method:"POST",body:new URLSearchParams({grant_type:"refresh_token",client_id:client,refresh_token:x.refresh_token,resource:targetResource})});
  assert.equal(rotate.status,200);
});
