import { materialSnapshot, readMaterialSnapshot } from "./material-library-guarded.js";
import { materialUuid, isCanonicalMaterialPdfKey } from "./material-pdf-key.js";

const MIME = "application/pdf";
const CHUNK = 240000;
const MAX_UPLOAD = 8 * 1024 * 1024;
const MAX_READ = 32 * 1024 * 1024;
const PREVIEW_TTL = 15 * 60 * 1000;
const enc = new TextEncoder();
const dec = new TextDecoder();
async function readBytes(object){const body=object?.body;return body?new Uint8Array(await new Response(body).arrayBuffer()):null;}
const INTERNAL = new Set(["テスト印刷・医学部直前語彙","テスト印刷・文法Ⅲ","テスト印刷・長文Ⅰデータ"]);
const FIELDS = {
  folders:["id","name","parent_id","sort_order","created_at"],
  files:["id","name","folder_id","object_key","mime_type","size","material_code","sort_order","created_at"],
};
const SHA = /^[0-9a-f]{64}$/;
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const object=x=>x && typeof x==="object" && !Array.isArray(x);
const integer=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",typeof bytes==="string"?enc.encode(bytes):bytes)),b=>b.toString(16).padStart(2,"0")).join("");
const pick=(row,kind)=>Object.fromEntries(FIELDS[kind].map(k=>[k,row[k]]));
const dbOf=env=>{if(!env.MATERIALS_DB||!env.MATERIALS_BUCKET)fail(503,"Material storage is not configured");return env.MATERIALS_DB;};
function strict(args,allowed,required) {
  if(!object(args)||Object.keys(args).some(k=>!allowed.includes(k))||required.some(k=>!Object.hasOwn(args,k)))fail(400,"Invalid material request fields");
}
function id(value,{nullable=false}={}) {
  if(nullable&&value===null)return value;
  if(typeof value!=="string"||!materialUuid.test(value))fail(400,"An exact material UUID is required");
  return value;
}
function sha(value) {
  if(typeof value!=="string"||!SHA.test(value))fail(400,"A lowercase SHA-256 digest is required");
  return value;
}
function name(value,max,pdf=false) {
  if(typeof value!=="string"||!value.trim()||value!==value.trim()||value.length>max||/[\p{Cc}\/\\]/u.test(value)||[".",".."].includes(value)||INTERNAL.has(value)||pdf&&!/\.pdf$/i.test(value))fail(400,"Invalid material name");
  return value;
}
const isPdf=row=>row&&isCanonicalMaterialPdfKey(row.id,row.object_key)&&/\.pdf$/i.test(row.name)&&[MIME,"application/octet-stream"].includes(row.mime_type?.split(";")[0].trim().toLowerCase());
const visible=(folderId,folders)=>{
  const byId=new Map(folders.map(f=>[f.id,f])),seen=new Set();
  let at=folderId;
  while(at!==null){
    if(seen.has(at))return false;
    seen.add(at);
    const f=byId.get(at);
    if(!f||!materialUuid.test(f.id)||f.archived||f.print_internal_archive||INTERNAL.has(f.name))return false;
    at=f.parent_id??null;
  }
  return true;
};
function folderFor(snapshot,folderId){
  id(folderId,{nullable:true});
  if(!visible(folderId,snapshot.folders))fail(404,"Material folder not found");
  return snapshot.folders.find(f=>f.id===folderId)||null;
}
function fileFor(snapshot,fileId){
  id(fileId);
  const row=snapshot.files.find(f=>f.id===fileId);
  if(!isPdf(row)||!visible(row.folder_id??null,snapshot.folders))fail(404,"Material PDF not found");
  return row;
}
async function baseRevision(row,etag) {
  return hash(JSON.stringify([pick(row,"files"),etag]));
}
const safeFolder=({id,name,parent_id,sort_order})=>({id,name,parent_id:parent_id??null,sort_order});
const safeFile=({id,name,folder_id,size,material_code,sort_order})=>({id,name,folder_id:folder_id??null,size:Number(size)||0,material_code,sort_order});
async function inspect(env,row,{full=false}={}) {
  const bucket=env.MATERIALS_BUCKET;
  const head=await bucket.head(row.object_key);
  if(!head||typeof head.etag!=="string"||!integer(head.size,5,Number.MAX_SAFE_INTEGER)||head.size!==Number(row.size))fail(409,"Material PDF bytes do not match the stored metadata");
  // Immutable key + conditional read prevents joining one byte version to another.
  const part=await bucket.get(row.object_key,{range:{offset:0,length:5},onlyIf:{etagMatches:head.etag}});
  const signature=await readBytes(part);
  if(!signature||dec.decode(signature)!=="%PDF-")fail(409,"Material PDF signature is invalid or the bytes changed");
  const revision=await baseRevision(row,head.etag);
  if(!full)return {head,revision};
  if(head.size>MAX_READ)fail(413,"PDF too large for MCP transfer");
  const content=await bucket.get(row.object_key,{onlyIf:{etagMatches:head.etag}});
  const bytes=await readBytes(content);
  if(!bytes||bytes.length!==head.size)fail(409,"Material PDF length changed");
  return {head,revision,sha256:await hash(bytes)};
}
function schema(name,description,properties,required,readOnlyHint){
  return {name,description,inputSchema:{type:"object",properties,required,additionalProperties:false},annotations:{readOnlyHint,destructiveHint:false,openWorldHint:false}};
}
const str={type:"string"},nullableId={type:["string","null"]},num={type:"integer"},digest={type:"string",pattern:"^[0-9a-f]{64}$"};
const listProps={folder_id:nullableId,query:{type:"string",maxLength:120},cursor:str,limit:{type:"integer",minimum:1,maximum:100}};
export const materialsManagementTools=[
  schema("list_material_pdf_folders","List exact private folder IDs in the selected parent (null=root). Internal test packet folders are excluded.",listProps,["folder_id"],true),
  schema("list_material_pdfs","List private PDF metadata in the exact selected folder, no public links or arbitrary paths.",listProps,["folder_id"],true),
  schema("get_material_pdf","Read private PDF metadata, byte SHA-256 and exact revision for conditional transfer/replacement. No public link.",{file_id:str},["file_id"],true),
  schema("read_material_pdf_chunk","Transfer a bounded private PDF byte range in base64. Requires exact file ID and the revision from get_material_pdf. Verify the assembled SHA-256 against get_material_pdf.",{file_id:str,revision:digest,index:{type:"integer",minimum:0}},["file_id","revision","index"],true),
  schema("prepare_material_pdf_change","Prepare one exact folder creation, PDF addition, or PDF byte replacement. No metadata/byte mutation until apply. For addition/replacement provide byte length and SHA-256. For replacement get the current revision first.",{operation:{enum:["create_folder","add_pdf","replace_pdf"]},folder_id:nullableId,file_id:str,name:str,revision:digest,byte_length:{type:"integer",minimum:5,maximum:MAX_UPLOAD},sha256:digest},["operation"],false),
  schema("upload_material_pdf_chunk","Stage one bounded base64 upload chunk for this connection's unexpired preview; indexes are zero-based, chunk size returned by prepare. Only a fully verified PDF can be committed.",{preview_id:str,index:{type:"integer",minimum:0},base64:str,sha256:digest},["preview_id","index","base64","sha256"],false),
  schema("apply_material_pdf_change","Apply exact staged diff once, only after review and confirm:true. Re-check current metadata and bytes; never publish or send to printer.",{preview_id:str,diff_hash:digest,confirm:{type:"boolean"}},["preview_id","diff_hash","confirm"],false),
  schema("get_material_pdf_change","Read the receipt of an applied exact change (same authorized connection).",{change_id:str},["change_id"],true),
];
export const materialsManagementReadTools=materialsManagementTools.filter(tool=>["list_material_pdf_folders","list_material_pdfs","get_material_pdf","read_material_pdf_chunk"].includes(tool.name));
const readNames=new Set(materialsManagementReadTools.map(tool=>tool.name));

