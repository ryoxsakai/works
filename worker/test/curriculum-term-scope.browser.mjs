import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {createFixture} from './next-lesson-fixture.mjs';
import {handleTermLessonPlans,handleTermLessonFields} from '../src/term-lesson-plans.js';

const fixture=await createFixture();
let browser;
try {
  const day=offset=>new Date(Date.parse(fixture.today+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
  const fall={id:3,year_id:1,label:'後期',start_date:day(-10),end_date:day(0)};
  const winter={id:2,year_id:1,label:'冬期',start_date:day(0),end_date:day(20)};
  const terms=[fall,winter];
  const name='合成生徒';
  const make=(id,offset)=>({id,calendar_id:'qa',summary:name,etag:'"'+id+'-1"',start:{dateTime:day(offset)+'T10:00:00+09:00'},end:{dateTime:day(offset)+'T11:00:00+09:00'}});
  const earlier=make('fall-only',-3), overlap=make('overlap-boundary',0), later=make('winter-only',3);
  fixture.events.splice(0,fixture.events.length,earlier,overlap,later);
  const numberedWrites=[];
  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined});
  const width=Number(process.env.TEST_VIEWPORT_WIDTH||390);
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width<700,hasTouch:width<700,reducedMotion:'reduce'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===fixture.base?route.fallback():route.abort());
  // 後期は予定ごとの保存(冬期以降の標準である回数別にはしない)。
  let selected=[fall.id,winter.id], modes={[fall.id]:false};
  await context.route('**/api/**',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.pathname==='/api/terms')return route.fulfill({json:terms});
    if(url.pathname==='/api/settings'&&req.method()==='GET')return route.fulfill({json:{...await fixture.deps.settings(),selected_term_ids:selected,term_plan_modes:modes}});
    if(!['/api/term-lesson-plans','/api/term-lesson-fields'].includes(url.pathname))return route.fallback();
    const body=req.postDataJSON(),fieldsApi=url.pathname==='/api/term-lesson-fields';
    if(req.method()==='PUT')numberedWrites.push(body);
    try {
      const result=await (fieldsApi?handleTermLessonFields:handleTermLessonPlans)(new Request(req.url(),{method:req.method(),body:JSON.stringify(body)}),fixture.DB,{calendars:['qa'],terms});
      return route.fulfill({json:result});
    } catch(error) {
      return route.fulfill({status:error.status||500,json:{error:error.message}});
    }
  });
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const open=async event=>{
    await page.goto(fixture.base+'/tutor/?'+new URLSearchParams({record_date:event.start.dateTime.slice(0,10),student_calendar:'qa',student_event:event.id}));
    // Startup can first render the remembered student, then replace those rows
    // while resolving the explicit link. Wait for the link's actual render.
    await expect.poll(()=>new URL(page.url()).searchParams.has('student_event')).toBe(false);
    await expect(page.locator('#student-selector')).toHaveAttribute('aria-busy','false');
  };
  // 回数別の学期の行は予定IDに保存しないため、data-record-refで予定を特定する。
  const row=event=>page.locator('#curriculum-tbody').locator('tr[data-event-id="'+event.id+'"],tr[data-numbered-progress][data-record-ref*=\'"id":"'+event.id+'"\']');
  const heading=event=>row(event).evaluate(el=>{
    let previous=el.previousElementSibling;
    while(previous&&!previous.classList.contains('curriculum-term-heading'))previous=previous.previousElementSibling;
    return previous?.textContent?.trim()??null;
  });
  const save=async(field,status,value)=>{
    await expect(field).toBeEnabled();
    await field.fill(value);
    await field.press('Tab');
    await expect(status).toHaveText('保存済み');
  };
  const termSlot=(term_id,ordinal)=>({term_id,calendar_id:'qa',title:name,ordinal});
  const numbered=(event,ordinal)=>row(event).getByRole('textbox',{name:'第'+ordinal+'回の授業予定',exact:true});
  const numberedStatus=event=>row(event).locator('[data-term-field="lesson_plan"] [role=status]');
  const rowScope=async event=>assert.equal(await heading(event),event===later?'冬期':'後期');

  async function editorGeometry(event) {
    const controls=row(event).locator('td:nth-child(n+3) textarea');
    await expect(controls).toHaveCount(4);
    const geometry=await controls.evaluateAll(fields=>fields.map(field=>{
      const style=getComputedStyle(field),cell=field.closest('td');
      const box=field.getBoundingClientRect(),c=cell.getBoundingClientRect();
      return {
        offset:box.top-c.top, top:box.top, height:box.height,
        font:style.fontSize, line:style.lineHeight,
        fontFamily:style.fontFamily, fontWeight:style.fontWeight,
        padding:style.padding, border:style.borderWidth, boxSizing:style.boxSizing,
      };
    }));
    assert.ok(geometry.every(box=>Math.abs(box.offset-geometry[0].offset)<1),JSON.stringify({width,geometry}));
    if(width>=720) assert.ok(geometry.every(box=>Math.abs(box.top-geometry[0].top)<1),JSON.stringify({width,geometry}));
    const appearance=({font,line,fontFamily,fontWeight,padding,border,boxSizing})=>({font,line,fontFamily,fontWeight,padding,border,boxSizing});
    assert.deepEqual(geometry.map(appearance),Array(4).fill(appearance(geometry[0])));
    return geometry;
  }

  await open(earlier);
  await expect(row(overlap)).toBeVisible();
  await rowScope(overlap);
  await rowScope(later);
  await expect(row(overlap).locator('[data-term-slot]')).toHaveCount(0);
  const eventDrift=await editorGeometry(overlap);
  const numberedDrift=await editorGeometry(later);
  assert.ok(numberedDrift.every(box=>Math.abs(box.height-numberedDrift[0].height)<1),JSON.stringify({width,numberedDrift}));
  assert.ok(Math.abs(numberedDrift[0].height-eventDrift[0].height)<1,JSON.stringify({width,numberedDrift,eventDrift}));


  // Date and time are separate lines. Printed values are plain text, not resized controls.
  const printRow=row(overlap);
  const dateCell=printRow.locator('[data-lesson-period="curriculum"]');
  assert.match(await dateCell.textContent(),/\([^()]+\)\n\S/);
  await expect(dateCell).toHaveCSS('white-space','pre-line');
  const inputs=printRow.locator('textarea');
  await expect(inputs).toHaveCount(4);
  await expect(inputs.first()).toBeEditable();
  const printValues=['授業予定1行目\n授業予定2行目','確認テスト1行目\n確認テスト2行目','宿題1行目\n宿題2行目','授業メモ1行目\n授業メモ2行目'];
  const before=await inputs.evaluateAll((fields,values)=>fields.map((field,i)=>{
    const saved={value:field.value,style:field.getAttribute('style')};
    field.value=values[i];
    return saved;
  }),printValues);
  const numberedDraft=numbered(later,2);
  await expect(numberedDraft).toBeEnabled();
  const oldNumberedValue=await numberedDraft.evaluate(field=>{
    const old=field.value;
    field.value='回数別の授業予定1行目\n回数別の授業予定2行目';
    return old;
  });
  await page.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  await page.evaluate(()=>dispatchEvent(new Event('beforeprint'))); // duplicate prints must not duplicate text
  assert.deepEqual(await inputs.evaluateAll(fields=>fields.map(field=>field.getAttribute('style'))),before.map(old=>old.style));
  const printed=printRow.locator('.curriculum-print-text');
  await expect(printed).toHaveCount(4);
  await expect(printed.first()).toBeHidden();
  await page.emulateMedia({media:'print'});
  const chart=page.locator("#works-student-chart-output .student-chart-section-progress");
  if(width>=720){
    const printedRow=chart.locator(".student-chart-row").filter({hasText:printValues[0]});
    await expect(printedRow).toBeVisible();
    const columns=await printedRow.locator("span").evaluateAll(fields=>fields.map(field=>{
      const style=getComputedStyle(field);
      return {text:field.textContent,font:style.fontSize,padding:style.padding,border:style.borderTopWidth,wrap:style.whiteSpace,height:field.offsetHeight,lineHeight:parseFloat(style.lineHeight)};
    }));
    const dateFont=columns[1].font;
    assert.deepEqual(columns.slice(2).map(x=>x.text),printValues);
    assert.ok(columns.slice(2).every(x=>x.font===dateFont&&x.padding==='0px'&&x.border==='0px'&&x.wrap==='pre-wrap'&&x.height>=2*x.lineHeight-1));
    await expect(chart.getByText('回数別の授業予定1行目 回数別の授業予定2行目',{exact:true})).toBeVisible();
    await expect(chart.locator('textarea')).toHaveCount(0);
  }else{
    // The desktop student-chart preview/staging deliberately starts at 720px.
    // The mobile print path still preserves the plain-text curriculum spans.
    await expect(page.locator("#works-student-chart-output")).toHaveCount(0);
    assert.deepEqual(await printed.evaluateAll(fields=>fields.map(field=>field.textContent)),printValues);
    const mobileColumns=await printed.evaluateAll(fields=>fields.map(field=>{
      const style=getComputedStyle(field);
      return {font:style.fontSize,padding:style.padding,border:style.borderTopWidth,wrap:style.whiteSpace};
    }));
    const dateFont=await dateCell.evaluate(field=>getComputedStyle(field).fontSize);
    assert.ok(mobileColumns.every(x=>x.font===dateFont&&x.padding==='0px'&&x.border==='0px'&&x.wrap==='pre-wrap'));
    const numberedText=row(later).locator('.curriculum-print-text').first();
    await expect(numberedText).toHaveText('回数別の授業予定1行目\n回数別の授業予定2行目');
    await expect(inputs.first()).toBeHidden();
  }
  const pdf=await page.pdf(process.env.CURRICULUM_PRINT_PDF ? {path:process.env.CURRICULUM_PRINT_PDF} : {});
  assert.ok(pdf.subarray(0,4).equals(Buffer.from('%PDF')));
  await page.emulateMedia({media:'screen'});
  await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await expect(printed).toHaveCount(0);
  await expect(inputs.first()).toBeEditable();
  await numberedDraft.evaluate((field,old)=>{field.value=old;},oldNumberedValue);
  assert.deepEqual(await inputs.evaluateAll((fields,saved)=>fields.map((field,i)=>{
    const observed=field.value;
    field.value=saved[i].value;
    return observed;
  }),before),printValues);

  await save(row(overlap).locator('.curriculum-plan'),row(overlap).locator('.lesson-plan-status'),'後期の予定だけ更新');
  assert.deepEqual(fixture.control.writes.map(body=>body.target.id),[overlap.id]);
  const stored=await fixture.DB.prepare('SELECT lesson_plan FROM curriculum_entries WHERE calendar_event_id=?').bind(overlap.id).first();
  assert.equal(stored?.lesson_plan,'後期の予定だけ更新');
  assert.deepEqual(numberedWrites,[]);
  const multiLinePlan='冬期第2回を更新\n確認した次の内容\n最終行';
  await save(numbered(later,2),numberedStatus(later),multiLinePlan);
  const longer=await editorGeometry(later);
  assert.ok(longer[0].height>numberedDrift[0].height+8,'multiline plan should auto-grow');
  assert.ok(longer.slice(1).every((box,i)=>Math.abs(box.height-numberedDrift[i+1].height)<1),'other boxes must retain their own one-line height');
  assert.deepEqual(numberedWrites.map(body=>body.slot),[termSlot(winter.id,2)]);

  // Both terms numbered: the displayed fall row is saved as fall, not winter.
  modes={[fall.id]:true};
  await open(earlier);
  await expect(numbered(overlap,2)).toBeEnabled();
  await rowScope(overlap);
  await save(numbered(overlap,2),numberedStatus(overlap),'後期第2回を更新');
  assert.deepEqual(numberedWrites.map(body=>body.slot),[termSlot(winter.id,2),termSlot(fall.id,2)]);

  // Winter-only keeps the configured start and the occurrence-based numbering.
  selected=[winter.id];
  await open(overlap);
  await expect(row(earlier)).toHaveCount(0);
  await expect(numbered(later,2)).toHaveValue(multiLinePlan);
  await expect(numbered(overlap,1)).toHaveValue('');
  await save(numbered(overlap,1),numberedStatus(overlap),'冬期第1回を更新');
  assert.deepEqual(numberedWrites.map(body=>body.slot),[termSlot(winter.id,2),termSlot(fall.id,2),termSlot(winter.id,1)]);
  assert.equal(fixture.control.writes.length,1);
  assert.deepEqual(errors,[]);
  console.log(`PASS /tutor/ ${width}px: curriculum date, plain-text print, editor and API agree for overlapping terms.`);
} finally {
  await browser?.close();
  await fixture.close();
}
