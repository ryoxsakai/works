import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {createFixture} from './next-lesson-fixture.mjs';
import {handleOwnerHistory,readEventOwnerRecord} from '../src/lesson-owner-history.js';
import {handleTermLessonPlans,handleTermLessonFields} from '../src/term-lesson-plans.js';

// 回数別の学期(冬期・回数別を有効にした学期)では、授業記録を生徒・クラスへ紐づける必要がない。
// 授業予定・宿題・授業メモは「学期・カレンダー・予定名・第N回」に、生徒メモは予定名から決まる
// 生徒の名前キーに自動で保存される。紐づけ確認のリンク・ダイアログ・自動紐づけ要求は出ない。
// 実行モード(CIで4通り): TEST_WINTER_AUTO=1 で冬期、TEST_START_PROGRESS=1 で生徒情報の授業進行。
const f=await createFixture();
let browser;
try{
 f.env.LESSON_HISTORY_MODE='active';
 for(const file of ['../calendar-lesson-migration.sql','../migrations/lesson-owner-history.sql']){
  const sql=(await readFile(new URL(file,import.meta.url),'utf8')).replace(/^--.*$/gm,'').split(';').filter(s=>s.trim());
  await f.DB.batch(sql.map(s=>f.DB.prepare(s)));
 }
 await f.DB.prepare("INSERT INTO lesson_history_policy VALUES(1,1,1,'{}')").run();
 const day=n=>new Date(Date.parse(f.today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const winter=process.env.TEST_WINTER_AUTO==='1';
 const progress=process.env.TEST_START_PROGRESS==='1';
 const term={id:2,year_id:1,label:winter?'冬期':'特別講習',start_date:day(-2),end_date:day(20)};
 const name='A7A8 QA';
 const make=(id,offset,summary=name,calendar_id='qa',hour='10:40')=>({id,calendar_id,summary,etag:'"'+id+'-v1"',created:'2026-01-01T00:00:00Z',iCalUID:id+'@example.invalid',start:{dateTime:day(offset)+'T'+hour+':00+09:00'},end:{dateTime:day(offset)+'T'+String(Number(hour.slice(0,2))+1).padStart(2,'0')+hour.slice(2)+':00+09:00'},description:'',status:'confirmed'});
 const series=[0,3,6,9,12].map((n,i)=>make('winter-'+i,n));
 const other=make('other-calendar',5,name,'qa-tomas'),old=make('last-term',-3);
 const essayName='合成山岡';
 const regular=make('regular',4,essayName,'qa','13:00'),essay=make('essay',4,essayName+'（小論文）','qa','15:00');
 const placeholders=[0,1,3].map((n,i)=>make('availability-'+i,n,'冬○','qa','16:00'));
 f.events.splice(0,f.events.length,...series,other,old,regular,essay,...placeholders);

 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined,args:['--no-sandbox']});
 const width=Number(process.env.TEST_VIEWPORT_WIDTH||390);
 const context=await browser.newContext({viewport:{width,height:844},isMobile:width<700,hasTouch:width<700});
 if(progress)await context.addInitScript(()=>{localStorage.setItem('works_active_page_tab','curriculum');});
 const bindingRequests=[],fieldWrites=[],planWrites=[];
 await context.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method(),body=method==='GET'?null:req.postDataJSON();
  try{
   let value;
   if(url.pathname.startsWith('/api/lesson-history/')){
    if(/\/(semester|series)\//.test(url.pathname))bindingRequests.push(url.pathname);
    value=await handleOwnerHistory(f.env,new Request(req.url(),{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),url,f.deps);
   }else if(url.pathname==='/api/terms') value=[term];
   else if(url.pathname==='/api/settings') value={...(await f.deps.settings()),term_plan_modes:{2:true}};
   else if(url.pathname==='/api/lesson-records') value=await Promise.all(body.targets.map(t=>readEventOwnerRecord(f.env,t,f.events.find(e=>e.id===t.id),f.deps)));
   else if(url.pathname==='/api/term-lesson-plans'){
    if(method==='PUT')planWrites.push(body.slot);
    value=await handleTermLessonPlans(new Request(req.url(),{method,body:JSON.stringify(body)}),f.DB,{calendars:['qa','qa-tomas'],terms:[term]});
   }else if(url.pathname==='/api/term-lesson-fields'){
    if(method==='PUT')fieldWrites.push(body.slot);
    value=await handleTermLessonFields(new Request(req.url(),{method,body:JSON.stringify(body)}),f.DB,{calendars:['qa','qa-tomas'],terms:[term]});
   }else return route.continue();
   return route.fulfill({json:value});
  }catch(error){return route.fulfill({status:error.status||500,json:{error:error.message,code:error.code}});}
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 // 起動時は設定の読込後に一覧を描き直すことがあるため、通信が落ち着くまで待ってから入力する。
 const open=async offset=>{await page.goto(f.base+'/tutor/?record_date='+day(offset));await page.waitForLoadState('networkidle');};
 // 画面へフォーカスが戻ると回数別のカードは最新の予定で描き直される(既存の動作)。入力前にそれが落ち着くのを待つ。
 const save=async(input,status,value)=>{
  await expect(input).toBeEnabled();
  await input.focus();
  await page.waitForLoadState('networkidle');
  await input.fill(value);
  await input.press('Tab');
  await expect(status).toHaveText('保存済み');
 };
 // カードの生徒メモは生徒情報の「生徒メモ」(student_lesson_memos)に保存し、授業方針(student_prefs)には書かない。
 const memoSaved=async key=>{try{return (await f.DB.prepare('SELECT memo FROM student_lesson_memos WHERE name=?').bind(key).first())?.memo;}catch{return undefined;}};
 const policySaved=async key=>(await f.DB.prepare('SELECT memo FROM student_prefs WHERE name=?').bind(key).first())?.memo;
 const dialog=page.getByRole('dialog',{name:'生徒メモを使う'});
 await open(0);

 if(progress){
  await page.getByRole('button',{name:'代官山 · 集団',exact:true}).click();
  await page.locator('#student-selector button').filter({hasText:name}).first().click();
  const rows=page.locator('#curriculum-tbody tr[data-numbered-progress]');
  await expect(rows).toHaveCount(5);
  await expect(page.locator('#curriculum-tbody [data-quick-auto],#curriculum-tbody [data-quick-target],#curriculum-tbody a[href*="history.html"]')).toHaveCount(0);
  await expect(rows.locator('textarea[disabled]')).toHaveCount(0);
  const last=rows.last();
  await expect(last).toContainText('5/5回');
  const homework=last.getByRole('textbox',{name:'宿題',exact:true});
  await save(homework,last.locator('[data-term-field="homework"] [role=status]'),'第5回の宿題');
  await save(last.getByRole('textbox',{name:'授業メモ',exact:true}),last.locator('[data-term-field="lesson_memo"] [role=status]'),'第5回のメモ');
  assert.deepEqual(fieldWrites,[{term_id:2,calendar_id:'qa',title:name,ordinal:5,field:'homework'},{term_id:2,calendar_id:'qa',title:name,ordinal:5,field:'lesson_memo'}]);
  // 予定を削除すると回数を数え直し、第5回の内容は新しい第5回の予定に表示される。
  f.events.splice(f.events.indexOf(series[1]),1);
  f.events.push(make('winter-late',15));
  await open(0);
  await page.getByRole('button',{name:'代官山 · 集団',exact:true}).click();
  await page.locator('#student-selector button').filter({hasText:name}).first().click();
  await expect(rows).toHaveCount(5);
  await expect(rows.last().getByRole('textbox',{name:'宿題',exact:true})).toHaveValue('第5回の宿題');
  await expect(rows.nth(3).getByRole('textbox',{name:'宿題',exact:true})).toHaveValue('');
 }else{
  const card=page.locator('#record-tbody tr[data-term-record]').filter({hasText:name});
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('1/5回');
  await expect(card.locator('a[href*="history.html"],[data-quick-target],.pending-bind-link')).toHaveCount(0);
  await expect(card).not.toContainText('紐づけを確認');
  await expect(dialog).toBeHidden();
  assert.equal(await card.getByRole('textbox').filter({visible:true}).count(),6);
  await save(card.getByRole('textbox',{name:'宿題',exact:true}),card.locator('[data-term-field="homework"] [role=status]'),'第1回の宿題');
  const memo=card.getByRole('textbox',{name:name+'の生徒メモ'});
  await expect(memo).toBeEnabled();
  await memo.fill('冬期クラスの共有メモ');await memo.press('Tab');
  await expect.poll(()=>memoSaved(name)).toBe('冬期クラスの共有メモ');
  assert.equal(await policySaved(name),undefined,'the card memo must not be saved as 授業方針');
  // 生徒情報を開くと、「生徒メモ」に同じ内容が表示され、授業方針は空のまま。
  await card.getByRole('button',{name:name+'の生徒情報を開く'}).click();
  await expect(page.locator('#profile-shared-memo-editor').getByRole('textbox',{name:'生徒メモ'})).toHaveValue('冬期クラスの共有メモ');
  await expect(page.locator('#student-memo')).toHaveValue('');
  await page.locator('[data-page-tab="record"]').click();
  assert.deepEqual(fieldWrites,[{term_id:2,calendar_id:'qa',title:name,ordinal:1,field:'homework'}]);
  // 別の日の同じ授業: 生徒メモは共有、宿題は第2回なので空欄。
  await open(3);
  await expect(card).toContainText('2/5回');
  await expect(card.getByRole('textbox',{name:name+'の生徒メモ'})).toHaveValue('冬期クラスの共有メモ');
  await expect(card.getByRole('textbox',{name:'宿題',exact:true})).toHaveValue('');
  // 同じ名前でも別カレンダーは別の回数(1/1回)。
  await open(5);
  await expect(page.locator('#record-tbody tr[data-term-record]').filter({has:page.locator('[data-calendar-id="qa-tomas"]')})).toContainText('1/1回');
  // 「合成山岡」と「合成山岡（小論文）」は回数も生徒メモも別。
  await open(4);
  const regularCard=page.locator('#record-tbody tr[data-term-record]').filter({has:page.locator('[data-name="'+essayName+'"]')});
  const essayCard=page.locator('#record-tbody tr[data-term-record]').filter({has:page.locator('[data-name="'+essayName+'（小論文）"]')});
  await expect(regularCard).toContainText('1/1回');
  await expect(essayCard).toContainText('1/1回');
  await expect(regularCard.locator('.student-memo-editor')).toHaveAttribute('data-student-name',essayName);
  await expect(essayCard.locator('.student-memo-editor')).toHaveAttribute('data-student-name',essayName+'（小論文）');
  const essayMemo=essayCard.getByRole('textbox',{name:essayName+'（小論文）の生徒メモ'});
  await expect(essayMemo).toBeEnabled();
  await essayMemo.fill('小論文だけのメモ');await essayMemo.press('Tab');
  await expect.poll(()=>memoSaved(essayName+'（小論文）')).toBe('小論文だけのメモ');
  assert.equal(await memoSaved(essayName),undefined);
  assert.equal(await policySaved(essayName+'（小論文）'),undefined);
  await save(essayCard.getByRole('textbox',{name:'宿題',exact:true}),essayCard.locator('[data-term-field="homework"] [role=status]'),'小論文の宿題');
  await expect(regularCard.getByRole('textbox',{name:'宿題',exact:true})).toHaveValue('');
  assert.deepEqual(fieldWrites.at(-1),{term_id:2,calendar_id:'qa',title:essayName+'(小論文)',ordinal:1,field:'homework'},'title keys are NFKC-normalized');
 }
 assert.deepEqual(bindingRequests,[],'numbered terms never ask to bind owners');
 assert.equal((await f.DB.prepare('SELECT COUNT(*) AS n FROM lesson_event_links').first()).n,0);
 assert.deepEqual(planWrites,[]);
 assert.deepEqual(errors,[]);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
 console.log(`PASS numbered ${winter?'winter':'opt-in'} ${progress?'progress':'record'} at ${width}px: ordinal fields and title-keyed student memo without binding`);
}finally{await browser?.close();await f.close();}