async function list(env,args,kind){
  strict(args,["folder_id","query","cursor","limit"],["folder_id"]);
  const snapshot=await readMaterialSnapshot(dbOf(env)),folderId=args.folder_id;
  folderFor(snapshot,folderId);
  const query=args.query??"",limit=args.limit??50,cursor=args.cursor??"";
  if(typeof query!=="string"||query.length>120||!integer(limit,1,100)||typeof cursor!=="string"||cursor&&!materialUuid.test(cursor))fail(400,"Invalid list filter");
  let rows=kind==="folders"?
    snapshot.folders.filter(f=>(f.parent_id??null)===folderId&&visible(f.id,snapshot.folders)):
    snapshot.files.filter(f=>(f.folder_id??null)===folderId&&isPdf(f));
  const lowered=query.normalize("NFC").toLocaleLowerCase("ja");
  rows=rows.filter(r=>r.id>cursor&&r.name.normalize("NFC").toLocaleLowerCase("ja").includes(lowered)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const picked=rows.slice(0,limit);
  return {folder_id:folderId,[kind]:picked.map(kind==="folders"?safeFolder:safeFile),next_cursor:rows.length>limit?picked.at(-1).id:null};
}
async function get(env,args){
  strict(args,["file_id"],["file_id"]);
  const snapshot=await readMaterialSnapshot(dbOf(env)),row=fileFor(snapshot,args.file_id);
  const info=await inspect(env,row,{full:true});
  const current=fileFor(await readMaterialSnapshot(dbOf(env)),args.file_id);
  if(await baseRevision(current,info.head.etag)!==info.revision)fail(409,"Material PDF revision changed");
  return {...safeFile(row),revision:info.revision,sha256:info.sha256,chunk_size:CHUNK,chunk_count:Math.ceil(info.head.size/CHUNK)};
}
function base64(bytes) {
  let s="";
  for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
}
function decode64(s,length){
  if(typeof s!=="string"||s.length>Math.ceil(length/3)*4||!(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/).test(s))fail(400,"Invalid base64 chunk");
  let raw;try{raw=atob(s);}catch{fail(400,"Invalid base64 chunk");}
  if(raw.length!==length)fail(400,"Invalid chunk length");
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  if(base64(bytes)!==s)fail(400,"Non-canonical base64");
  return bytes;
}
async function readChunk(env,args){
  strict(args,["file_id","revision","index"],["file_id","revision","index"]);
  const row=fileFor(await readMaterialSnapshot(dbOf(env)),args.file_id),info=await inspect(env,row);
  if(info.revision!==sha(args.revision))fail(409,"Material PDF revision changed");
  if(info.head.size>MAX_READ)fail(413,"PDF too large for MCP transfer");
  const n=Math.ceil(info.head.size/CHUNK);
  if(!integer(args.index,0,n-1))fail(400,"Invalid PDF chunk index");
  const offset=args.index*CHUNK,length=Math.min(CHUNK,info.head.size-offset);
  const part=await env.MATERIALS_BUCKET.get(row.object_key,{range:{offset,length},onlyIf:{etagMatches:info.head.etag}});
  const data=await readBytes(part);
  if(!data||data.length!==length)fail(409,"Material PDF length changed");
  // Reject if the current metadata pointer moved while retrieving this chunk.
  const now=fileFor(await readMaterialSnapshot(dbOf(env)),args.file_id);
  if(await baseRevision(now,info.head.etag)!==info.revision)fail(409,"Material PDF revision changed");
  return {file_id:row.id,index:args.index,byte_length:length,revision:info.revision,sha256:await hash(data),base64:base64(data)};
}
async function ensureManagementSchema(db){
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS mcp_material_pdf_previews (id TEXT PRIMARY KEY,family_hash TEXT NOT NULL,created_at INTEGER NOT NULL,expires INTEGER NOT NULL,diff_hash TEXT NOT NULL,payload TEXT NOT NULL,cleaned_at INTEGER)"),
    db.prepare("CREATE INDEX IF NOT EXISTS mcp_material_pdf_previews_family ON mcp_material_pdf_previews(family_hash,created_at)"),
    db.prepare("CREATE TABLE IF NOT EXISTS mcp_material_pdf_changes (id TEXT PRIMARY KEY,family_hash TEXT NOT NULL,diff_hash TEXT NOT NULL,applied_at INTEGER NOT NULL,receipt TEXT NOT NULL,guard INTEGER NOT NULL CHECK(guard=1))"),
  ]);
}
function guardedSnapshot(snapshot){
  const value=materialSnapshot(snapshot);
  if(enc.encode(JSON.stringify(value)).length>700000)fail(413,"Material library snapshot is too large; use the Works browser");
  return value;
}
function guardSQL(expected) {
  const condition=Object.entries(FIELDS).map(([kind,keys])=>"(SELECT json_group_array(json_array("+keys.join(",") + ")) FROM (SELECT "+keys.join(",")+" FROM material_"+kind+" ORDER BY id)) = ?").join(" AND ");
  return {condition,parameters:[JSON.stringify(expected.folders),JSON.stringify(expected.files)]};
}
function duplicateName(snapshot,kind,folderId,chosen){
  const key=kind==="folders"?"parent_id":"folder_id";
  return snapshot[kind].some(r=>(r[key]??null)===folderId&&r.name.normalize("NFC")===chosen.normalize("NFC"));
}
async function prepare(env,args,family){
  const operation=args?.operation;
  const operations={
    create_folder:["operation","folder_id","name"],
    add_pdf:["operation","folder_id","name","byte_length","sha256"],
    replace_pdf:["operation","file_id","revision","byte_length","sha256"],
  };
  if(typeof operation!=="string"||!Object.hasOwn(operations,operation))fail(400,"Unsupported material operation");
  const allowed=operations[operation];
  strict(args,allowed,allowed);
  const db=dbOf(env),snapshot=await readMaterialSnapshot(db),expected=guardedSnapshot(snapshot);
  const preview_id=crypto.randomUUID();
  const created=Date.now(),expires=created+PREVIEW_TTL;
  let diff,blob=null,old=null;
  if(operation==="create_folder"){
    const parent=folderFor(snapshot,args.folder_id),chosen=name(args.name,120);
    if(duplicateName(snapshot,"folders",args.folder_id,chosen))fail(409,"Same-name folder already exists");
    diff={operation,parent:parent?safeFolder(parent):null,new_folder:{id:crypto.randomUUID(),name:chosen,parent_id:args.folder_id}};
  }else{
    const size=args.byte_length,wanted=sha(args.sha256);
    if(!integer(size,5,MAX_UPLOAD))fail(413,"PDF upload exceeds the bounded size or is invalid");
    if(operation==="add_pdf"){
      const parent=folderFor(snapshot,args.folder_id),chosen=name(args.name,255,true);
      if(duplicateName(snapshot,"files",args.folder_id,chosen))fail(409,"Same-name material file already exists; use exact replacement");
      const fileId=crypto.randomUUID();
      blob={size,sha256:wanted,key:"materials/"+fileId};
      diff={operation,parent:parent?safeFolder(parent):null,new_file:{id:fileId,name:chosen,folder_id:args.folder_id,size,sha256:wanted}};
    }else{
      const row=fileFor(snapshot,args.file_id),info=await inspect(env,row,{full:true});
      if(sha(args.revision)!==info.revision)fail(409,"Material PDF revision changed");
      if(info.sha256===wanted&&Number(row.size)===size)fail(409,"Replacement PDF is already identical");
      old={row:pick(row,"files"),revision:info.revision,etag:info.head.etag};
      blob={size,sha256:wanted,key:"materials/"+row.id+"/versions/"+preview_id};
      diff={operation,before:{...safeFile(row),revision:info.revision,sha256:info.sha256},after:{...safeFile(row),size,sha256:wanted}};
    }
  }
  const diff_hash=await hash(JSON.stringify(diff));
  await ensureManagementSchema(db);
  await cleanupExpiredStaging(env,db,family,created);
  const payload={operation,expected,diff,blob,old};
  const serialized=JSON.stringify(payload);
  if(enc.encode(serialized).length>850000)fail(413,"Material preview is too large");
  // Bound the number of active transfers per authenticated family.
  const result=await db.prepare("INSERT INTO mcp_material_pdf_previews(id,family_hash,created_at,expires,diff_hash,payload) SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM mcp_material_pdf_previews p WHERE p.family_hash=? AND p.expires>? AND NOT EXISTS(SELECT 1 FROM mcp_material_pdf_changes c WHERE c.id=p.id))<3 AND (SELECT count(*) FROM mcp_material_pdf_previews WHERE family_hash=? AND created_at>?)<30 RETURNING id")
    .bind(preview_id,family,created,expires,diff_hash,serialized,family,created,family,created-86400000).first();
  if(!result)fail(429,"Too many open material previews");
  return {preview_id,diff_hash,diff,expires_at:new Date(expires).toISOString(),chunk_size:blob?CHUNK:null,chunk_count:blob?Math.ceil(blob.size/CHUNK):null};
}
async function previewFor(db,previewId,family) {
  id(previewId);
  await ensureManagementSchema(db);
  const row=await db.prepare("SELECT * FROM mcp_material_pdf_previews WHERE id=? AND family_hash=?").bind(previewId,family).first();
  if(!row)fail(404,"Material preview not found for this connection");
  const p=JSON.parse(row.payload);
  if(await hash(JSON.stringify(p.diff))!==row.diff_hash)fail(409,"Material preview integrity check failed");
  return {...row,p};
}
async function receiptFor(db,changeId,family) {
  id(changeId);
  // Receipt reads never create tables or mutate durable state.
  if(!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mcp_material_pdf_changes'").first())return null;
  const row=await db.prepare("SELECT * FROM mcp_material_pdf_changes WHERE id=? AND family_hash=?").bind(changeId,family).first();
  return row?{...JSON.parse(row.receipt),diff_hash:row.diff_hash,applied_at:new Date(row.applied_at).toISOString()}:null;
}
const stagingKey=(previewId,index)=>"materials-mcp-staging/"+previewId+"/"+index;
async function cleanupStaging(env,db,previewId,blob){
  // Only ephemeral, exact staged upload keys are ever removed.
  if(!materialUuid.test(previewId)||blob&&!integer(blob.size,5,MAX_UPLOAD))return;
  try{
    if(blob)await env.MATERIALS_BUCKET.delete(Array.from({length:Math.ceil(blob.size/CHUNK)},(_,i)=>stagingKey(previewId,i)));
    await db.prepare("UPDATE mcp_material_pdf_previews SET cleaned_at=? WHERE id=?").bind(Date.now(),previewId).run();
  }catch{/* private staging buffers are retained on uncertain cleanup */}
}
async function cleanupExpiredStaging(env,db,family,now){
  // Bounded best effort on new previews, never on a read; keep all receipts
  // and committed versions. Do not reset the rolling creation quota.
  try{
    const {results}=await db.prepare("SELECT id,payload FROM mcp_material_pdf_previews WHERE family_hash=? AND expires<=? AND cleaned_at IS NULL ORDER BY created_at LIMIT 3").bind(family,now).all();
    for(const row of results)await cleanupStaging(env,db,row.id,JSON.parse(row.payload).blob);
  }catch{/* cleanup is not a prerequisite for a valid preview */}
}
async function readObject(env,key,expectedLength,expectedSha){
  const obj=await env.MATERIALS_BUCKET.get(key);
  if(!obj||obj.size!==expectedLength)return null;
  const bytes=await readBytes(obj);
  if(!bytes||bytes.length!==expectedLength||await hash(bytes)!==expectedSha)return null;
  return bytes;
}
// R2's conditional write is atomic; never replace bytes that may have been
// committed by a prior request. Verify the actual stored content on retries.
async function putImmutable(env,key,bytes,wanted,mime){
  try{
    await env.MATERIALS_BUCKET.put(key,bytes,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:mime},customMetadata:{sha256:wanted}});
  }catch{/* A lost response is not proof of failure. Verify the exact bytes. */}
  if(!await readObject(env,key,bytes.length,wanted))fail(409,"Immutable upload could not be verified; no metadata was changed");
}
async function upload(env,args,family){
  strict(args,["preview_id","index","base64","sha256"],["preview_id","index","base64","sha256"]);
  const db=dbOf(env),row=await previewFor(db,args.preview_id,family);
  if(row.expires<=Date.now()||await receiptFor(db,row.id,family))fail(409,"Material preview expired or already applied");
  const blob=row.p.blob;
  if(!blob)fail(400,"This operation has no file bytes");
  const count=Math.ceil(blob.size/CHUNK);
  if(!integer(args.index,0,count-1))fail(400,"Invalid upload chunk index");
  const length=Math.min(CHUNK,blob.size-args.index*CHUNK),bytes=decode64(args.base64,length),wanted=sha(args.sha256);
  if(await hash(bytes)!==wanted)fail(400,"Chunk SHA-256 mismatch");
  await putImmutable(env,stagingKey(row.id,args.index),bytes,wanted,"application/octet-stream");
  return {preview_id:row.id,index:args.index,byte_length:length,sha256:wanted,staged:true};
}
async function assemble(env,previewId,blob) {
  const bytes=new Uint8Array(blob.size),count=Math.ceil(blob.size/CHUNK);
  // At most 35 objects for 8 MiB; keep below Workers' free subrequest limit.
  for(let i=0;i<count;i++){
    const expected=Math.min(CHUNK,blob.size-i*CHUNK),obj=await env.MATERIALS_BUCKET.get(stagingKey(previewId,i));
    if(!obj||obj.size!==expected)fail(409,"Missing or invalid PDF upload chunk "+i);
    const part=await readBytes(obj);
    if(!part||part.length!==expected)fail(409,"Invalid PDF upload chunk "+i);
    bytes.set(part,i*CHUNK);
  }
  if(await hash(bytes)!==blob.sha256)fail(409,"Assembled PDF SHA-256 mismatch");
  if(dec.decode(bytes.subarray(0,5))!=="%PDF-"||!dec.decode(bytes.subarray(Math.max(0,bytes.length-2048))).includes("%%EOF"))
    fail(400,"Uploaded bytes do not have a PDF header and end marker");
  return bytes;
}
async function apply(env,args,family){
  strict(args,["preview_id","diff_hash","confirm"],["preview_id","diff_hash","confirm"]);
  if(args.confirm!==true)fail(400,"Review the exact diff and set confirm=true");
  const db=dbOf(env),previewId=id(args.preview_id),diffHash=sha(args.diff_hash);
  const prior=await receiptFor(db,previewId,family);
  if(prior){if(prior.diff_hash!==diffHash)fail(409,"Material diff changed");return {...prior,already_applied:true};}
  const stage=await previewFor(db,previewId,family),p=stage.p;
  if(stage.diff_hash!==diffHash||stage.expires<=Date.now())fail(409,"Material preview expired or diff changed");
  const current=await readMaterialSnapshot(db);
  if(JSON.stringify(guardedSnapshot(current))!==JSON.stringify(p.expected))fail(409,"Material library changed; prepare a new diff");
  if(p.old){
    const row=fileFor(current,p.old.row.id),info=await inspect(env,row);
    if(info.revision!==p.old.revision||info.head.etag!==p.old.etag)fail(409,"Previous PDF revision changed");
  }
  if(p.blob){
    try{
      const bytes=await assemble(env,previewId,p.blob);
      await putImmutable(env,p.blob.key,bytes,p.blob.sha256,MIME);
    }catch(err){
      // A concurrent identical confirmation may have committed and cleaned its
      // temporary chunks. Return the exact receipt, not an ambiguous retry.
      const replay=await receiptFor(db,previewId,family);
      if(replay&&replay.diff_hash===diffHash)return {...replay,already_applied:true};
      throw err;
    }
  }
  // Only the immutable byte version has been staged; the private file metadata and
  // receipt are committed in one D1 transaction guarded by the exact native graph.
  // No existing object is deleted or overwritten, even on an uncertain failure.
  const {condition,parameters}=guardSQL(p.expected);
  const appliedAt=Date.now();
  if(stage.expires<=appliedAt)fail(409,"Material preview expired before commit");
  const receipt={change_id:previewId,diff:p.diff,verified:true};
  const guard=db.prepare("INSERT INTO mcp_material_pdf_changes(id,family_hash,diff_hash,applied_at,receipt,guard) SELECT ?,?,?,?,?,CASE WHEN ("+condition+") THEN 1 ELSE 0 END")
    .bind(previewId,family,diffHash,appliedAt,JSON.stringify(receipt),...parameters);
  let mutation;
  if(p.operation==="create_folder"){
    const row=p.diff.new_folder;
    mutation=db.prepare("INSERT INTO material_folders(id,name,parent_id,sort_order) SELECT ?,?,?,COALESCE(MAX(sort_order),-1)+1 FROM material_folders WHERE parent_id IS ?")
      .bind(row.id,row.name,row.parent_id,row.parent_id);
  }else if(p.operation==="add_pdf"){
    const row=p.diff.new_file;
    mutation=db.prepare("INSERT INTO material_files(id,folder_id,name,object_key,mime_type,size,sort_order) SELECT ?,?,?,?,?,?,COALESCE(MAX(sort_order),-1)+1 FROM material_files WHERE folder_id IS ?")
      .bind(row.id,row.folder_id,row.name,p.blob.key,MIME,p.blob.size,row.folder_id);
  }else{
    mutation=db.prepare("UPDATE material_files SET object_key=?,mime_type=?,size=? WHERE id=? AND object_key=?").bind(p.blob.key,MIME,p.blob.size,p.old.row.id,p.old.row.object_key);
  }
  try{await db.batch([guard,mutation]);}
  catch{
    const replay=await receiptFor(db,previewId,family);
    if(replay&&replay.diff_hash===diffHash)return {...replay,already_applied:true};
    fail(409,"Material commit not confirmed; review current metadata and receipt before retrying");
  }
  const result=await receiptFor(db,previewId,family);
  if(!result)fail(503,"Material commit outcome uncertain; check receipt with exact preview ID");
  // Staging chunks are ephemeral upload buffers, never file-library objects.
  // Cleanup must not affect the success of the committed, immutable PDF.
  await cleanupStaging(env,db,previewId,p.blob);
  return {...result,already_applied:false};
}
export async function callMaterialsManagement(env,toolName,args,auth){
  const tool=materialsManagementTools.find(t=>t.name===toolName);
  if(!tool)fail(404,"Unknown material tool");
  if(env.WORKS_MATERIAL_MANAGEMENT_ENABLED!=="true"||typeof auth?.fid!=="string"||!auth.fid||typeof auth.email!=="string"||auth.email.toLowerCase()!==String(env.ALLOWED_EMAIL||"").toLowerCase()||
    !(auth.scope==="materials:manage"||auth.scope==="materials:read"&&readNames.has(toolName)))fail(403,"A fresh isolated owner material grant is required");
  if(toolName==="list_material_pdf_folders")return list(env,args,"folders");
  if(toolName==="list_material_pdfs")return list(env,args,"files");
  if(toolName==="get_material_pdf")return get(env,args);
  if(toolName==="read_material_pdf_chunk")return readChunk(env,args);
  const family=await hash(auth.fid);
  if(toolName==="prepare_material_pdf_change")return prepare(env,args,family);
  if(toolName==="upload_material_pdf_chunk")return upload(env,args,family);
  if(toolName==="apply_material_pdf_change")return apply(env,args,family);
  strict(args,["change_id"],["change_id"]);
  const receipt=await receiptFor(dbOf(env),args.change_id,family);
  if(!receipt)fail(404,"Material change receipt not found for this connection");
  return receipt;
}
