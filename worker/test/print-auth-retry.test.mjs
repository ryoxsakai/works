import {readFile} from "node:fs/promises";
import {test} from "node:test";
import assert from "node:assert/strict";

const source=(await readFile(new URL("../../shared/auth.js",import.meta.url),"utf8"))
  .replace(/^import .*;$/m,'const GOOGLE_CLIENT_ID="", ALLOWED_EMAIL="";');
const auth=await import("data:text/javascript,"+encodeURIComponent(source));
const key="works_session_token";
test("Works print fails closed without discarding a session on transient errors", async () => {
  const saved=new Map([[key,"fixture-only"]]);
  globalThis.localStorage={getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)};
  globalThis.window={location:{search:""},dispatchEvent(){}};
  const result=[];
  const check=(preserveOnTransient=true)=>auth.watchAuth({preserveOnTransient,
    onSignedIn:()=>result.push("ready"),onSignedOut:(_message,status)=>result.push(status)});
  const token=()=>Response.json({access_token:"fixture",expires_in:3600});
  const user=()=>Response.json({email:"test@example.invalid"});

  globalThis.fetch=async()=>{throw new TypeError("offline");};
  await check();
  assert.equal(saved.get(key),"fixture-only");
  assert.equal(auth.getSessionToken(),null);
  assert.deepEqual(result,["retry"]);

  globalThis.fetch=async()=>new Response(null,{status:502});
  await check();
  assert.equal(saved.get(key),"fixture-only");
  assert.equal(auth.getSessionToken(),null);
  assert.deepEqual(result,["retry","retry"]);

  globalThis.fetch=async url=>url==="/api/google-token"?token():user();
  await check();
  assert.deepEqual(result,["retry","retry","ready"]);

  // Clear the per-page in-memory Google token using a user-info outage before
  // simulating a fresh page rejecting the stored Works credential.
  globalThis.fetch=async()=>new Response(null,{status:503});
  await check();
  assert.equal(saved.get(key),"fixture-only");
  globalThis.fetch=async()=>new Response(null,{status:401});
  await check();
  assert.equal(result.at(-1),"reauth");
  assert.equal(saved.has(key),false);
  assert.equal(auth.getSessionToken(),null);

  saved.set(key,"fixture-only");
  globalThis.fetch=async()=>Response.json({error:"Googleカレンダーへの認可がありません。再度ログインしてください。"},{status:400});
  await check();
  assert.equal(result.at(-1),"reauth");
  assert.equal(saved.has(key),false);

  saved.set(key,"fixture-only");
  globalThis.fetch=async()=>{throw new TypeError("offline");};
  await check(false);
  assert.equal(saved.has(key),false);
});
