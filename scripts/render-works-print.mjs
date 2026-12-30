#!/usr/bin/env node
// Private, offline renderer for prepare_works_test_print snapshots. Chromium
// renders the actual Works QR import path; never calls window.print or CUPS.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createHash, timingSafeEqual } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { decodeWorksPrintQR,paperSides,previewLink } from "../print/qr/codec.mjs";
import {encodeMaterialQR} from "../print/qr/material-codec.mjs";
const require=createRequire(import.meta.url), root=fileURLToPath(new URL("../",import.meta.url));
const origin="https://works-print.invalid";
const assert=(v,m)=>{if(!v)throw Error(m);};
const secureWrite=(file,bytes)=>fs.writeFileSync(file,bytes,{flag:"wx",mode:0o600});
const dimension={A4P:[595.28,841.89],B5P:[515.91,728.50],A4L:[841.89,595.28],A3L:[1190.55,841.89]};

function parse(raw) {
  const b=raw.structuredContent||raw.result?.structuredContent||raw;
  assert(b?.format==="works-print-snapshot-v1"&&b.physical_print===false&&typeof b.snapshot_sha256==="string"&&/^[a-f0-9]{64}$/.test(b.snapshot_sha256),"Invalid private print snapshot.");
  const job=decodeWorksPrintQR(b.raw);
  assert(job?.raw===b.raw,"Invalid QR.");
  const checksum=createHash("sha256").update(JSON.stringify({format:b.format,raw:b.raw,parts:b.parts,responses:b.responses})).digest();
  assert(timingSafeEqual(checksum,Buffer.from(b.snapshot_sha256,"hex")),"Snapshot checksum mismatch.");
  const expected=["Q","A"].filter(p=>p==="Q"?!job.answerOnly:job.withAnswer);
  assert(Array.isArray(b.parts)&&b.parts.length===expected.length&&b.parts.every((x,i)=>x?.part===expected[i]&&x.paper===(x.part==="Q"?job.paper:job.answerPaper)&&x.sides===paperSides(x.paper,job.sides)),"Invalid part settings.");
  assert(b.responses&&Object.keys(b.responses).length<=20&&JSON.stringify(b.responses).length<1_000_000,"Invalid response snapshot.");
  return b;
}

function qrSvg(raw,mode="Alphanumeric") {
  // Exact vendored QR encoder also used in print/qr/. No network, no SVG text
  // interpolation from the payload, only black square coordinates.
  const sandbox={module:{exports:{}},exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,"print/qr/qrcode-generator-2.0.4.js"),"utf8"),sandbox,{timeout:1000});
  const q=sandbox.module.exports(0,"M");q.addData(raw,mode);q.make();
  const n=q.getModuleCount(),d=[];
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))d.push("M"+(x+4)+","+(y+4)+"h1v1h-1z");
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(n+8)+' '+(n+8)+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="'+d.join("")+'"/></svg>';
}

// QR sheets use grayscale paper colors while preserving vector text and rules.
// Bitmap figures may still rasterize; independently check ink bounds on every
// page and text bounds when extractable. Do not claim extraction for image-only pages.
function rasterCheck(file,dir,pages) {
  execFileSync("pdftoppm",["-r","72","-gray",file,path.join(dir,"raster")],{stdio:"ignore"});
  const files=fs.readdirSync(dir).filter(n=>/^raster-\d+\.pgm$/.test(n));
  assert(files.length===pages,"PDF raster page count differs from the renderer.");
  for(const name of files){
    const b=fs.readFileSync(path.join(dir,name));
    const header=b.subarray(0,100).toString("ascii").match(/^P5\s+(\d+)\s+(\d+)\s+255\s/);
    assert(header,"Invalid raster page.");
    const width=Number(header[1]),height=Number(header[2]),offset=header[0].length;
    assert(b.length===offset+width*height,"Invalid raster byte count.");
    let ink=0,edge=0;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(b[offset+y*width+x]<200){
      ink++;if(x<=2||y<=2||x>=width-3||y>=height-3)edge++;
    }
    assert(ink>100&&edge===0,"PDF raster has missing or edge-clipped content.");
  }
  return files.length;
}

