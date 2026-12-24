import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { Miniflare } from "miniflare";
import worker from "../src/index.js";
import { callMaterialsManagement as call, materialsManagementTools, materialsManagementReadTools } from "../src/materials-management-mcp.js";
import { isCanonicalMaterialPdfKey } from "../src/material-pdf-key.js";
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const pdf=label=>Buffer.from("%PDF-1.4\nSynthetic fixture "+label+"\n%%EOF\n");
const rootId="a0000000-0000-4000-8000-000000000001";
const otherId="a0000000-0000-4000-8000-000000000002";
const fileId="b0000000-0000-4000-8000-000000000001";
const hiddenId="a0000000-0000-4000-8000-000000000003";
const hiddenFileId="b0000000-0000-4000-8000-000000000003";
const owner={fid:"synthetic-manage-family",scope:"materials:manage",email:"owner@example.test"};
async function fixture(t){
  const mf=new Miniflare({modules:true,script:"export default{fetch(){return new Response('fixture')}}",compatibilityDate:"2026-08-01",d1Databases:{DB:"auth-synthetic",MATERIALS_DB:"material-synthetic"},r2Buckets:{MATERIALS_BUCKET:"material-synthetic"}});
  t.after(()=>mf.dispose());
  const DB=await mf.getD1Database("MATERIALS_DB"),bucket=await mf.getR2Bucket("MATERIALS_BUCKET");
  const env={DB:await mf.getD1Database("DB"),MATERIALS_DB:DB,MATERIALS_BUCKET:bucket,WORKS_MATERIAL_MANAGEMENT_ENABLED:"true",ALLOWED_EMAIL:owner.email,ALLOWED_ORIGIN:"https://example.test",SESSION_SECRET:"synthetic-only"};
  await DB.batch([
    DB.prepare("CREATE TABLE material_folders(id TEXT PRIMARY KEY,name TEXT NOT NULL,parent_id TEXT,sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT(datetime('now')))"),
    DB.prepare("CREATE TABLE material_files(id TEXT PRIMARY KEY,folder_id TEXT,name TEXT NOT NULL,object_key TEXT NOT NULL UNIQUE,mime_type TEXT,size INTEGER NOT NULL DEFAULT 0,sort_order INTEGER NOT NULL DEFAULT 0,material_code TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT(datetime('now')))"),
    DB.prepare("INSERT INTO material_folders(id,name) VALUES(?,?),(?,?),(?,?)").bind(rootId,"Synthetic A",otherId,"Synthetic B",hiddenId,"テスト印刷・文法Ⅲ"),
    DB.prepare("INSERT INTO material_files(id,folder_id,name,object_key,mime_type,size) VALUES(?,?,?,?,?,?),(?,?,?,?,?,?)").bind(fileId,rootId,"sample.pdf","materials/"+fileId,"application/pdf",pdf("old").length,hiddenFileId,hiddenId,"hidden.pdf","materials/"+hiddenFileId,"application/pdf",pdf("old").length)
  ]);
  await bucket.put("materials/"+fileId,new Uint8Array(pdf("old")),{httpMetadata:{contentType:"application/pdf"}});
  await bucket.put("materials/"+hiddenFileId,new Uint8Array(pdf("old")));
  const run=(n,a,auth=owner)=>call(env,n,a,auth);
  const prep=(a)=>run("prepare_material_pdf_change",a);
  const stage=async p=>{
    const bytes=p.bytes;
    for(let i=0;i<p.preview.chunk_count;i++){
      const part=bytes.subarray(i*p.preview.chunk_size,(i+1)*p.preview.chunk_size);
      await run("upload_material_pdf_chunk",{preview_id:p.preview.preview_id,index:i,base64:part.toString("base64"),sha256:sha(part)});
    }
  };
  const apply=preview=>run("apply_material_pdf_change",{preview_id:preview.preview_id,diff_hash:preview.diff_hash,confirm:true});
  return {env,DB,bucket,run,prep,stage,apply};
}
test("owner-only exact folder/PDF listing and chunk transfer; deny write scopes on read token",async t=>{
  const f=await fixture(t);
  const read={...owner,scope:"materials:read",fid:"synthetic-read-family"};
  const dirs=await f.run("list_material_pdf_folders",{folder_id:null,limit:1},read);
  assert.equal(dirs.folders[0].id,rootId);assert.equal(dirs.next_cursor,rootId);
  const more=await f.run("list_material_pdf_folders",{folder_id:null,cursor:dirs.next_cursor},read);
  assert.deepEqual(more.folders.map(row=>row.id),[otherId]);
  const files=await f.run("list_material_pdfs",{folder_id:rootId,query:"SAMPLE"},read);
  assert.equal(files.files[0].id,fileId);assert.ok(!Object.hasOwn(files.files[0],"object_key"));
  assert.equal((await f.run("list_material_pdfs",{folder_id:rootId,query:"absent"},read)).files.length,0);
  const metadata=await f.run("get_material_pdf",{file_id:fileId},read);
  assert.equal(metadata.sha256,sha(pdf("old")));
  const part=await f.run("read_material_pdf_chunk",{file_id:fileId,revision:metadata.revision,index:0},read);
  assert.deepEqual(Buffer.from(part.base64,"base64"),pdf("old"));
  assert.equal(part.sha256,sha(pdf("old")));
  await assert.rejects(f.run("read_material_pdf_chunk",{file_id:fileId,revision:"a".repeat(64),index:0},read),/revision changed/);
  await assert.rejects(f.run("get_material_pdf",{file_id:hiddenFileId},read),/not found/);
  await assert.rejects(f.run("list_material_pdfs",{folder_id:hiddenId},read),/not found/);
  await assert.rejects(f.run("get_material_pdf",{file_id:fileId,object_key:"secrets/file"},read),/fields/);
  for(const auth of [{...read,scope:"schedule:read"},{...read,scope:"materials:read materials:manage"},{...read,fid:""},{...read,email:"not-owner@example.test"}])await assert.rejects(f.run("get_material_pdf",{file_id:fileId},auth),/grant/);
  await assert.rejects(f.run("prepare_material_pdf_change",{operation:"create_folder",folder_id:rootId,name:"No"},read),/grant/);
  f.env.WORKS_MATERIAL_MANAGEMENT_ENABLED="false";
  await assert.rejects(f.run("get_material_pdf",{file_id:fileId},read),/grant/);
  assert.equal(materialsManagementTools.filter(t=>t.annotations.readOnlyHint).length,5);
  assert.equal(materialsManagementReadTools.length,4);
  await assert.rejects(f.run("get_material_pdf_change",{change_id:fileId},read),/grant/);
});
test("folder creation, upload and immutable same-ID replacement; actual private print route remains compatible",async t=>{
  const f=await fixture(t);
  const folder=await f.prep({operation:"create_folder",folder_id:rootId,name:"New Folder"});
  assert.equal((await f.DB.prepare("SELECT count(*) n FROM material_folders").first()).n,3);
  await assert.rejects(f.run("apply_material_pdf_change",{preview_id:folder.preview_id,diff_hash:folder.diff_hash,confirm:false}),/confirm/);
  const created=await f.apply(folder);assert.equal(created.verified,true);
  assert.equal((await f.apply(folder)).already_applied,true);
  const folderId=folder.diff.new_folder.id;
  const bytes=pdf("new");
  const added=await f.prep({operation:"add_pdf",folder_id:folderId,name:"new.pdf",byte_length:bytes.length,sha256:sha(bytes)});
  await assert.rejects(f.apply(added),/Missing/);
  await f.stage({bytes,preview:added});
  const addedReceipt=await f.apply(added);
  const newId=added.diff.new_file.id;
  assert.equal(addedReceipt.change_id,added.preview_id);
  assert.equal((await f.apply(added)).already_applied,true);
  const current=await f.run("get_material_pdf",{file_id:newId});
  assert.equal(current.sha256,sha(bytes));
  const replacement=pdf("updated");
  const replace=await f.prep({operation:"replace_pdf",file_id:newId,revision:current.revision,byte_length:replacement.length,sha256:sha(replacement)});
  await f.stage({bytes:replacement,preview:replace});
  await f.apply(replace);
  const reread=await f.run("get_material_pdf",{file_id:newId});
  assert.equal(reread.sha256,sha(replacement));assert.notEqual(reread.revision,current.revision);
  const row=await f.DB.prepare("SELECT * FROM material_files WHERE id=?").bind(newId).first();
  assert.equal(row.object_key,"materials/"+newId+"/versions/"+replace.preview_id);
  assert.equal(row.name,"new.pdf");assert.equal(row.folder_id,folderId);
  assert.equal(await (await f.bucket.get("materials/"+newId)).text(),bytes.toString());
  // The actual existing print endpoint follows the new metadata pointer, with
  // strict canonical same-ID version validation and a private owner session.
  const token=(()=>{const payload=Buffer.from(JSON.stringify({email:owner.email,exp:Date.now()+60000})).toString("base64url");return payload+"."+createHmac("sha256",f.env.SESSION_SECRET).update(payload).digest("base64url");})();
  const auth={Authorization:"Bearer "+token};
  const result=await worker.fetch(new Request(f.env.ALLOWED_ORIGIN+"/api/print-materials/pdf?id="+newId,{headers:auth}),f.env);
  assert.equal(result.status,200);
  assert.equal(await result.text(),replacement.toString());
  assert.equal(result.headers.get("Cache-Control"),"private, no-store");
  const catalog=await worker.fetch(new Request(f.env.ALLOWED_ORIGIN+"/api/print-materials/catalog?folder="+folderId,{headers:auth}),f.env);
  assert.equal(catalog.status,200);
  assert.equal((await catalog.json()).files[0].id,newId);
  const noAuth=await worker.fetch(new Request(f.env.ALLOWED_ORIGIN+"/api/print-materials/pdf?id="+newId),f.env);
  assert.equal(noAuth.status,401);
  assert.equal(isCanonicalMaterialPdfKey(newId,"materials/"+fileId+"/versions/"+replace.preview_id),false);
  const receipt=await f.run("get_material_pdf_change",{change_id:replace.preview_id});assert.equal(receipt.diff.before.sha256,sha(bytes));
});
test("invalid upload, family isolation, stale metadata, expiry and diff guards fail closed",async t=>{
  const f=await fixture(t);
  const bytes=pdf("new version"),metadata=await f.run("get_material_pdf",{file_id:fileId});
  const a=await f.prep({operation:"replace_pdf",file_id:fileId,revision:metadata.revision,byte_length:bytes.length,sha256:sha(bytes)});
  await assert.rejects(f.run("upload_material_pdf_chunk",{preview_id:a.preview_id,index:0,base64:bytes.toString("base64"),sha256:sha(bytes)},{...owner,fid:"other-family"}),/not found/);
  await assert.rejects(f.run("upload_material_pdf_chunk",{preview_id:a.preview_id,index:0,base64:bytes.toString("base64"),sha256:"f".repeat(64)}),/SHA-256 mismatch/);
  await f.stage({bytes,preview:a});
  const other=Buffer.from(bytes);other[other.length-9]=0x61;
  await assert.rejects(f.run("upload_material_pdf_chunk",{preview_id:a.preview_id,index:0,base64:other.toString("base64"),sha256:sha(other)}),/Immutable upload/);
  await assert.rejects(f.run("apply_material_pdf_change",{preview_id:a.preview_id,diff_hash:"f".repeat(64),confirm:true}),/diff changed/);
  await f.DB.prepare("UPDATE material_folders SET name='Changed' WHERE id=?").bind(otherId).run();
  await assert.rejects(f.apply(a),/Material library changed/);
  assert.equal((await f.run("get_material_pdf",{file_id:fileId})).sha256,metadata.sha256);
  const expired=await f.prep({operation:"create_folder",folder_id:rootId,name:"Expired"});
  await f.DB.prepare("UPDATE mcp_material_pdf_previews SET expires=0 WHERE id=?").bind(expired.preview_id).run();
  await assert.rejects(f.apply(expired),/expired/);
  const wrong=Buffer.from("not a valid pdf");
  const invalid=await f.prep({operation:"add_pdf",folder_id:rootId,name:"bad.pdf",byte_length:wrong.length,sha256:sha(wrong)});
  await f.stage({bytes:wrong,preview:invalid});
  await assert.rejects(f.apply(invalid),/PDF header/);
  assert.equal((await f.DB.prepare("SELECT count(*) n FROM mcp_material_pdf_changes").first()).n,0);
  assert.equal((await f.DB.prepare("SELECT count(*) n FROM material_files").first()).n,2);
});
test("multi-chunk upload and concurrent retries preserve metadata and immutable bytes",async t=>{
  const f=await fixture(t);
  const bytes=Buffer.concat([Buffer.from("%PDF-1.4\n"),Buffer.alloc(510000,0x41),Buffer.from("\n%%EOF\n")]);
  const preview=await f.prep({operation:"add_pdf",folder_id:rootId,name:"multi.pdf",byte_length:bytes.length,sha256:sha(bytes)});
  assert.equal(preview.chunk_count,3);
  await f.stage({bytes,preview});
  const id=preview.diff.new_file.id;
  const results=await Promise.allSettled([f.apply(preview),f.apply(preview)]);
  assert.ok(results.some(r=>r.status==="fulfilled"));
  assert.equal((await f.DB.prepare("SELECT count(*) n FROM material_files WHERE id=?").bind(id).first()).n,1);
  assert.equal((await f.DB.prepare("SELECT count(*) n FROM mcp_material_pdf_changes WHERE id=?").bind(preview.preview_id).first()).n,1);
  assert.equal((await f.apply(preview)).already_applied,true);
  const metadata=await f.run("get_material_pdf",{file_id:id});
  const chunks=[];
  for(let index=0;index<metadata.chunk_count;index++){
    const part=await f.run("read_material_pdf_chunk",{file_id:id,revision:metadata.revision,index});
    const data=Buffer.from(part.base64,"base64");
    assert.equal(sha(data),part.sha256);
    chunks.push(data);
  }
  assert.equal(sha(Buffer.concat(chunks)),sha(bytes));
});
test("D1 transaction rejects atomic conflict occurring after R2 upload and retains previous PDF",async t=>{
  const f=await fixture(t);
  const bytes=pdf("next"),metadata=await f.run("get_material_pdf",{file_id:fileId});
  const p=await f.prep({operation:"replace_pdf",file_id:fileId,revision:metadata.revision,byte_length:bytes.length,sha256:sha(bytes)});
  await f.stage({bytes,preview:p});
  // Simulate the native browser changing its metadata after the MCP read,
  // just before the guarded D1 transaction. The old pointer must remain.
  const nativeDb=f.env.MATERIALS_DB;
  let observed=false;
  f.env.MATERIALS_DB={
    prepare:(...args)=>nativeDb.prepare(...args),
    batch:async statements=>{
      if(statements.length===2&&!observed){
        observed=true;
        await nativeDb.prepare("UPDATE material_folders SET name='Browser changed' WHERE id=?").bind(otherId).run();
      }
      return nativeDb.batch(statements);
    }
  };
  await assert.rejects(f.apply(p),/commit not confirmed/);
  assert.equal(observed,true);
  const current=await nativeDb.prepare("SELECT object_key FROM material_files WHERE id=?").bind(fileId).first();
  assert.equal(current.object_key,"materials/"+fileId);
  assert.equal(await (await f.bucket.get(current.object_key)).text(),pdf("old").toString());
  assert.equal((await nativeDb.prepare("SELECT count(*) n FROM mcp_material_pdf_changes").first()).n,0);
});
