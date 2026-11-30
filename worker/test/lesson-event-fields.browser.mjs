import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {createFixture} from './next-lesson-fixture.mjs';
import {createLessonOwner,handleOwnerHistory,readEventOwnerRecord,readOccurrenceFields,changeLessonBinding,writePendingLessonPlan} from '../src/lesson-owner-history.js';
import {lessonEventRef,sameLessonEvent} from '../../shared/lesson-plan.js';

const f=await createFixture();
let browser;
try{
  f.env.LESSON_HISTORY_MODE='active';
  for(const file of ['../calendar-lesson-migration.sql','../migrations/lesson-owner-history.sql','../migrations/lesson-pending-plans.sql','../migrations/lesson-event-fields.sql']){
    const sql=(await readFile(new URL(file,import.meta.url),'utf8')).replace(/^--.*$/gm,'').split(';').filter(s=>s.trim());
    await f.DB.batch(sql.map(s=>f.DB.prepare(s)));
  }
  await f.DB.prepare("INSERT INTO lesson_history_policy VALUES(1,1,1,'{}')").run();
  const first=f.events[0], other=f.events.find(x=>x.id==='none');
  f.events.splice(0,f.events.length,first,other);
  for(const e of f.events)Object.assign(e,{created:'2026-01-01T00:00:00Z',iCalUID:e.id+'@example.invalid',status:'confirmed'});
  const sameName={...first,id:'exact-name-other',calendar_id:'qa-tomas',iCalUID:'exact-name-other@example.invalid'};
  f.events.push(sameName);
  const ref=lessonEventRef(first), alt=lessonEventRef(sameName);
  const pending=await readEventOwnerRecord(f.env,ref,first,f.deps);
  await writePendingLessonPlan(f.env,{target:ref,pending_context:pending.pending_context,record_revision:0,expected_lesson_plan:'',lesson_plan:'既存の予定は保持',request_id:crypto.randomUUID()},f.deps);
  const read=async target=>{
    const ev=await f.deps.event('',target.calendar_id,target.id);
    if(!ev||!sameLessonEvent(target,lessonEventRef(ev,ev.calendar_id)))return {attribution_status:'target_unavailable',calendar_event_id:target.id};
    const record=await readEventOwnerRecord(f.env,target,ev,f.deps),occurrence=await readOccurrenceFields(f.env,target,ev,record);
    return {...record,...(occurrence?{occurrence_fields:occurrence}:{})};
  };
  const put=async body=>{
    const url=new URL(f.base+'/api/lesson-history/occurrence-fields');
    return handleOwnerHistory(f.env,new Request(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),url,f.deps);
  };
  const starting=(await read(ref)).occurrence_fields;
  assert.ok(starting?.context);
  const values={confirmation_test:'テスト',homework:'宿題',lesson_memo:'記録'};
  await assert.rejects(put({target:alt,context:starting.context,revision:0,values}),{status:409});
  await assert.rejects(put({target:{...ref,title:'別名'},context:starting.context,revision:0,values}),{status:409});
  await assert.rejects(put({target:{...ref,etag:''},context:starting.context,revision:0,values}),{status:409});

  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined,args:['--no-sandbox']});
  const width=Number(process.env.TEST_VIEWPORT_WIDTH||390);
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width<700,hasTouch:width<700});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>new URL(route.request().url()).origin===f.base?route.fallback():route.abort());
  let held,release,competitor,releaseCompetitor;
  const competitorFinish=new Promise(resolve=>{releaseCompetitor=resolve;});
  await context.route('**/api/**',async route=>{
    const req=route.request(),url=new URL(req.url());
    try{
      if(url.pathname==='/api/goals'&&req.frame().page()===competitor)await competitorFinish;
      if(url.pathname==='/api/lesson-records')return route.fulfill({json:await Promise.all(req.postDataJSON().targets.map(read))});
      if(url.pathname==='/api/lesson-history/occurrence-fields'){
        if(held){await held;held=null;}
        return route.fulfill({json:await put(req.postDataJSON())});
      }
      return route.continue();
    }catch(error){return route.fulfill({status:error.status||500,json:{error:error.message}});}
  });
  await page.goto(f.base+'/tutor/?'+new URLSearchParams({record_date:f.today,student_calendar:'qa',student_event:first.id}));
  const view=page.locator('.curriculum-panel');
  const editor=label=>view.getByRole('textbox',{name:label,exact:true});
  await expect(page.locator('#student-selector')).toHaveAttribute('aria-busy','false');
  const draftRow=view.locator('tr[data-unassigned-progress]');
  await expect(draftRow).toHaveCount(1);
  await expect(draftRow.locator('.pending-record-plan')).toBeEditable();
  await expect(draftRow.getByText('内容はこの予定に保存します。',{exact:true})).toHaveCount(0);
  await expect(draftRow.getByRole('link',{name:'生徒・クラスの紐づけを確認'})).toHaveCount(0);
  for(const [label,value]of [['確認テスト','新しいテスト'],['宿題','宿題を入力']]){
    await expect(editor(label)).toBeEditable();
    await editor(label).fill(value);
    await editor(label).blur();
    await expect(view.getByText('保存済み',{exact:true})).toBeVisible();
  }
  held=new Promise(resolve=>{release=resolve;});
  await editor('授業メモ').fill('選択を切り替える直前の入力');
  await editor('授業メモ').blur();
  await expect(view.getByText('保存中…',{exact:true})).toBeVisible();
  await page.locator('[data-student-index]').filter({hasText:other.summary}).click();
  await expect(editor('授業メモ')).toHaveValue('');
  release();
  await expect.poll(async()=>(await read(ref)).occurrence_fields.lesson_memo).toBe('選択を切り替える直前の入力');
  await expect(editor('授業メモ')).toHaveValue('');
  await page.locator('[data-student-index]').filter({hasText:first.summary}).click();
  await expect(editor('授業メモ')).toHaveValue('選択を切り替える直前の入力');
  await expect(view.getByText('確認テスト・宿題・授業メモは紐づけ後に入力できます。')).toHaveCount(0);
  competitor=await context.newPage();
  await competitor.goto(f.base+'/tutor/?'+new URLSearchParams({record_date:f.today,student_calendar:'qa',student_event:first.id}));
  const contender=label=>competitor.locator('.curriculum-panel').getByRole('textbox',{name:label,exact:true});
  const secondSelector=competitor.locator('#student-selector');
  // Record fields arrive before goals/preferences/materials finish. A locator can
  // inspect their values even though the whole section is still explicitly inert.
  await expect(competitor.locator('tr[data-occurrence] [data-occurrence-field=lesson_memo]')).toHaveValue('選択を切り替える直前の入力');
  await expect(secondSelector).toHaveAttribute('aria-busy','true');
  assert.ok(await competitor.locator('tr[data-occurrence]').evaluate(row=>!!row.closest('[inert]')));
  releaseCompetitor();
  await expect(secondSelector).toHaveAttribute('aria-busy','false');
  await expect(contender('確認テスト')).toHaveValue('新しいテスト');
  await competitor.bringToFront();
  const competitorSave=competitor.waitForResponse(response=>response.request().method()==='PUT'&&new URL(response.url()).pathname==='/api/lesson-history/occurrence-fields');
  await contender('宿題').fill('別画面の更新');
  await contender('宿題').press('Tab');
  const competitorResult=await competitorSave;
  assert.equal(competitorResult.status(),200,await competitorResult.text());
  await expect.poll(async()=>(await read(ref)).occurrence_fields.homework).toBe('別画面の更新');
  await page.bringToFront();
  await editor('確認テスト').fill('競合しても残したい入力');
  await editor('確認テスト').blur();
  const recover=view.getByRole('button',{name:'保持した入力と最新内容を確認'});
  await expect(recover).toBeVisible();
  await expect(editor('確認テスト')).toBeDisabled();
  await expect(editor('確認テスト')).toHaveValue('競合しても残したい入力');
  assert.equal((await read(ref)).occurrence_fields.confirmation_test,'新しいテスト');
  await recover.click();
  const review=page.getByRole('dialog',{name:'予定単位の未保存入力'});
  await expect(review.getByRole('textbox',{name:'保持した入力（コピー用）'})).toHaveValue(/競合しても残したい入力/);
  await expect(review.getByRole('button',{name:'確認した内容で保存'})).toBeHidden();
  await review.getByRole('button',{name:'同じ予定の最新内容と比較'}).click();
  await expect(review.getByText(/最新の保存内容/)).toContainText('別画面の更新');
  await expect(review.getByText(/保存する内容/)).toContainText('競合しても残したい入力');
  await expect(review.getByText(/保存する内容/)).toContainText('別画面の更新');
  assert.equal((await read(ref)).occurrence_fields.confirmation_test,'新しいテスト');
  await review.getByRole('button',{name:'確認した内容で保存'}).click();
  await expect(view.getByText('保存済み',{exact:true})).toBeVisible();
  await expect(editor('宿題')).toHaveValue('別画面の更新');
  await page.reload();
  await expect(editor('確認テスト')).toHaveValue('競合しても残したい入力');
  await expect(editor('宿題')).toHaveValue('別画面の更新');

  // A recreated event never receives the old 409 draft, even with the same ID and name.
  await expect(contender('確認テスト')).toHaveValue('新しいテスト');
  first.iCalUID='replacement-before-recovery@example.invalid';
  first.etag='replacement-recovery-v1';
  await competitor.bringToFront();
  await contender('確認テスト').fill('置き換え前の保持入力');
  await contender('確認テスト').blur();
  await competitor.getByRole('button',{name:'保持した入力と最新内容を確認'}).click();
  const unavailable=competitor.getByRole('dialog',{name:'予定単位の未保存入力'});
  await unavailable.getByRole('button',{name:'同じ予定の最新内容と比較'}).click();
  await expect(unavailable.getByRole('status')).toContainText('同じ予定・保存先を確認できません');
  await expect(unavailable.getByRole('textbox',{name:'保持した入力（コピー用）'})).toHaveValue(/置き換え前の保持入力/);
  await expect(unavailable.getByRole('button',{name:'確認した内容で保存'})).toBeHidden();
  assert.equal((await read(lessonEventRef(first))).occurrence_fields.confirmation_test,'');
  await competitor.close({runBeforeUnload:false});
  first.iCalUID='a@example.invalid';
  first.etag=ref.etag;

  const saved=(await read(ref)).occurrence_fields;
  assert.deepEqual([saved.confirmation_test,saved.homework],['競合しても残したい入力','別画面の更新']);
  assert.equal((await read(alt)).occurrence_fields.lesson_memo,'');
  assert.equal((await read(ref)).lesson_plan,'既存の予定は保持');
  const raw=await f.DB.prepare('SELECT lesson_plan,event_fields_json FROM lesson_pending_plans WHERE id=?').bind(saved.context).first();
  assert.equal(raw.lesson_plan,'既存の予定は保持');
  assert.equal(JSON.parse(raw.event_fields_json).lesson_memo,saved.lesson_memo);

  await assert.rejects(put({target:ref,context:starting.context,revision:0,values}),{status:409});
  assert.equal((await f.DB.prepare('SELECT COUNT(*) AS n FROM lesson_history_records').first()).n,0);
  first.etag='same-occurrence-edited';
  const moved=lessonEventRef(first);
  assert.equal((await read(moved)).occurrence_fields.lesson_memo,saved.lesson_memo);
  first.iCalUID='replacement@example.invalid';
  assert.equal((await read(lessonEventRef(first))).occurrence_fields.lesson_memo,'');
  first.iCalUID='a@example.invalid';
  first.etag=ref.etag;
  const owner=(await createLessonOwner(f.env,{name:first.summary,kind:'student',request_id:crypto.randomUUID()})).owner;
  await changeLessonBinding(f.env,{target:ref,request_id:crypto.randomUUID(),decision:'new',link_revision:0,owner_id:owner.id,owner_revision:owner.revision},f.deps);
  const linked=await read(ref);
  assert.equal(linked.owner_id,owner.id);
  assert.equal(linked.lesson_memo,saved.lesson_memo);
  assert.equal(linked.lesson_plan,'既存の予定は保持');
  assert.equal(linked.occurrence_fields,undefined);
  await assert.rejects(put({target:ref,context:saved.context,revision:saved.revision,values}),{status:409});
  assert.deepEqual(errors,[]);
  console.log('PASS exact event input without owner, same-name calendar isolation, stale/forged refusal, switching, 2-editor reviewed recovery, replacement copy-only, and confirmed adoption.');
} finally {await browser?.close();await f.close();}