function validatePdf(pdf,part,pages) {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"works-private-pdf-"));
  try{
    const file=path.join(tmp,"page.pdf");secureWrite(file,pdf);
    const info=execFileSync("pdfinfo",[file],{encoding:"utf8"});
    const n=Number(info.match(/^Pages:\s+(\d+)/m)?.[1]);
    assert(n===pages,"PDF page count differs from the Works renderer.");
    const bbox=execFileSync("pdftotext",["-bbox",file,"-"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]});
    let count=0,clipped=0,rasterized=0;
    for(const match of bbox.matchAll(/<page width="([0-9.]+)" height="([0-9.]+)">([\s\S]*?)<\/page>/g)){
      count++;const w=Number(match[1]),h=Number(match[2]),[ew,eh]=dimension[part.paper];
      assert(Math.abs(w-ew)<2&&Math.abs(h-eh)<2,"PDF paper size differs from the QR.");
      let words=0;
      for(const word of match[3].matchAll(/<word xMin="([-0-9.]+)" yMin="([-0-9.]+)" xMax="([-0-9.]+)" yMax="([-0-9.]+)">/g)){
        words++;
        const [x,y,r,b]=word.slice(1).map(Number);
        if(x<-1||y<-1||r>w+1||b>h+1)clipped++;
      }
      if(!words)rasterized++;
    }
    assert(count===pages&&clipped===0,"PDF bbox inspection found missing pages or out-of-page text.");
    const rasterPages=rasterCheck(file,tmp,pages);
    return {actual_pages:n,dimensions_pt:dimension[part.paper],bbox_pages:count,clipped_words:clipped,raster_checked_pages:rasterPages,nonextractable_text_pages:rasterized,sha256:createHash("sha256").update(pdf).digest("hex")};
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}

export async function renderWorksPrint(bundle,output) {
  const b=parse(bundle);
  assert(!fs.existsSync(output),"Choose a new private output directory.");
  const pw=require(process.env.PLAYWRIGHT_MODULE||path.join(root,"worker/node_modules/playwright"));
  const launch={headless:true,args:["--disable-dev-shm-usage"],executablePath:process.env.CHROMIUM_PATH||undefined};
  if(process.env.WORKS_CHROMIUM_MODULE){
    const loaded=require(process.env.WORKS_CHROMIUM_MODULE),c=loaded.default||loaded;
    launch.executablePath=await c.executablePath();
    launch.args=c.args;
  }
  const browser=await pw.chromium.launch(launch);
  const outputs=[];
  try{
    for(const part of b.parts){
      const ctx=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:"block",acceptDownloads:false,reducedMotion:"reduce"});
      try{
        const page=await ctx.newPage();let pageErrors=0,unexpected=0,blockedFonts=0;
        page.on("pageerror",()=>pageErrors++);
        await ctx.addInitScript(()=>{window.__worksPrintCalls=0;window.print=()=>{window.__worksPrintCalls++;throw Error("Physical printing disabled");};});
        await ctx.route("**/*",async r=>{
          const u=new URL(r.request().url());
          if(u.origin!==origin){
            if(["https://fonts.googleapis.com","https://fonts.gstatic.com"].includes(u.origin)&&["stylesheet","font"].includes(r.request().resourceType()))blockedFonts++;
            return r.abort();
          }
          const p=u.pathname;
          if(p==="/shared/auth.js"){
            // Local ONLY. The authenticated MCP supplied the limited snapshot.
            // This synthetic token is never valid for, or sent to, real Works.
            return r.fulfill({contentType:"text/javascript",body:`export const watchAuth=({onSignedIn})=>onSignedIn({email:"snapshot@invalid.test"});export const getSessionToken=()=>"offline-only";export const signIn=()=>{};export const signOutUser=async()=>{};export const isStandaloneHomeScreenApp=()=>false;export const getGoogleAccessToken=async()=>"";`});
          }
          if(p==="/shared/header.js")return r.fulfill({contentType:"text/javascript",body:""});
          if(p.startsWith("/api/")){
            const item=b.responses[p+u.search];
            if(!item){unexpected++;return r.fulfill({status:404,json:{error:"not in private snapshot"}});}
            return r.fulfill({status:item.status,json:item.body});
          }
          if(!/^\/(?:print|shared)\//.test(p))return r.abort();
          const file=path.resolve(root,"."+p+(p.endsWith("/")?"index.html":""));
          if(!file.startsWith(root)||!fs.existsSync(file)||!fs.statSync(file).isFile()||
             !/\.(?:html|css|m?js|png|svg|woff2?)$/i.test(file))return r.abort();
          const real=fs.realpathSync(file);
          if(!real.startsWith(root))return r.abort();
          return r.fulfill({path:real,...(/\.m?js$/i.test(real)?{contentType:"text/javascript"}:{})});
        });
        await page.goto(origin+previewLink(b.raw,part.part),{waitUntil:"load",timeout:30000});
        await page.waitForFunction(()=>document.body.dataset.worksQrReady==="true",undefined,{timeout:30000});
        await page.evaluate(()=>document.fonts.ready);
        const meta=await page.evaluate(()=>{
          const d=document.body.dataset;
          return {raw:d.worksQrJob,part:d.worksQrPart,paper:d.worksQrOutputPaper,q:Number(d.worksQrProblemPages),a:Number(d.worksQrAnswerPages),qSides:d.worksQrProblemSides,aSides:d.worksQrAnswerSides};
        });
        const pages=part.part==="Q"?meta.q:meta.a;
        assert(meta.raw===b.raw&&meta.part===part.part&&meta.paper===part.paper&&(part.part==="Q"?meta.qSides:meta.aSides)===part.sides&&Number.isInteger(pages)&&pages>0,"Works QR renderer did not confirm the requested job.");
        await page.emulateMedia({media:"print"});
        const measured=await page.evaluate(part=>{
          const frames=[...document.querySelectorAll("#preview > .sheet-frame")].filter(f=>getComputedStyle(f).display!=="none");
          let wrong=0,overflow=0,textOutside=0;
          for(const f of frames){
            if(f.dataset.qrPart!==part)wrong++;
            const sheet=f.querySelector(".sheet");
            if(!sheet||sheet.scrollHeight>sheet.clientHeight+3||sheet.scrollWidth>sheet.clientWidth+3){overflow++;continue;}
            const bounds=sheet.getBoundingClientRect();
            const walker=document.createTreeWalker(sheet,NodeFilter.SHOW_TEXT);
            for(let text=walker.nextNode();text;text=walker.nextNode()){
              if(!text.nodeValue.trim())continue;
              const range=document.createRange();range.selectNodeContents(text);
              for(const rect of range.getClientRects()){
                if(rect.width>0&&rect.height>0&&(rect.left<bounds.left-2||rect.right>bounds.right+2||rect.top<bounds.top-2||rect.bottom>bounds.bottom+2))textOutside++;
              }
            }
          }
          return {visible:frames.length,wrong,overflow,textOutside,printCalls:window.__worksPrintCalls};
        },part.part);
        assert(!pageErrors && !unexpected,"Renderer attempted unsnapshotted access or reported an error.");
        assert(measured.visible===pages&&measured.wrong===0&&measured.overflow===0&&measured.textOutside===0&&!measured.printCalls,"Works QR renderer has missing, mixed or overflowing sheets.");
        const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
        const validation=validatePdf(pdf,part,pages);
        assert(await page.evaluate(()=>window.__worksPrintCalls===0),"Printing was invoked unexpectedly.");
        outputs.push({part,pdf,validation:{...validation,paper:part.paper,sides:part.sides,estimated_sheets:Math.ceil(pages/(part.sides==="S"?1:2)),rendered_pages:pages,dom_overflow:measured.overflow,dom_text_outside:measured.textOutside,blocked_remote_fonts:blockedFonts}});
      } finally {await ctx.close();}
    }
  } finally {await browser.close();}
  fs.mkdirSync(output,{mode:0o700});
  try{
    for(const x of outputs)secureWrite(path.join(output,x.part.part==="Q"?"problem.pdf":"answer.pdf"),x.pdf);
    secureWrite(path.join(output,"print-qr.svg"),qrSvg(b.raw));
    const report={snapshot_sha256:b.snapshot_sha256,validation_level:"actual_pdf",physical_print:false,offline_fonts:true,needs_visual_review:true,
      note:"Remote fonts are disabled. The same Works paginator rendered these PDFs; verify typography against the production browser and visually review before printing.",
      parts:Object.fromEntries(outputs.map(x=>[x.part.part,x.validation]))};
    secureWrite(path.join(output,"validation.json"),JSON.stringify(report,null,2));
    return report;
  }catch(err){fs.rmSync(output,{recursive:true,force:true});throw err;}
}

