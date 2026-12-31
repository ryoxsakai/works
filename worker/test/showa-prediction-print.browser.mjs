import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,expect} from '@playwright/test';
const root=fileURLToPath(new URL('../../',import.meta.url));
const key='showa-grammar-prediction', title='昭和医科文法予想問題演習';
const fixture=process.env.SHOWA_GRAMMAR_FIXTURES?JSON.parse(await fs.readFile(process.env.SHOWA_GRAMMAR_FIXTURES,'utf8')):Array.from({length:10},(_,i)=>({version:2,title,test:String(i+1).padStart(2,'0'),count:20,sections:[{position:1,directions:'適切なものを選びなさい。',questions:Array.from({length:20},(_,j)=>({no:j+1,kind:'choice',stem:`Synthetic example ${i+1}: item ${j+1} ( ).`,options:['one','two','three','four'],answerLabel:j%4+1,answer:['one','two','three','four'][j%4],explanation:'合成問題の和訳。\n合成解説。'}))}]}));
const out=process.env.SHOWA_PRINT_DIR;
if(out)await fs.mkdir(out,{recursive:true});
const base='https://works-showa-print.test';
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900},reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==base)return r.abort();
  if(u.pathname==='/shared/auth.js')return r.fulfill({contentType:'text/javascript',body:`
   export const getSessionToken=()=> 'qa'; export const signIn=()=>{}; export const signOutUser=async()=>{}; export const getGoogleAccessToken=async()=> 'qa'; export const isStandaloneHomeScreenApp=()=>false;
   export const watchAuth=({onSignedIn})=>onSignedIn({email:'teacher@example.invalid',picture:''});`});
  if(u.pathname==='/api/print/grammar2/medical-availability')return r.fulfill({json:{unit01:false,units:[]}});
  if(u.pathname==='/api/print/word-books'||u.pathname==='/api/print/grammar-books')return r.fulfill({json:[]});
  const match=u.pathname.match(/^\/api\/print\/grammar2\/showa-grammar-prediction\/text\/(\d{2})$/);
  if(match){assert.equal(r.request().headers().authorization,'Bearer qa');return r.fulfill({json:fixture.find(x=>x.test===match[1])});}
  if(u.pathname.startsWith('/api/'))return r.fulfill({json:[]});
  const f=path.join(root,decodeURIComponent(u.pathname)+(u.pathname.endsWith('/')?'index.html':''));
  try{return r.fulfill({contentType:({'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png'})[path.extname(f)]||'application/octet-stream',body:await fs.readFile(f)});}catch{return r.fulfill({status:404,body:''});}
 });
 await page.goto(base+'/print/');
 const mode=page.locator('[data-mode="grammar2"]'); await expect(mode).toBeEnabled();await mode.click();
 const series=page.getByRole('combobox',{name:'教材',exact:true});await series.selectOption(key);
 const checklist=page.locator('[data-mode-panel="grammar2"] [data-fixed-choices]');
 const paper=page.getByRole('combobox',{name:'用紙',exact:true}),answer=page.getByRole('checkbox',{name:'解答・解説を印刷'});
 await expect(checklist.locator('input')).toHaveCount(10);
 const nums=Array.from({length:20},(_,i)=>String(i+1));
 let count=0,pages=0;
 for(const size of ['A4','A3']){
  await paper.selectOption(size);
  for(const bundle of fixture){
   const test=bundle.test;
   for(const b of await checklist.locator('input:checked').all())if(await b.getAttribute('value')!==test)await b.uncheck();
   await checklist.locator('input[value="'+test+'"]').check();await answer.check();
   const preview=page.locator('#preview');
   await expect(preview.locator('.sheet-title p').first()).toHaveText('第'+Number(test)+'回');
   await expect(preview.locator('.fixed-question .g-no')).toHaveText(nums);
   await expect(preview.locator('.g-answer-item .g-no')).toHaveText(nums);
   await expect(preview.locator('.fixed-question .g-blank')).toHaveCount(20);
   const actualAnswers=await preview.locator('.g-answer-item .g-answer').allTextContents();
   bundle.sections[0].questions.forEach((q,i)=>{assert.ok(actualAnswers[i].includes(q.answer),`${test}/${q.no} answer content`);assert.ok(actualAnswers[i].startsWith('①②③④'[q.answerLabel-1]),`${test}/${q.no} answer label`);});
   assert.ok(await preview.locator('.fixed-column').evaluateAll(cs=>cs.every(c=>c.scrollHeight<=c.clientHeight+1&&c.scrollWidth<=c.clientWidth+1)),'no clipping');
   const pg=await preview.locator('.sheet-frame').count();pages+=pg;count++;
   if(out){await page.emulateMedia({media:'print'});await page.pdf({preferCSSPageSize:true,path:path.join(out,`showa-${test}-${size}.pdf`)});await page.emulateMedia({media:'screen'});}
   console.log('PASS',size,test,pg,'sheets');
  }
 }
 // Two fixed rounds: all pages of each part stay together in both orders.
 for(const b of await checklist.locator('input:checked').all())await b.uncheck();
 await checklist.locator('input[value="01"]').check();
 await checklist.locator('input[value="02"]').check();
 const output=page.locator('[data-mode-panel="grammar2"] select[name="outputOrder"]');
 const question=page.getByRole('checkbox',{name:'問題を印刷'});
 const preview=page.locator('#preview');
 const sequence=()=>preview.locator('.sheet').evaluateAll(sheets=>sheets.map(sheet=>[sheet.querySelector('.sheet-title p').textContent,Boolean(sheet.querySelector('.answer-badge'))]));
 const uniqueRuns=list=>list.filter((part,i)=>i===0||JSON.stringify(part)!==JSON.stringify(list[i-1]));
 const expectedGrouped=[['第1回',false],['第2回',false],['第1回',true],['第2回',true]];
 await expect.poll(async()=>uniqueRuns(await sequence())).toEqual(expectedGrouped);
 const groupedPages=await sequence();
 await output.selectOption('paired');
 await expect.poll(async()=>uniqueRuns(await sequence())).toEqual([['第1回',false],['第1回',true],['第2回',false],['第2回',true]]);
 assert.equal((await sequence()).length,groupedPages.length);
 await expect(page.getByRole('button',{name:'印刷',exact:true})).toBeEnabled();
 await page.emulateMedia({media:'print'});
 const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,...(out?{path:path.join(out,'showa-paired-A3.pdf')}:{})})).toString('latin1');
 await page.emulateMedia({media:'screen'});
 assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,groupedPages.length);
 await question.uncheck();
 await expect(preview.locator('.fixed-question')).toHaveCount(0);
 await expect(preview.locator('.g-answer-item')).toHaveCount(40);
 await expect(output).toBeHidden();
 await page.reload();
 await expect(question).not.toBeChecked();
 await expect(answer).toBeChecked();
 await expect(preview.locator('.g-answer-item')).toHaveCount(40);
 await answer.uncheck(); // last selected part switches to questions automatically.
 await expect(question).toBeChecked();
 await expect(preview.locator('.g-answer-item')).toHaveCount(0);
 await expect(preview.locator('.fixed-question')).toHaveCount(40);
 await answer.check();
 await expect(output).toHaveValue('paired');
 await expect.poll(async()=>uniqueRuns(await sequence())).toEqual([['第1回',false],['第1回',true],['第2回',false],['第2回',true]]);

 assert.deepEqual(errors,[]);console.log(`Passed ${count} round/paper combinations, ${pages} sheets, all answers and no overflow.`);
}finally{await browser.close();}
