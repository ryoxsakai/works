import test from "node:test";
import assert from "node:assert/strict";
import {callPrintIntegration,callMaterialPrintIntegration} from "../src/print-integration-mcp.js";
import {createPrintFixture} from "./print-integration-fixture.mjs";
import {decodeWorksPrintQR} from "../../print/qr/codec.mjs";

test("snapshot uses six selected print modes, exact QR mode and private sources",async t=>{
  const f=createPrintFixture();t.after(f.close);
  for(const raw of [
    "WTEST1:V1:10:U1:A3L:S:1:A3L:BW:100-R-M-314",
    "WTEST1:V2:TARGET-HEAD:01:B5P:DL:1:B5P:BW:-",
    "WTEST1:G1:20:49:A3L:DS:1:A4P:BW:15-S-X-314",
    "WTEST1:G2:RANDOM-REVIEW-BASIC:01:A4P:S:0:N:BW:-",
    "WTEST2:G3:RAPID:01:A4P:S:2:A4P:BW:-",
    "WTEST1:R1:BASIC-INTERPRETATION:25:A4P:DL:1:A4P:BW:H"
  ]){
    const b=await f.prepare({raw});
    assert.equal(b.raw,raw);assert.equal(b.physical_print,false);
    assert.equal(b.validation_level,"data_validated_not_rendered");
    assert.match(b.snapshot_sha256,/^[0-9a-f]{64}$/);
    assert.ok(b.parts.every(p=>p.pages===null&&p.preview_url.includes("#job=")));
    assert.ok(decodeWorksPrintQR(b.raw));
    assert.equal(JSON.stringify(b).includes("object_key"),false);
    assert.equal(JSON.stringify(b).includes("isolated-fixture"),false);
  }
  const read=await f.prepare({raw:"WTEST1:R1:BASIC-INTERPRETATION:25:A4P:DL:1:A4P:BW:H"});
  assert.equal(read.responses["/api/material-library/folders"].body.length,1);
  assert.equal(Object.values(read.responses).some(r=>Array.isArray(r.body)&&r.body.some(x=>x.name==="fixture.pdf")),false);
});

test("rejects forged IDs, absent units, incompatible paper, scopes and disabled gate",async t=>{
  const f=createPrintFixture();t.after(f.close);
  for(const raw of ["WTEST1:V1:11:U2:A3L:S:0:N:BW:100-R-M-314","WTEST1:G1:20:48:A4P:S:0:N:BW:20-S-X-1","WTEST1:V2:TARGET-HEAD:20:A4P:S:0:N:BW:-","WTEST1:V1:11:U2:A4P:S:0:N:BW:1-S-S-1","WTEST1:R1:UNKNOWN:01:A4P:S:0:N:BW:H", "WTEST1:V1:10:R1-121:A4P:S:0:N:BW:50-S-M-1"]) await assert.rejects(f.prepare({raw}));
  const args={raw:"WTEST1:V1:10:U1:A4P:S:0:N:BW:50-S-M-1"};
  for(const auth of [{...f.auth,scope:"schedule:read"},{...f.auth,scope:"print:write"},{...f.auth,scope:"materials:read"},{...f.auth,fid:null},{...f.auth,email:"other@example.test"}])await assert.rejects(callPrintIntegration(f.env,"prepare_works_test_print",args,auth),{status:403});
  await assert.rejects(callPrintIntegration({...f.env,WORKS_PRINT_MANAGEMENT_ENABLED:"false"},"prepare_works_test_print",args,f.auth),{status:403});
});

test("material QR stays isolated, validates scanner settings and PDF path",async t=>{
  const f=createPrintFixture();t.after(f.close);
  const a={file_id:f.pdfId,settings:{layout:"B",paper:"B4",up:2,sides:"D"}}, name="prepare_works_material_print";
  await assert.rejects(callMaterialPrintIntegration(f.env,name,a,f.auth),{status:403});
  const auth={...f.auth,scope:"materials:read"};
  const r=await callMaterialPrintIntegration(f.env,name,a,auth);
  assert.equal(r.raw,"WORKSM1|"+f.pdfId+"|B|B4|2|D");
  assert.equal(r.pdf_pages,null);assert.equal(r.physical_print,false);
  assert.equal(JSON.stringify(r).includes("object_key"),false);
  await assert.rejects(callMaterialPrintIntegration(f.env,name,{...a,settings:{...a.settings,up:1}},auth),{status:400});
  f.materials.prepare("UPDATE material_files SET object_key='https://invalid.example' WHERE id=?").run(f.pdfId);
  await assert.rejects(callMaterialPrintIntegration(f.env,name,a,auth),{status:404});
});


test("selected interpretation packet uses active managed overlay and rejects stale source without fallback",async t=>{
  const f=createPrintFixture();t.after(f.close);
  const overlay=f.activateReadingOverlay();
  const raw="WTEST1:R1:BASIC-INTERPRETATION:25:A4P:DL:1:A4P:BW:H", path="/api/print/private-packets/reading1/basic-interpretation";
  const result=await f.prepare({raw});
  assert.equal(result.responses[path].status,200);
  assert.equal(result.responses[path].body.packet.rounds[24].questions[0].translation,"新しい合成版");
  assert.equal(result.responses["/api/material-library/folders"],undefined);
  overlay.changeBase();
  await assert.rejects(f.prepare({raw}),{status:409});
});