export function writeWorksMaterialQr(result,output) {
  const r=result.structuredContent||result.result?.structuredContent||result;
  assert(r?.validation_level==="station_pdf_eligible_not_rendered"&&r.physical_print===false,"Expected a material-print settings result.");
  assert(encodeMaterialQR(r.file,r.settings)===r.raw,"Material QR and settings differ.");
  assert(!fs.existsSync(output),"Choose a new private output directory.");
  fs.mkdirSync(output,{mode:0o700});
  try{
    secureWrite(path.join(output,"material-print-qr.svg"),qrSvg(r.raw,"Byte"));
    secureWrite(path.join(output,"settings.json"),JSON.stringify({file_id:r.file.id,settings:r.settings,validation_level:r.validation_level,physical_print:false},null,2));
  }catch(err){fs.rmSync(output,{recursive:true,force:true});throw err;}
  return {validation_level:r.validation_level,physical_print:false};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const material=process.argv[2]==="--material";
    if(process.argv.length!==(material?5:4))throw Error("Usage: node scripts/render-works-print.mjs [--material] PRIVATE_RESULT.json NEW_PRIVATE_OUTPUT_DIRECTORY");
    const input=process.argv[material?3:2];
    assert(fs.statSync(input).size<=2_000_000,"Input snapshot is too large.");
    const data=JSON.parse(fs.readFileSync(input,"utf8"));
    const report=material?writeWorksMaterialQr(data,process.argv[4]):await renderWorksPrint(data,process.argv[3]);
    console.log(JSON.stringify(report,null,2));
  }catch(e){console.error("PDF output not confirmed:",e.message);process.exitCode=1;}
}
