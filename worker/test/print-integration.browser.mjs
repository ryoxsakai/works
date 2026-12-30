import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {callMaterialPrintIntegration} from "../src/print-integration-mcp.js";
import {createPrintFixture} from "./print-integration-fixture.mjs";
import {renderWorksPrint,writeWorksMaterialQr} from "../../scripts/render-works-print.mjs";
// These synthetic fixtures have text only (no raster source figures). Check
// the rendered PDF, not just browser CSS: a full-page filter causes 300dpi
// page images, losing extractable text and increasing the file size.
function assertMonochromeVectorPdf(file) {
  const fonts=execFileSync("pdffonts",[file],{encoding:"utf8"});
  assert.match(fonts,/^.+ yes\s+yes\s+yes\s+\d+\s+\d+$/m,"PDF must contain embedded, subset, Unicode text fonts");
  const images=execFileSync("pdfimages",["-list",file],{encoding:"utf8"});
  assert.equal(images.trim().split(/\r?\n/).length,2,"Text-only paper must not contain raster images");
  const raster=execFileSync("pdftoppm",["-r","36","-f","1","-l","1",file]);
  const header=raster.subarray(0,100).toString("ascii").match(/^P6\s+(\d+)\s+(\d+)\s+255\s/);
  assert.ok(header,"Invalid RGB raster");
  const start=header[0].length;
  assert.equal(raster.length,start+3*Number(header[1])*Number(header[2]));
  for(let i=start;i<raster.length;i+=3)
    assert.ok(raster[i]===raster[i+1]&&raster[i]===raster[i+2],"QR print contains colored pixels");
}
const f=createPrintFixture(),base=fs.mkdtempSync(path.join(os.tmpdir(),"works-pdf-fixture-"));
const tests=[
  ["word1-100","WTEST1:V1:10:U1:A3L:S:1:A3L:BW:100-R-M-314",["Q","A"]],
  ["word1-b5","WTEST1:V1:10:R1-100:B5P:DL:0:N:BW:40-S-M-1",["Q"]],
  ["word2","WTEST1:V2:TARGET-HEAD:01:B5P:DL:1:B5P:BW:-",["Q","A"]],
  ["grammar1","WTEST1:G1:20:49:A4L:DS:1:A4P:BW:15-S-X-314",["Q","A"]],
  ["grammar2","WTEST1:G2:RANDOM-REVIEW-BASIC:01:A4P:S:0:N:BW:-",["Q"]],
  ["grammar3-answer","WTEST2:G3:RAPID:01:A4P:S:2:A4P:BW:-",["A"]],
  ["reading1","WTEST1:R1:BASIC-INTERPRETATION:25:A4P:DL:1:A4P:BW:H",["Q","A"]]
];
try{
  for(const [id,raw,parts] of tests){
    const target=path.join(base,id);
    const report=await renderWorksPrint(await f.prepare({raw}),target);
    assert.equal(report.physical_print,false);
    assert.equal(report.validation_level,"actual_pdf");
    assert.deepEqual(Object.keys(report.parts),parts);
    for(const p of parts){
      assert.equal(report.parts[p].raster_checked_pages,report.parts[p].actual_pages);
      assert.equal(report.parts[p].dom_overflow,0);
      assert.equal(report.parts[p].dom_text_outside,0);
      const pdfPath=path.join(target,p==="Q"?"problem.pdf":"answer.pdf");
      assert.ok(fs.existsSync(pdfPath));
      assert.equal(report.parts[p].nonextractable_text_pages,0);
      assertMonochromeVectorPdf(pdfPath);
    }
    assert.ok(fs.existsSync(path.join(target,"print-qr.svg")));
    console.log(id,JSON.stringify(Object.fromEntries(parts.map(p=>[p,{pages:report.parts[p].actual_pages,paper:report.parts[p].paper}]))));
  }
  f.activateReadingOverlay();
  const over=await f.prepare({raw:"WTEST2:R1:BASIC-INTERPRETATION:25:A4P:S:2:A4P:BW:H"});
  assert.equal(over.responses["/api/print/private-packets/reading1/basic-interpretation"].body.packet.rounds[24].questions[0].translation,"新しい合成版");
  const overReport=await renderWorksPrint(over,path.join(base,"reading-overlay"));
  assert.equal(overReport.parts.A.actual_pages,1);
  assert.equal(overReport.parts.Q,undefined);
  console.log("managed-reading-overlay",JSON.stringify({A:{pages:overReport.parts.A.actual_pages,paper:overReport.parts.A.paper}}));
  const material=await callMaterialPrintIntegration(f.env,"prepare_works_material_print",{file_id:f.pdfId,settings:{layout:"B",paper:"A3",sides:"D",up:2}},{...f.auth,scope:"materials:read"});
  const matDir=path.join(base,"material");
  assert.equal(writeWorksMaterialQr(material,matDir).physical_print,false);
  assert.ok(fs.existsSync(path.join(matDir,"material-print-qr.svg")));
  assert.throws(()=>writeWorksMaterialQr({...material,raw:"bad"},path.join(base,"bad-material")));
  const b=await f.prepare({raw:tests[0][1]});
  const invalid={...b,responses:{...b.responses,"/api/print/word-books":{status:200,body:[]}}};
  await assert.rejects(renderWorksPrint(invalid,path.join(base,"invalid")),/checksum/);
  assert.equal(fs.existsSync(path.join(base,"invalid")),false);
}finally{
  f.close();
  // Synthetic PDF fixtures are temporary; leave no repo artifacts.
  if(process.env.WORKS_KEEP_SYNTHETIC_PDFS==="1")console.log("Synthetic fixture output:",base);
  else fs.rmSync(base,{recursive:true,force:true});
}
