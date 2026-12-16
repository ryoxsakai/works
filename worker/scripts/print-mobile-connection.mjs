// Print-only OAuth client for a private cloud runner. Never prints credentials.
import {randomBytes,createHash} from "node:crypto";
import {readFile,writeFile,mkdir,chmod,rename,unlink} from "node:fs/promises";
import {resolve,join} from "node:path";
const origin="https://works.lrnr.jp";
const grammar1=process.argv[2]==="grammar1-import";
const scope=grammar1?"print:grammar1-import":"print:write";
const apiPath=grammar1?"/api/print/grammar1-import/mcp":"/api/print/mcp";
const device=grammar1?"/oauth/grammar1-import-device":"/oauth/print-device";
const resource=origin+apiPath;
const directoryKey=grammar1?"WORKS_GRAMMAR1_IMPORT_PRIVATE_DIR":"WORKS_PRINT_PRIVATE_DIR";
const dir=process.env[directoryKey];
if (!dir || resolve(dir)!==dir) throw Error("Set "+directoryKey+" to a private absolute path.");
if(grammar1 && dir===process.env.WORKS_PRINT_PRIVATE_DIR) throw Error("Use a separate private directory from Grammar II.");
await mkdir(dir,{mode:0o700,recursive:true});
await chmod(dir,0o700);
const file=name=>join(dir,(grammar1?"grammar1-":"")+name+".json");
const read=async name=>JSON.parse(await readFile(file(name),"utf8"));
async function save(name,data){
  const tmp=file(name)+"."+randomBytes(6).toString("hex");
  await writeFile(tmp,JSON.stringify(data),{mode:0o600,flag:"wx"});
  await rename(tmp,file(name));
}
async function post(path,body,access){
  const response=await fetch(origin+path,{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),
    headers:{"content-type":body instanceof URLSearchParams?"application/x-www-form-urlencoded":"application/json",
      ...(access?{authorization:"Bearer "+access}:{})},body:body instanceof URLSearchParams?body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok) throw Error(typeof result.error==="string"?result.error:"接続に失敗しました。");
  return result;
}
const form=fields=>new URLSearchParams(fields);
const [cmd,tool,argsPath]=process.argv.slice(grammar1?3:2);
const tools=new Set(grammar1?["get_print_grammar1_catalog","preview_print_grammar1_import","apply_print_grammar1_import"]:["get_print_grammar_questions","preview_print_grammar_changes","apply_print_grammar_changes","get_print_grammar_change"]);
const token=async (value,client)=>{
  if(value.scope!==scope || !value.access_token || !value.refresh_token) throw Error("接続権限が一致しません。");
  const data={client,access:value.access_token,refresh:value.refresh_token,expires:Date.now()+1000*value.expires_in};
  await save("connection",data); return data;
};
if(cmd==="begin"){
  const verifier=randomBytes(32).toString("base64url"), challenge=createHash("sha256").update(verifier).digest("base64url");
  const redirect=origin+device+"/approved";
  const {client_id}=await post("/oauth/register",{redirect_uris:[redirect]});
  if(typeof client_id!=="string") throw Error("接続を作成できませんでした。");
  await save("pending",{client:client_id,verifier});
  const q=form({response_type:"code",client_id,redirect_uri:redirect,scope,resource,code_challenge:challenge,code_challenge_method:"S256",state:randomBytes(18).toString("base64url")});
  console.log(origin+"/oauth/authorize?"+q);
}else if(cmd==="finish"){
  const x=await read("pending");
  await token(await post(device+"/claim",form({client_id:x.client,code_verifier:x.verifier})),x.client);
  await unlink(file("pending"));
  console.log(scope+" connected");
}else if(cmd==="call"&&tools.has(tool)&&argsPath){
  let x=await read("connection");
  if(x.expires<Date.now()+45000) x=await token(await post("/oauth/token",form({grant_type:"refresh_token",refresh_token:x.refresh,client_id:x.client,resource})),x.client);
  const args=JSON.parse(await readFile(argsPath,"utf8"));
  const r=await post(apiPath,{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:tool,arguments:args}},x.access);
  if(r.error||r.result?.isError) throw Error(r.result?.content?.[0]?.text||r.error?.message||"操作に失敗しました。");
  console.log(JSON.stringify(r.result.structuredContent));
}else if(cmd==="revoke"){
  const x=await read("connection");
  const r=await fetch(origin+"/oauth/revoke",{method:"POST",body:form({token:x.refresh,client_id:x.client}),redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!r.ok) throw Error("解除を確認できませんでした。");
  await unlink(file("connection"));
  console.log(scope+" disconnected");
}else throw Error("Use begin, finish, call <print tool> <args JSON>, or revoke.");
