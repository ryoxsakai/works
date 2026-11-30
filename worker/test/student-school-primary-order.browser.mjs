import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {createFixture} from './next-lesson-fixture.mjs';

const fixture=await createFixture();
let browser,releaseAdmissions;
try {
  const [year,month]=fixture.today.split('-').map(Number);
  const season=year+Number(month>=4);
  const names=['後半医科大学','共テ医科大学','同日医科大学','旧年度医科大学','推薦医科大学','未登録医科大学','前半医科大学'];
  const schools=names.map((school_name,i)=>({id:i+1,school_name,rank:i<3?i+1:null,school_type:'private'}));
  const event=(i,date,stage='primary',selection_type='general',qualifier='')=>({
    university:names[i]+'医学部'+qualifier,schedule_date:date,stage,selection_type,
  });
  const events=[
    event(0,`${season}-02-08`),event(0,`${season}-01-04`,'first_result'),event(0,`${season}-01-05`,'primary','recommendation'),
    event(1,`${season}-01-06`,'primary','ct'),
    event(2,`${season}-01-21`),
    event(3,`${season-1}-01-01`),
    event(4,`${season}-01-07`,'primary','recommendation'),
    event(0,`${season}-02-19`,'primary','regional','（一般）'),
    event(4,`${season}-01-09`,'primary','comprehensive'),
    event(6,`${season}-02-18`,'primary','general','（後期）'),
    event(6,`${season}-01-21`,'primary','general','（前期）'),
    event(6,`${season}-01-22`,'primary','general','（前期）'),
  ];
  const admissions=new Promise(resolve=>{releaseAdmissions=resolve;});
  const reads=[],writes=[];
  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  await page.route('**/*',route=>new URL(route.request().url()).origin===fixture.base?route.fallback():route.abort());
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(!['/api/schools','/api/admissions'].includes(url.pathname))return route.fallback();
    if(request.method()!=='GET'){writes.push(url.pathname);return route.abort();}
    reads.push(url.pathname);
    if(url.pathname==='/api/schools')return route.fulfill({json:schools});
    await admissions;
    return route.fulfill({json:events});
  });
  await page.goto(fixture.base+'/tutor/?'+new URLSearchParams({record_date:fixture.today,student_calendar:'qa',student_event:'a'}));
  await expect.poll(()=>new URL(page.url()).searchParams.has('student_event')).toBe(false);
  const list=page.locator('#schools-summary');
  const displayedNames=list.locator('.school-name strong');
  const ordinals=list.locator('.school-name > .school-ordinal');
  const orderedNumbers=names.map((_,i)=>String(i+1));
  const expectNumbering=()=>expect(ordinals).toHaveText(orderedNumbers);
  await expect(displayedNames).toHaveText(names);
  await expectNumbering();
  await expect(list).toContainText('日程を読み込み中');
  releaseAdmissions();
  const order=[2,6,0,1,3,4,5].map(i=>names[i]);
  await expect(displayedNames).toHaveText(order);
  await expectNumbering();
  await expect(list.locator('[data-school-toggle="3"] .school-ordinal')).toHaveText('1');
  await expect(list.locator('[data-school-toggle="1"] .school-ordinal')).toHaveText('3');
  await expect(list.locator('[data-school-toggle="1"] .school-rank')).toHaveText('第1志望');
  await expect(list.locator('[data-school-toggle="2"] .school-rank')).toHaveText('第2志望');
  await expect(list.locator('[data-school-toggle="3"] .school-rank')).toHaveText('第3志望');
  await list.locator('[data-school-toggle="7"]').click();
  await expect(list.locator('[data-school-toggle="7"]')).toHaveAttribute('aria-expanded','true');
  await expect(list.locator('.school-schedule-group[data-open=true] [data-stage="primary"] time')).toHaveCount(3);
  await expect(list.locator('.school-schedule-group[data-open=true] [data-stage="primary"] time').first()).toHaveAttribute('datetime',`${season}-01-21`);

  const general=page.getByRole('checkbox',{name:'一般のみ表示'});
  const include=page.locator('[data-section-print="schools"]');
  const section=page.locator('.schools-section');
  const visiblePrograms=list.locator('.school-program');
  await expect(general).not.toBeChecked();
  await expect(include).toBeChecked();
  await expect(visiblePrograms).toHaveText(['一般','前期','後期','一般','推薦','地域枠・一般','共テ利用','一般','推薦','総合型']);
  const readPills=()=>section.locator('[data-section-print="schools"],#schools-general-only').evaluateAll(els=>els.map(el=>{
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    const label=getComputedStyle(el,'::before');
    return {left:r.left,right:r.right,top:r.top,height:r.height,display:s.display,radius:s.borderRadius,label:label.content,color:label.color};
  }));
  await page.setViewportSize({width:320,height:844});
  await expectNumbering();
  await expect(ordinals.first()).toBeVisible();
  const narrowPills=await readPills();
  assert.ok(narrowPills[0].right <= narrowPills[1].left && Math.abs(narrowPills[0].top-narrowPills[1].top)<1,JSON.stringify(narrowPills));
  await page.setViewportSize({width:390,height:844});
  const pills=await readPills();
  assert.equal(pills[0].height,pills[1].height);
  assert.equal(pills[0].radius,pills[1].radius);
  assert.equal(pills[0].display,pills[1].display);
  assert.ok(pills[0].right <= pills[1].left && Math.abs(pills[0].top-pills[1].top)<1,JSON.stringify(pills));
  assert.equal(pills[1].label,'"一般のみ表示"');

  await general.check();
  await expect(include).toBeChecked();
  await expect(visiblePrograms).toHaveText(['一般','前期','後期','一般','推薦','地域枠・一般','共テ利用','一般','推薦','総合型']);
  await expect(displayedNames).toHaveText(order);
  await expect(list.locator('[data-school-toggle="7"]')).toHaveAttribute('aria-expanded','true');
  await expect(list.locator('.school-schedule-note')).toHaveText(['一般のみ表示の条件に該当する入試日程はありません']);
  await expect(list.locator('time[datetime$="-02-19"]')).toHaveCount(1); // February is eligible here; the original regional label stays.
  const activeColor=await general.evaluate(el=>getComputedStyle(el,'::before').color);
  assert.equal(activeColor,pills[0].color);

  await page.emulateMedia({media:'print'});
  await expect(general).toBeHidden();
  await expect(include).toBeHidden();
  await expectNumbering();
  const styles=await ordinals.evaluateAll(nodes=>nodes.map(node=>{
    const s=getComputedStyle(node),rect=node.getBoundingClientRect();
    return {width:rect.width,height:rect.height,border:s.borderTopWidth,borderStyle:s.borderTopStyle,radius:s.borderRadius,left:rect.left,schoolLeft:node.nextElementSibling.getBoundingClientRect().left};
  }));
  assert.ok(styles.every(s=>s.width>0&&s.width===s.height&&s.border==='1px'&&s.borderStyle==='solid'&&s.radius==='0px'&&s.left<s.schoolLeft),JSON.stringify(styles));
  await expect(visiblePrograms).toHaveText(['一般','前期','後期','一般','推薦','地域枠・一般','共テ利用','一般','推薦','総合型']);
  assert.ok((await page.pdf(process.env.SCHOOLS_PRINT_PDF ? {path:process.env.SCHOOLS_PRINT_PDF} : {})).subarray(0,4).equals(Buffer.from('%PDF')));
  await page.emulateMedia({media:'screen'});
  await include.uncheck();
  await expect(general).toBeChecked();
  await expect(section).toBeVisible();
  await page.emulateMedia({media:'print'});
  await expect(section).toBeHidden();
  await page.emulateMedia({media:'screen'});
  await include.check();
  await general.uncheck();
  await expect(visiblePrograms).toHaveText(['一般','前期','後期','一般','推薦','地域枠・一般','共テ利用','一般','推薦','総合型']);

  await page.setViewportSize({width:1280,height:900});
  await expect(displayedNames).toHaveText(order);
  await expectNumbering();
  await expect(ordinals.first()).toBeVisible();
  assert.deepEqual(writes,[]);
  assert.equal(reads.filter(path=>path==='/api/admissions').length,1);
  await general.check();
  await page.reload();
  await expect(general).toBeChecked();
  await expect(visiblePrograms).toHaveText(['一般','前期','後期','一般','推薦','地域枠・一般','共テ利用','一般','推薦','総合型']);
  await expect(include).toBeChecked();
  assert.deepEqual(writes,[]);
  console.log('PASS student exam schools: earliest current-season general primary, stable ordering, adjacent matching general-only and print toggles, general-only print and browser persistence, boxed display-order numbering across mobile/print/desktop, unchanged preference badges.');
} finally {
  releaseAdmissions?.();
  await browser?.close();
  await fixture.close();
}
