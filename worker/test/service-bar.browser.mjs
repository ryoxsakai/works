import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const base='https://works-navigation.test';
const paths=['/tutor/','/material/','/admission/','/todo/','/memo/','/print/'];
const auth=`export const getSessionToken=()=>'qa';
export const getGoogleAccessToken=async()=>'qa';
export const signIn=()=>{};
export const signOutUser=async()=>{};
export const isStandaloneHomeScreenApp=()=>false;
export const watchAuth=({onSignedIn,onSignedOut})=>{window.qaAuth=true; if(localStorage.getItem('qa_signed_in')==='yes')onSignedIn?.({email:'qa@example.test',picture:''});else onSignedOut?.();};`;
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
try {
 const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin==='https://www.googleapis.com')return route.fulfill({json:{items:[]}});
  if(u.origin!==base)return route.abort();
  if(u.pathname==='/shared/auth.js')return route.fulfill({contentType:'text/javascript',body:auth});
  if(u.pathname.startsWith('/api/print/'))return route.fulfill({json:[]});
  if(u.pathname.startsWith('/api/')) {
   const list=/^\/api\/(goal-templates|students|materials|material-categories|periods|calendars|years|terms|records|curriculum|schedules|schedule-names|ss-projects|admissions|material-library\/(folders|files))(\/|$)/.test(u.pathname);
   return route.fulfill({json:list?[]:{items:[],books:[],pages:[],memos:[],tasks:[],categories:[],roles:[],cloneRequests:{},revision:0,calendars:[],events:[],files:[],folders:[],students:[],schedules:[],materials:[]}});
  }
  const f=path.join(root,decodeURIComponent(u.pathname)+(u.pathname.endsWith('/')?'index.html':''));
  if(!f.startsWith(root)||!fs.existsSync(f))return route.fulfill({status:404,body:''});
  const type={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png'}[path.extname(f)]||'application/octet-stream';
  return route.fulfill({contentType:type,body:fs.readFileSync(f)});
 });
 const page=await context.newPage();
 await page.goto(base+'/');
 await page.evaluate(()=>{localStorage.setItem('qa_signed_in','yes');localStorage.setItem('works_session_token','qa');});
 const inspect=async(width,active)=>{
  const bar=page.locator('.works-service-bar');
  await bar.waitFor({state:'visible'});
  assert.deepEqual(await bar.locator('a').evaluateAll(els=>els.map(e=>e.pathname)),paths);
  assert.equal(await bar.locator('[aria-current]').getAttribute('href'),active);
  const box=await bar.boundingBox();
  const side=width>=1024?await page.locator('.works-navigation nav').evaluate(e=>e.getBoundingClientRect().width):0;
  assert.ok(Math.abs(box.x+box.width/2-(width+side)/2)<2,'center in work area');
  assert.ok(box.y+box.height<=884 && box.y+box.height>=882,'16 pixel bottom gap');
  assert.equal(box.height,50);
  assert.ok(await page.evaluate(()=>parseFloat(getComputedStyle(document.body,'::after').height)>=66),'scroll clearance');
  const local=page.locator('.todo-page .bottom-tabs, .memo-menu, .admission-view-tabs, .material-page-tabs, .tutor-bootstrap .page-tabs').first();
  if(await local.isVisible()&&await local.evaluate(e=>getComputedStyle(e).position==='fixed')){
   const l=await local.boundingBox();assert.ok(l.y+l.height<=box.y-4,'fixed local menu avoids service bar');
  }
  const blocked=await bar.locator('a').evaluateAll(els=>els.filter(e=>{const r=e.getBoundingClientRect();return !e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}).map(e=>e.pathname));
  assert.deepEqual(blocked,[],'bar remains clickable');
  if(width>=1024){await page.locator('.works-navigation').evaluate(e=>{e.open=true;});assert.equal(await bar.isVisible(),true,'persistent sidebar');}
  else{await page.locator('.works-navigation summary').click();assert.equal(await bar.isVisible(),false,'modal drawer hides bar');await page.keyboard.press('Escape');await bar.waitFor();}
  await page.emulateMedia({media:'print'});assert.equal(await bar.isVisible(),false,'print excludes bar');await page.emulateMedia({media:'screen'});
 };
 for(const width of [768,1024,1440,1920]){
  await page.setViewportSize({width,height:900});
  for(const dest of paths){await page.goto(base+dest);await page.waitForFunction(()=>window.qaAuth===true);await inspect(width,dest);console.log('PASS',width,dest);}
 }
 await page.setViewportSize({width:1440,height:900});
 await page.goto(base+'/tutor/');
 for(const dest of paths.slice(1)){await page.locator(`.works-service-bar a[href="${dest}"]`).click();await page.waitForURL(base+dest);await page.locator(`.works-service-bar [aria-current][href="${dest}"]`).waitFor();}
 await page.locator('.works-service-bar a[href="/tutor/"]').click();await page.waitForURL(base+'/tutor/');
 await page.locator('.works-service-bar [aria-current][href="/tutor/"]').waitFor();
 await page.locator('body[data-service-ready="true"]').waitFor({state:'attached'});
 const out=fileURLToPath(new URL('../test-artifacts/service-bar/',import.meta.url));fs.mkdirSync(out,{recursive:true});await page.screenshot({path:path.join(out,'desktop-service-bar.png')});
 await page.setViewportSize({width:390,height:900}); // resize in place preserves the service document
 await inspect(390,'/tutor/');
 console.log('PASS desktop navigation through all six services and resize to mobile');
}finally{await browser.close();}
