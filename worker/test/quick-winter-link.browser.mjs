import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {createFixture} from './next-lesson-fixture.mjs';
import {createLessonOwner,changeLessonBinding,handleOwnerHistory,readEventOwnerRecord,writeEventOwnerRecord,previewSemesterStart,startSemesterSeries} from '../src/lesson-owner-history.js';
import {handleTermLessonPlans} from '../src/term-lesson-plans.js';
import {lessonEventRef} from '../../shared/lesson-plan.js';

const f=await createFixture();
let browser;
try{
 f.env.LESSON_HISTORY_MODE='active';
 for(const file of ['../calendar-lesson-migration.sql','../migrations/lesson-owner-history.sql']){
  const sql=(await readFile(new URL(file,import.meta.url),'utf8')).replace(/^--.*$/gm,'').split(';').filter(s=>s.trim());
  await f.DB.batch(sql.map(s=>f.DB.prepare(s)));
 }
 await f.DB.prepare("INSERT INTO lesson_history_policy VALUES(1,1,1,'{}')").run();
 await f.DB.prepare("CREATE TABLE terms(id INTEGER PRIMARY KEY,label TEXT,start_date TEXT,end_date TEXT)").run();
 const day=n=>new Date(Date.parse(f.today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const automatic=process.env.TEST_WINTER_AUTO==='1';
 const progress=process.env.TEST_START_PROGRESS==='1';
 const prior=automatic&&!progress&&process.env.TEST_WINTER_PRIOR_OWNER==='1';
 const term={id:2,year_id:1,label:automatic?'冬期':'特別講習',start_date:day(-2),end_date:day(20)};
 await f.DB.prepare("INSERT INTO terms VALUES(2,?,?,?)").bind(term.label,term.start_date,term.end_date).run();
 const name='A7A8 QA';
 const make=(id,offset,summary=name,calendar_id='qa')=>({id,calendar_id,summary,etag:'"'+id+'-v1"',created:'2026-01-01T00:00:00Z',iCalUID:id+'@example.invalid',start:{dateTime:day(offset)+'T10:40:00+09:00'},end:{dateTime:day(offset)+'T12:00:00+09:00'},description:'',status:'confirmed'});
 const series=[0,3,6,9,12].map((n,i)=>make('winter-'+i,n));
 const other=make('other-calendar',5,name,'qa-tomas'),old=make('last-term',-3),conflict=make('separate',2,'合成重複');
 const placeholders=[0,1,3,5,9].map((n,i)=>make('availability-'+i,n,'冬○'));
 f.events.splice(0,f.events.length,...series,other,old,conflict,...placeholders);
 await createLessonOwner(f.env,{request_id:crypto.randomUUID(),name:conflict.summary,kind:'student'});
 let previousOwner;
 if(prior){
  previousOwner=(await createLessonOwner(f.env,{request_id:crypto.randomUUID(),name,kind:'class'})).owner;
  await changeLessonBinding(f.env,{request_id:crypto.randomUUID(),target:lessonEventRef(old),link_revision:0,
   decision:'new',owner_id:previousOwner.id,owner_revision:previousOwner.revision},f.deps);
  await f.DB.prepare("INSERT INTO lesson_owner_memos VALUES(?,'前学期だけのメモ',1,?)").bind(previousOwner.id,day(-3)).run();
 }
 const target=lessonEventRef(series[0]);
 const previewArgs={target,term_id:2,new_owner:{name,kind:'class'},quick_start:true,...(prior?{winter_auto:true}:{})};
 const initial=await previewSemesterStart(f.env,previewArgs,f.deps);
 await assert.rejects(startSemesterSeries(f.env,{preview:initial,request_id:crypto.randomUUID(),confirm_new_history:false},f.deps));
 // Moving one occurrence after review must invalidate the entire batch.
 series[1].etag='"moved"';series[1].start.dateTime=day(3)+'T14:30:00+09:00';series[1].end.dateTime=day(3)+'T15:50:00+09:00';
 await assert.rejects(startSemesterSeries(f.env,{preview:initial,request_id:crypto.randomUUID(),confirm_new_history:true},f.deps));
 assert.equal((await f.DB.prepare("SELECT COUNT(*) AS n FROM lesson_event_links").first()).n,prior?1:0);

 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined,args:['--no-sandbox']});
 const width=Number(process.env.TEST_VIEWPORT_WIDTH||390);
 const context=await browser.newContext({viewport:{width,height:844},isMobile:width<700,hasTouch:width<700});
 if(progress)await context.addInitScript(()=>{localStorage.setItem('works_active_page_tab','curriculum');});
 const loseResponse=width<700&&!automatic;
 let starts=0,lastStart=null,lastResponse=null;
 let releasePreview,markPreview;
 const previewSeen=progress&&automatic?new Promise(resolve=>{markPreview=resolve;}):null;
 const releaseGate=previewSeen?new Promise(resolve=>{releasePreview=resolve;}):null;
 const attempts=[];
 await context.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method(),body=method==='GET'?null:req.postDataJSON();
  try{
   let value;
   if(url.pathname.startsWith('/api/lesson-history/')){
    if(url.pathname.endsWith('/semester/preview')){
      attempts.push(body.target.id);
      if(markPreview&&body.target.id==='winter-0'){
        markPreview();markPreview=null;await releaseGate;
      }
    }
    value=await handleOwnerHistory(f.env,new Request(req.url(),{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),url,f.deps);
    if(url.pathname.endsWith('/semester/start')){starts++;lastStart=body;lastResponse=value;if(loseResponse)return route.abort('failed');}
   }else if(url.pathname==='/api/terms') value=[term];
   else if(url.pathname==='/api/settings') value={...(await f.deps.settings()),term_plan_modes:{2:true}};
   else if(url.pathname==='/api/lesson-records') value=await Promise.all(body.targets.map(t=>readEventOwnerRecord(f.env,t,f.events.find(e=>e.id===t.id),f.deps)));
   else if(method==='PUT'&&url.pathname.startsWith('/api/curriculum/winter-'))
    value=await writeEventOwnerRecord(f.env,{target:body.target,patch:body,record_revision:body.record_revision,expected_owner_id:body.expected_owner_id,request_id:body.request_id},f.deps);
   else if(url.pathname==='/api/term-lesson-plans') value=await handleTermLessonPlans(new Request(req.url(),{method,body:JSON.stringify(body)}),f.DB,{calendars:['qa','qa-tomas'],terms:[term]});
   else return route.continue();
   return route.fulfill({json:value});
  }catch(error){return route.fulfill({status:error.status||500,json:{error:error.message,code:error.code}});}
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 const open=offset=>page.goto(f.base+'/tutor/?record_date='+day(offset));
 await open(0);
 const dialog=page.getByRole('dialog',{name:'生徒メモを使う'});
 if(progress){
   const firstName=name;
   const select=async name=>{
     await page.getByRole('button',{name:name===firstName?'代官山 · 集団':'代官山 · 個別',exact:true}).click();
     await page.locator('#student-selector button').filter({hasText:name}).first().click();
   };
   await select(firstName);
   if(automatic){
     await expect(page.locator('#curriculum-tbody [data-quick-auto]')).toHaveCount(5);
     let timer;
     try{await Promise.race([previewSeen,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('first auto preview did not arrive')),7000);})]);}
     finally{clearTimeout(timer);}
     await select(conflict.summary);
     await expect(page.locator('#curriculum-name')).toHaveValue(conflict.summary);
     releasePreview();
     await expect(page.locator('#curriculum-tbody tr[data-unassigned-progress]')).toHaveCount(1);
     assert.equal(starts,0,'superseded scope must not create a series');
     await select(firstName);
     await expect(page.locator('#curriculum-tbody tr[data-event-id="winter-4"] .curriculum-memo')).toBeEnabled();
     const expected={test:'合成確認テスト',homework:'合成宿題',memo:'合成授業メモ'};
     const key={test:'confirmation_test',homework:'homework',memo:'lesson_memo'};
     const last=page.locator('#curriculum-tbody tr[data-event-id="winter-4"]');
     const saved=()=>f.DB.prepare("SELECT r.* FROM lesson_event_links l JOIN lesson_history_records r ON r.id=l.record_id WHERE l.event_id='winter-4'").first();
     for(const [field,value] of Object.entries(expected)){
       await last.locator('.curriculum-'+field).fill(value);
       await last.locator('.curriculum-'+field).press('Tab');
       await expect.poll(async()=>(await saved())?.[key[field]]).toBe(value);
       await expect(last.locator('.curriculum-'+field)).toBeEnabled();
     }
     assert.equal(starts,1,'switching scope does not create another owner');
     const linked=(await f.DB.prepare("SELECT event_id FROM lesson_event_links ORDER BY event_id").all()).results;
     assert.deepEqual(linked.map(r=>r.event_id),series.map(e=>e.id),'exclude old term, same-name different calendar, and placeholder');
     await page.locator('[data-page-tab=record]').click();
     await expect(page.locator('#record-tbody [data-event-id="winter-0"] .record-test')).toBeEnabled();
     assert.equal(starts,1,'switching views must not start another series');
     assert.deepEqual(errors,[]);
     console.log('PASS automatic winter progress linking, stale student scope, late lesson edits and cross-view readback');
   }else{
     const row=page.locator('#curriculum-tbody tr[data-unassigned-progress]').first();
     await expect(row.locator('textarea[aria-label$="の確認テスト（保存先未確認）"]')).toBeDisabled();
     await expect(row.getByRole('link',{name:'生徒・クラスの紐づけを確認'})).toHaveCount(0);
     await expect(row.getByText('内容はこの予定に保存します。',{exact:true})).toHaveCount(0);
     await expect(dialog).toBeHidden();
     assert.equal(starts,0,'nonwinter must not auto-bind');assert.deepEqual(attempts,[]);
     assert.deepEqual(errors,[]);
     console.log('PASS nonwinter progress stays quiet and does not auto-bind');

   }
 }else {

 if(!automatic){
 await page.getByRole('link',{name:'生徒・クラスの紐づけを確認'}).click();
 await expect(dialog).toContainText(term.label+'・'+name+'（5回）');
 await expect(dialog.getByRole('combobox',{name:'登録する種類'})).toHaveValue('class');
 await expect(dialog.getByRole('button',{name:'確定してメモを使う'})).toBeVisible();
 assert.equal(starts,0,'preview only on open');
 await page.keyboard.press('Escape');await expect(dialog).toBeHidden();
 await expect(page.getByRole('link',{name:'生徒・クラスの紐づけを確認'})).toBeFocused();
 await page.getByRole('link',{name:'生徒・クラスの紐づけを確認'}).click();
 await expect(dialog).toContainText(term.label+'・'+name+'（5回）');
 assert.ok(await dialog.evaluate(e=>e.getBoundingClientRect().width<window.innerWidth));
 await dialog.getByRole('button',{name:'確定してメモを使う'}).click();
 if(loseResponse)await expect(dialog).toContainText('再送せず');
 else await expect(dialog).toBeHidden();
 }else{
  await expect(page.getByRole('textbox',{name:'生徒メモ',exact:true})).toBeEnabled();
  await expect(dialog).toBeHidden();
 }
 const rows=(await f.DB.prepare("SELECT r.owner_id,l.event_id FROM lesson_event_links l JOIN lesson_history_records r ON r.id=l.record_id WHERE l.event_id<>'last-term' ORDER BY l.event_id").all()).results;
 assert.deepEqual(rows.map(r=>r.event_id),series.map(e=>e.id));assert.equal(new Set(rows.map(r=>r.owner_id)).size,1);
 assert.deepEqual(await startSemesterSeries(f.env,lastStart,f.deps),lastResponse,'exact request is idempotent');
 if(loseResponse)await dialog.getByRole('button',{name:'保存結果を確認'}).click();
 await expect(dialog).toBeHidden();
 assert.equal(starts,1);
 assert.match(page.url(),/\/tutor\/\?record_date=/);
 const memo=page.getByRole('textbox',{name:'生徒メモ',exact:true});
 await expect(memo).toBeEnabled();
 if(prior){
  assert.notEqual(rows[0].owner_id,previousOwner.id);
  await expect(memo).toHaveValue('');
  assert.equal((await f.DB.prepare('SELECT memo FROM lesson_owner_memos WHERE owner_id=?').bind(previousOwner.id).first()).memo,'前学期だけのメモ');
 }
 await memo.fill('冬期クラスの共有メモ');await memo.press('Tab');
 await expect(page.locator('.owner-memo-status')).toHaveText('共有メモを保存しました');
 if(automatic){
  const extra=make('winter-late',1);
  f.events.push(extra);
  // Use the day button, not goto/reload: the first auto-link's retry state is still alive.
  await page.getByRole('button',{name:'翌日',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'生徒メモ',exact:true})).toHaveValue('冬期クラスの共有メモ');
  const linked=await f.DB.prepare("SELECT r.owner_id FROM lesson_event_links l JOIN lesson_history_records r ON r.id=l.record_id WHERE l.event_id='winter-late'").first();
  assert.equal(linked.owner_id,rows[0].owner_id);
  assert.equal(starts,2);
 }

 await open(3);
 await expect(page.getByRole('textbox',{name:'生徒メモ',exact:true})).toHaveValue('冬期クラスの共有メモ');
 await open(2);
 if(automatic)await expect(page.getByRole('link',{name:'生徒・クラスの紐づけを確認'})).toBeVisible();
 await page.getByRole('link',{name:'生徒・クラスの紐づけを確認'}).click();
 await expect(dialog.getByRole('link',{name:'詳しい紐づけ画面を開く'})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'確定してメモを使う'})).toBeHidden();
 assert.equal(starts,automatic?2:1);assert.deepEqual(errors,[]);
 if(prior){
  await open(5);
  await expect(page.getByRole('link',{name:'生徒・クラスの紐づけを確認'})).toBeVisible();
  await page.getByRole('link',{name:'生徒・クラスの紐づけを確認'}).click();
  await expect(dialog).toContainText('同名の生徒・クラスがあります');
  assert.equal(starts,2);
 }else if(automatic){
  await open(5);
  await expect(page.getByRole('textbox',{name:'生徒メモ',exact:true})).toBeEnabled();
  await expect(page.getByRole('textbox',{name:'生徒メモ',exact:true})).toHaveValue('');
  const separate=(await f.DB.prepare("SELECT r.owner_id FROM lesson_event_links l JOIN lesson_history_records r ON r.id=l.record_id WHERE l.event_id='other-calendar'").first());
  assert.notEqual(separate.owner_id,rows[0].owner_id);
  assert.equal(starts,3);
 }

 assert.ok(attempts.every(id=>!id.startsWith('availability-')));
 assert.equal((await f.DB.prepare("SELECT COUNT(*) n FROM lesson_owners WHERE name='冬○'").first()).n,0);
 console.log('PASS quick winter linking: scoped preview, 5 standalone events, stale check, one save, audit recovery and shared memo at '+width+'px');
 }
}finally{await browser?.close();await f.close();}
