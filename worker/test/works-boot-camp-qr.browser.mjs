import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "@playwright/test";
const site = fileURLToPath(new URL("../../", import.meta.url));
process.chdir(site);
const counts=[67,19,77,20,70,35,100,33,100,30,100,18,100,31,100,52,38,23];
const units=[],words=[];let n=1;
for (const [i,c] of counts.entries()) {
 units.push({section_no:i+1,first_no:n,last_no:n+c-1});
 for(let j=0;j<c;j++,n++) words.push({no:n,sub_no:0,headword:"section-"+(i+1)+"-"+j,meaning:"日本語の語義例／別の意味"});
}
const grammar=Array.from({length:50},(_,i)=>({id:i+1,unit_id:49,unit_name:"第壱訓練",no:i+1,type:"choice",question:"The committee will ( ) the latest proposal after considering each of the details carefully.",choices:["review","renew","remove","receive"],answer:"1",explanation:"「委員会は細部まで検討したうえで、最新の提案を審査する。」 ② renew：更新する ／ ③ remove：取り除く ／ ④ receive：受け取る"}));
(async()=>{
const b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE});
try{
 const c=await b.newContext({...devices["iPhone 13"],viewport:{width:390,height:870}});
 await c.addInitScript(()=>{window.printCalls=0;window.print=()=>window.printCalls++;});
 const p=await c.newPage(), errors=[]; p.on("pageerror",e=>errors.push(e.message));
 p.setDefaultTimeout(18000);
 await c.route("**/*",async r=>{
   const u=new URL(r.request().url()),p=u.pathname;
   if(u.host!=="works.test")return r.abort();
   if(p==="/shared/auth.js")return r.fulfill({contentType:"text/javascript",body:`export const watchAuth=({onSignedIn})=>onSignedIn({email:"fixture@example.test"});export const getSessionToken=()=>"fixture";export const signIn=()=>{};export const signOutUser=async()=>{};export const isStandaloneHomeScreenApp=()=>false;export const getGoogleAccessToken=async()=>"";`});
   if(p==="/shared/theme-init.js"||p==="/shared/header.js")return r.fulfill({contentType:"text/javascript",body:""});
   if(p==="/api/print/word-books")return r.fulfill({json:[{id:10,name:"Vocabulary Boot Camp",min_no:1,max_no:1013,units},{id:2,name:"Other",min_no:1,max_no:50}]});
   if(p==="/api/print/word-books/10/entries"){
     assert.equal(u.searchParams.get("target"),"head");
     const selected=u.searchParams.get("sections")?.split(",").map(Number);
     return r.fulfill({json:words.filter(w=> selected ? units.some(t=>selected.includes(t.section_no)&&w.no>=t.first_no&&w.no<=t.last_no) : w.no>=+(u.searchParams.get("from")??1)&&w.no<=+(u.searchParams.get("to")??1013))});
   }
   if(p==="/api/print/word-books/2/entries")return r.fulfill({json:words.slice(0,50)});
   if(p==="/api/print/grammar-books")return r.fulfill({json:[{id:4,name:"Vocabulary Boot Camp 実地演習",units:[{id:49,name:"第壱訓練",question_count:50}]}]});
   if(p==="/api/print/grammar-questions")return r.fulfill({json:grammar});
   if(p==="/api/print/grammar2/medical-availability")return r.fulfill({json:{units:[]}});
   if(p.startsWith("/api/"))return r.fulfill({status:404,json:{error:"fixture"}});
   const file=p.endsWith("/")?p.slice(1)+"index.html":p.slice(1);
   if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:path.resolve(file),...(/\.m?js$/.test(file)?{contentType:"text/javascript"}:{})});
   return r.fulfill({status:404,body:""});
 });
 await p.goto("https://works.test/print/");
 const form=p.locator('[data-mode-panel="word1"]');
 const surface=p.locator("#preview");
 const rows=surface.locator(".w2-scope-row");
 const scope=form.locator("[data-boot-camp-scope-toggle]");
 await scope.click();
 const wait=async(rowsN, cols)=>{
   await p.waitForFunction(([n,col])=>document.querySelectorAll(".w2-scope-row").length===n&&document.querySelector(".w2-scope-columns")?.children.length===col,[rowsN,cols]);
   assert.equal(await rows.count(),rowsN);
   assert.ok(await surface.locator(".w2-scope-column").evaluateAll(cols=>cols.every(el=>el.scrollHeight===el.clientHeight||el.scrollHeight<el.clientHeight)));
   const size=await p.locator("#page-size-style").textContent();
   assert.match(size,cols===2?/A4 portrait/:/A3 landscape/);
 };
 await wait(1013,2);
 assert.equal(await rows.first().locator(".w2-scope-term").textContent(),"section-1-0");
 assert.equal(await rows.last().locator(".w2-scope-term").textContent(),"section-18-22");
 assert.equal(await surface.locator(".w2-scope-group").count(),18);
 await form.getByLabel("派生語",{exact:true}).uncheck();
 await wait(752,2);
 assert.equal(await surface.locator(".w2-scope-group").count(),9);
 await form.locator('[name=scopePaper]').selectOption("A3");
 await wait(752,4);
 const pdfScope=Buffer.from(await p.pdf({preferCSSPageSize:true})).toString("latin1");
 assert.equal((pdfScope.match(/\/Type \/Page\b/g)||[]).length,await surface.locator(".sheet").count());
 assert.match(pdfScope,/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
 await form.getByLabel("見出し語",{exact:true}).uncheck();
 await p.getByText("見出し語・派生語のいずれかを選んでください。").waitFor();
 assert.equal(await p.locator("#print-btn").isDisabled(),true);
 await form.getByLabel("派生語",{exact:true}).check();
 await wait(261,4);
 await scope.click();
 await surface.locator(".word-grid").first().waitFor();
 assert.equal(await form.getByRole('group',{name:'掲載する語句'}).isVisible(),false);
 await p.locator('[data-mode="grammar1"]').click();
 await surface.locator(".g-item").first().waitFor();
 assert.equal(await p.locator('[data-mode-panel="grammar1"] select[name=book] option').first().textContent(),"Vocabulary Boot Camp");
 assert.equal(await surface.locator(".sheet h1").first().textContent(),"Vocabulary Boot Camp");
 await p.goto("https://works.test/print/qr/");
 await p.getByRole("button",{name:"文法Ⅰ",exact:true}).click();
 await p.getByRole("button",{name:"第壱訓練",exact:true}).click();
 await p.getByRole("button",{name:"40問",exact:true}).click();
 await p.getByRole("img",{name:"テスト印刷用QRコード"}).waitFor();
 const f=()=>p.frames().find(f=>f.url().includes("qr=engine"));
 const qrState=async()=>await f().evaluate(()=>({raw:document.body.dataset.worksQrJob,q:+document.body.dataset.worksQrProblemPages,a:+document.body.dataset.worksQrAnswerPages}));
 let st=await qrState();
 assert.ok(st.q>1); assert.equal(st.a,0);
 assert.match(await p.locator("#job-status").textContent(),new RegExp(st.q+"ページ"));
 await p.getByRole("button",{name:"解答つき",exact:true}).click();
 await p.getByRole("img",{name:"テスト印刷用QRコード"}).waitFor();
 st=await qrState(); assert.ok(st.q>1&&st.a>1); const multi=st;
 for(const [part,pages] of [["Q",multi.q],["A",multi.a]]){
  await p.goto("https://works.test/print/?qr=1#job="+encodeURIComponent(multi.raw)+"&part="+part);
  await p.locator('body[data-works-qr-ready="true"]').waitFor();
  const pdf=Buffer.from(await p.pdf({preferCSSPageSize:true})).toString("latin1");
  assert.equal((pdf.match(/\/Type \/Page\b/g)||[]).length,pages);
  assert.equal(await p.evaluate(()=>window.printCalls),0);
 }
 assert.deepEqual(errors,[]);
 console.log("PASS: 18 headings and 1013 rows, category filtering and restore, A4/A3, grammar name, multi-page QR and individual issue/answer PDFs",multi);
} finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
