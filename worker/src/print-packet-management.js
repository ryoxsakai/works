import { GRAMMAR3_BOOKS, GRAMMAR3_FOLDER, GRAMMAR3_LIMIT, validateGrammar3 } from "../../print/grammar3.mjs";
import { READING_SERIES, READING_FOLDER, READING_MAX_BYTES, selectReadingFile, validateReadingPacket } from "../../print/reading1.mjs";

const enc=new TextEncoder();
const json=JSON.stringify;
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(raw))),x=>x.toString(16).padStart(2,"0")).join("");
const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x,allowed,required=allowed)=>obj(x)&&Object.keys(x).every(k=>allowed.includes(k))&&required.every(k=>Object.hasOwn(x,k));
const int=(v,min=1,max=50)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==="string"&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v);
const text=(v,max)=>typeof v==="string"&&v.trim()&&v.length<=max&&!v.includes("\u0000");
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const bad=message=>fail(400,message);
const q=(db,sql,params=[])=>params.length?db.prepare(sql).bind(...params):db.prepare(sql);
const rows=async(db,sql,params=[]) => (await q(db,sql,params).all()).results;
const round=n=>String(n).padStart(2,"0");
const root="/api/print/private-packets/";
const maxFor=t=>t.kind==="grammar3"?GRAMMAR3_LIMIT:READING_MAX_BYTES;
const idFor=t=>t.kind+"/"+t.series_key;
const keyFor=hash=>"print-management-v1/packets/"+hash+".json";
const TTL=15*60*1000;
const POINTERS="CREATE TABLE IF NOT EXISTS mcp_print_packet_pointers(id TEXT PRIMARY KEY,pointer TEXT NOT NULL)";
const PREVIEWS="CREATE TABLE IF NOT EXISTS mcp_print_packet_previews(id TEXT PRIMARY KEY,owner TEXT NOT NULL,family TEXT NOT NULL,expires INTEGER NOT NULL,proposal_hash TEXT NOT NULL,payload TEXT NOT NULL)";
const HISTORY="CREATE TABLE IF NOT EXISTS mcp_print_packet_history(id TEXT PRIMARY KEY,owner TEXT NOT NULL,family TEXT NOT NULL,proposal_hash TEXT NOT NULL,guard INTEGER NOT NULL CHECK(guard=1),payload TEXT NOT NULL,applied_at INTEGER NOT NULL)";
const ensure=db=>db.batch([db.prepare(POINTERS),db.prepare(PREVIEWS),db.prepare(HISTORY)]);
function target(a){
 if(!exact(a,["kind","series_key","test_no"],["kind","series_key"])||
    a.kind==="grammar3"&&!GRAMMAR3_BOOKS.has(a.series_key)||
    a.kind==="reading1"&&!READING_SERIES.has(a.series_key)||
    !["grammar3","reading1"].includes(a.kind)||a.test_no!==undefined&&!int(a.test_no))bad("文法Ⅲ・長文Ⅰの正確な教材キーと回を指定してください。");
 return {kind:a.kind,series_key:a.series_key,...(a.test_no===undefined?{}:{test_no:a.test_no})};
}
function schema(props,required=Object.keys(props)){return {type:"object",properties:props,required,additionalProperties:false};}
const str={type:"string"}, targetSchema=schema({kind:{type:"string",enum:["grammar3","reading1"]},series_key:str,test_no:{type:"integer",minimum:1,maximum:50}},["kind","series_key"]);
function tool(name,description,props,required=Object.keys(props),isRead=false){
 return {name,description,inputSchema:schema(props,required),annotations:{readOnlyHint:isRead,destructiveHint:name==="apply_print_packet_change",idempotentHint:isRead||name==="apply_print_packet_change",openWorldHint:false}};
}
export const packetTools=[
 tool("preview_print_packet_change","非公開の文法Ⅲ・長文Ⅰを、取得時revisionで1回分だけ修正する差分。文法Ⅲは未登録単元を追加可。未登録の既知系列には検証済み全packetを追加可能。原ファイルは上書きしない。",{target:targetSchema,expected_revision:str,operation:{type:"string",enum:["add","update"]},changes:{type:"object"},reason:str}),
 tool("apply_print_packet_change","確認済みプレビューの新しい版を非公開R2に保存し、D1の参照先を競合確認付きで切り替える。印刷結果に反映する。元のR2ファイルは残す。",{preview_id:str,proposal_hash:str,confirm:{type:"boolean",const:true}}),
 tool("get_print_packet_change_history","非公開教材の特定の変更の履歴・保存後一致状況を管理権限で取得する。",{change_id:str},["change_id"],true),
 tool("prepare_print_packet_restore","特定の変更前の版へ戻す差分を作成する。後続の変更や原ファイルの差し替えがある場合は中止。",{change_id:str,reason:str})
];
function validate(t,packet,edition){
 try{
  if(t.kind==="grammar3"){
   if(edition!==null)bad("文法Ⅲの版指定が不正です。");
   return validateGrammar3(packet);
  }
  const rule=READING_SERIES.get(t.series_key);
  if(rule.interpretation){
   if(edition!==(t.series_key==="english-interpretation-basic"?"basic":"standard"))bad("英文解釈の版が不正です。");
  }else if(![null,"lexical","expository"].includes(edition))bad("長文Ⅰの版が不正です。");
  return validateReadingPacket(t.series_key,packet,{requireEdition:edition}).rounds;
 }catch(e){if(e.status)throw e;bad(e.message||"教材データが不正です。");}
}
function selected(t,units){return t.test_no===undefined?null:units.find(u=>t.kind==="grammar3"?u.id===round(t.test_no):u.round===t.test_no)??null;}
async function legacy(env,t){
 if(!env.MATERIALS_DB||!env.MATERIALS_BUCKET)fail(503,"非公開教材の保管先が利用できません。");
 const name=t.kind==="grammar3"?GRAMMAR3_FOLDER:READING_FOLDER;
 const folders=await rows(env.MATERIALS_DB,"SELECT id FROM material_folders WHERE parent_id IS NULL AND name=? LIMIT 2",[name]);
 if(folders.length!==1){if(folders.length)fail(409,"教材データのフォルダが重複しています。");return null;}
 const files=await rows(env.MATERIALS_DB,"SELECT id,name,object_key,size FROM material_files WHERE folder_id=?",[folders[0].id]);
 let file,edition=null;
 if(t.kind==="grammar3"){
  const list=files.filter(f=>f.name===GRAMMAR3_BOOKS.get(t.series_key)[1]);if(list.length>1)fail(409,"教材ファイルが重複しています。");file=list[0];
 }else ({file,edition}=selectReadingFile(files,t.series_key));
 if(!file)return null;
 if(!uuid(file.id)||file.object_key!=="materials/"+file.id||!int(file.size,1,maxFor(t)))fail(409,"教材ファイルの格納情報が不正です。");
 const data=await env.MATERIALS_BUCKET.get(file.object_key);
 if(!data||data.size!==file.size)fail(409,"教材ファイルのサイズが変わっています。");
 return {packet:await data.json(),edition,storage:"legacy_material_file",source:file.id};
}
async function base(env,t){
 let data;
 if(!(t.kind==="reading1"&&READING_SERIES.get(t.series_key).interpretation)&&env.WORKS_PRIVATE_PRINT_PACKETS==="1"){
  const {readBasePrivatePrintPacket}=await import("./print-private-packets.js");
  const res=await readBasePrivatePrintPacket(new URL("https://works.lrnr.jp"+root+idFor(t)),env,(v,h,s)=>Response.json(v,{status:s,headers:h}),{});
  if(res.status===200)data={...await res.json(),storage:"private_packet",source:idFor(t)};
  else if(res.status!==404)fail(503,"非公開教材を確認できません。");
 }
 data??=await legacy(env,t);
 if(!data)return {data:null,base_revision:await sha("absent")};
 validate(t,data.packet,data.edition);
 return {data,base_revision:await sha(json([data.storage,data.source,data.edition,await sha(json(data.packet))]))};
}
async function pointerRaw(db,id){
 // No migration or write on the normal browser/read-only access path.
 const found=await q(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='mcp_print_packet_pointers'").first();
 if(!found)return null;
 return (await q(db,"SELECT pointer FROM mcp_print_packet_pointers WHERE id=?",[id]).first())?.pointer??null;
}
function parsePointer(raw,t){
 if(raw===null)return null;
 let p;try{p=JSON.parse(raw);}catch{fail(409,"保存版の参照情報が壊れています。");}
 if(!exact(p,["sha256","size","edition","base_revision","activation"])||!hex(p.base_revision)||!uuid(p.activation)||
    (p.sha256===null?(p.size!==null||p.edition!==null):
      !hex(p.sha256)||!int(p.size,1,maxFor(t))||p.edition!==null&&typeof p.edition!=="string"))
    fail(409,"保存版の参照情報が不正です。");
 return p;
}
async function object(env,t,p){
 if(!env.MATERIALS_BUCKET)fail(503,"非公開の保存先がありません。");
 const data=await env.MATERIALS_BUCKET.get(keyFor(p.sha256));
 if(!data||data.size!==p.size)fail(409,"保存済み教材の参照と実体が一致しません。");
 const raw=await data.text();
 if(enc.encode(raw).length!==p.size||await sha(raw)!==p.sha256)fail(409,"保存済み教材の内容を確認できません。");
 const packet=JSON.parse(raw);
 validate(t,packet,p.edition);
 return {packet,edition:p.edition,storage:"managed_private_packet"};
}
async function current(env,t,knownPointer=undefined){
 const pointer=knownPointer===undefined?await pointerRaw(env.DB,idFor(t)):knownPointer;
 const b=await base(env,t);
 const parsed=parsePointer(pointer,t);
 if(parsed?.sha256&&parsed.base_revision!==b.base_revision)fail(409,"原教材が別経路で変更されました。保存版の自動上書きは行いません。管理者が照合してください。");
 const data=parsed?.sha256?await object(env,t,parsed):b.data;
 return {pointer,base_revision:b.base_revision,data,revision:await sha(json([idFor(t),b.base_revision,pointer]))};
}
export async function readManagedPacketOverlay(env,id){
 if(env.WORKS_PRINT_MANAGEMENT_ENABLED!=="true"||!env.DB)return null;
 const [kind,series_key,...extra]=id.split("/");
 if(extra.length||kind==="grammar3"&&!GRAMMAR3_BOOKS.has(series_key)||kind==="reading1"&&!READING_SERIES.has(series_key)||!["grammar3","reading1"].includes(kind))return null;
 const t={kind,series_key},pointer=await pointerRaw(env.DB,id);
 if(pointer===null||!parsePointer(pointer,t).sha256)return null;
 const c=await current(env,t,pointer);
 return {packet:c.data.packet,edition:c.data.edition};
}
export async function getManagedPrintPacketItem(env,input){
 const t=target(input),c=await current(env,t);
 if(!c.data)return {target:t,revision:c.revision,available:false,editable:true,units:[],unit:null};
 const units=validate(t,c.data.packet,c.data.edition);
 return {target:t,revision:c.revision,available:true,editable:true,edition:c.data.edition,storage:c.data.storage,
  units:units.map(u=>({test_no:t.kind==="grammar3"?Number(u.id):u.round,title:u.title??null})),
  ...(t.test_no===undefined?{}:{unit:selected(t,units)})};
}
function editionForNew(t,packet){
 if(t.kind==="grammar3")return null;
 const rule=READING_SERIES.get(t.series_key);
 if(rule.interpretation)return t.series_key==="english-interpretation-basic"?"basic":"standard";
 const edition=packet?.edition??null;
 return edition;
}
async function stage(env,owner,family,value){
 const id=crypto.randomUUID(),expires=Date.now()+TTL,payload=json(value),proposal_hash=await sha(payload);
 if(enc.encode(payload).length>800000)bad("差分が大きいため1回ずつ指定してください。");
 await ensure(env.DB);
 await env.DB.batch([q(env.DB,"DELETE FROM mcp_print_packet_previews WHERE expires<?",[Date.now()-7*24*3600*1000]),
  q(env.DB,"INSERT INTO mcp_print_packet_previews VALUES(?,?,?,?,?,?)",[id,owner,family,expires,proposal_hash,payload])]);
 return {preview_id:id,proposal_hash,expires_at:new Date(expires).toISOString(),target:value.target,diff:value.diff,restore_of:value.restore_of??null};
}
async function preview(env,a,owner,family){
 if(!exact(a,["target","expected_revision","operation","changes","reason"])||!hex(a.expected_revision)||!["add","update"].includes(a.operation)||!text(a.reason,500)||!obj(a.changes))bad("対象・revision・変更種別・理由が必要です。");
 const t=target(a.target),c=await current(env,t);
 if(c.revision!==a.expected_revision)fail(409,"取得後に教材が変更されました。再取得してください。");
 let packet,edition,before=null,after;
 if(!c.data){
  if(a.operation!=="add"||t.test_no!==undefined||!exact(a.changes,["packet"]))bad("未登録系列には全体のpacketを指定してください。");
  packet=a.changes.packet;edition=editionForNew(t,packet);validate(t,packet,edition);after=packet;
 }else{
  if(t.test_no===undefined||!exact(a.changes,["unit"])||!obj(a.changes.unit))bad("既存教材の正確な1回と新しいunitを指定してください。");
  packet=structuredClone(c.data.packet);edition=c.data.edition;
  const units=t.kind==="grammar3"?packet.units:packet.rounds;
  before=selected(t,units);
  after=a.changes.unit;
  if(t.kind==="grammar3"?after.id!==round(t.test_no):after.round!==t.test_no)bad("回または単元番号の変更はできません。");
  if(a.operation==="update"){
   if(!before)fail(404,"指定された回は存在しません。");
   units[units.indexOf(before)]=after;
  }else{
   if(before)fail(409,"既に単元が存在します。");
   if(t.kind!=="grammar3")bad("長文Ⅰの回数は現行の版ごとに固定されています。");
   units.push(after);units.sort((a,b)=>a.id.localeCompare(b.id));
  }
  validate(t,packet,edition);
  if(json(before)===json(after))return {preview_id:null,changed:0,diff:[]};
 }
 const raw=json(packet),size=enc.encode(raw).length;
 if(!int(size,1,maxFor(t)))bad("教材データの容量が上限を超えています。");
 const pointer=json({sha256:await sha(raw),size,edition,base_revision:c.base_revision,activation:crypto.randomUUID()});
 return stage(env,owner,family,{target:t,reason:a.reason,base_revision:c.base_revision,before_pointer:c.pointer,after_pointer:pointer,raw,diff:{before,after}});
}
async function ensureObject(env,t,p,raw){
 if(await sha(raw)!==p.sha256||enc.encode(raw).length!==p.size)fail(409,"保存する教材の内容が差分と一致しません。");
 validate(t,JSON.parse(raw),p.edition);
 const key=keyFor(p.sha256);
 // Never overwrite an existing object, even at its content-addressed key.
 const existing=await env.MATERIALS_BUCKET.get(key);
 if(!existing){
  await env.MATERIALS_BUCKET.put(key,raw,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
 }
 // Always re-read and verify actual content, including conditional-write races.
 await object(env,t,p);
}
async function historyRow(env,id,owner){
 return await q(env.DB,"SELECT id,family,proposal_hash,payload,applied_at FROM mcp_print_packet_history WHERE id=? AND owner=?",[id,owner]).first();
}
async function publicReceipt(env,row,replayed){
 const v=JSON.parse(row.payload),t=target(v.target);
 let active_verified=false,verification_error=null;
 try{const c=await current(env,t);active_verified=c.pointer===v.after_pointer&&c.base_revision===v.base_revision;}catch(e){verification_error="現在の版と原教材を照合できません。";}
 return {id:row.id,proposal_hash:row.proposal_hash,applied_at:row.applied_at,target:t,diff:v.diff,reason:v.reason,restore_of:v.restore_of??null,replayed,active_verified,verification_error};
}
async function apply(env,a,owner,family){
 if(!exact(a,["preview_id","proposal_hash","confirm"])||!uuid(a.preview_id)||!hex(a.proposal_hash)||a.confirm!==true)bad("差分ID・ハッシュ・明示確認が必要です。");
 await ensure(env.DB);const db=env.DB,id=a.preview_id;
 const previous=async()=>{
  const r=await historyRow(env,id,owner);
  if(!r)return null;
  if(r.family!==family||r.proposal_hash!==a.proposal_hash)fail(409,"別の接続または差分です。");
  return publicReceipt(env,r,true);
 };
 const prior=await previous();if(prior)return prior;
 const p=await q(db,"SELECT payload,expires,proposal_hash FROM mcp_print_packet_previews WHERE id=? AND owner=? AND family=?",[id,owner,family]).first();
 if(!p||p.proposal_hash!==a.proposal_hash||p.expires<=Date.now()||await sha(p.payload)!==a.proposal_hash)fail(409,"確認済み差分を取得できないか期限切れです。");
 const v=JSON.parse(p.payload),t=target(v.target),packetId=idFor(t);
 const c=await current(env,t);
 if(c.base_revision!==v.base_revision||c.pointer!==v.before_pointer)fail(409,"原教材または現在版が変わりました。");
 const after=parsePointer(v.after_pointer,t);
 if(!after||after.base_revision!==v.base_revision)fail(409,"差分の原教材参照が不正です。");
 if(after.sha256){
  if(v.raw!==null&&v.raw!==undefined)await ensureObject(env,t,after,v.raw);
  else await object(env,t,after);
 }
 // The pointer is the only visible publication authority. Immutable objects are
 // never overwritten/deleted; an unreferenced staged object cannot become live.
 // Recheck base bytes after upload; renderer also checks base fingerprint on
 // every use, so even a later external replacement cannot silently be masked.
 const baseNow=await base(env,t);
 if(baseNow.base_revision!==v.base_revision)fail(409,"保存処理中に原教材が変更されました。");
 const now=Date.now(),stored=json({...v,raw:null});
 const statements=[q(db,`INSERT INTO mcp_print_packet_history VALUES(?,?,?,?,CASE WHEN
 (SELECT pointer FROM mcp_print_packet_pointers WHERE id=?) IS ? AND EXISTS(
 SELECT 1 FROM mcp_print_packet_previews WHERE id=? AND owner=? AND family=? AND proposal_hash=? AND expires>? AND payload=?
 ) THEN 1 ELSE 0 END,?,?)`,[id,owner,family,a.proposal_hash,packetId,v.before_pointer,id,owner,family,a.proposal_hash,now,p.payload,stored,now])];
 statements.push(q(db,`INSERT INTO mcp_print_packet_pointers(id,pointer) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET pointer=excluded.pointer`,[packetId,v.after_pointer]));
 try{await db.batch(statements);}catch{const raced=await previous();if(raced)return raced;fail(409,"保存は中止しました。別の修正または有効期限を確認してください。");}
 const applied=await historyRow(env,id,owner);if(!applied)fail(503,"保存履歴を確認してから操作してください。");
 return publicReceipt(env,applied,false);
}
async function history(env,a,owner){
 if(!exact(a,["change_id"])||!uuid(a.change_id))bad("変更IDが不正です。");
 await ensure(env.DB);
 const row=await historyRow(env,a.change_id,owner);if(!row)fail(404,"履歴がありません。");
 return publicReceipt(env,row,false);
}
async function restore(env,a,owner,family){
 if(!exact(a,["change_id","reason"])||!uuid(a.change_id)||!text(a.reason,500))bad("復元する変更IDと理由が必要です。");
 await ensure(env.DB);
 const row=await historyRow(env,a.change_id,owner);if(!row)fail(404,"履歴がありません。");
 const v=JSON.parse(row.payload),t=target(v.target),c=await current(env,t);
 if(c.pointer!==v.after_pointer||c.base_revision!==v.base_revision)fail(409,"その後の変更があるため復元を中止しました。");
 const before=parsePointer(v.before_pointer,t);
 if(before?.sha256)await object(env,t,before);
 // A new activation token is used even when reverting to the original source;
 // the inactive tombstone prevents an old preview from passing an ABA cycle.
 const next=json({...before??{sha256:null,size:null,edition:null},base_revision:c.base_revision,activation:crypto.randomUUID()});
 return stage(env,owner,family,{target:t,reason:a.reason,base_revision:c.base_revision,before_pointer:c.pointer,after_pointer:next,raw:null,diff:{before:v.diff.after,after:v.diff.before},restore_of:row.id});
}
export async function callPrintPacketManagement(env,name,args,auth){
 if(env.WORKS_PRINT_MANAGEMENT_ENABLED!=="true"||auth?.scope!=="print:manage"||!auth.fid||!env.ALLOWED_EMAIL||auth.email!==env.ALLOWED_EMAIL)fail(403,"非公開教材の管理接続が必要です。");
 const family=await sha(auth.email+":"+auth.fid);
 if(name==="preview_print_packet_change")return preview(env,args,auth.email,family);
 if(name==="apply_print_packet_change")return apply(env,args,auth.email,family);
 if(name==="get_print_packet_change_history")return history(env,args,auth.email);
 if(name==="prepare_print_packet_restore")return restore(env,args,auth.email,family);
 fail(404,"Unknown tool");
}
