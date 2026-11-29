import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createFixture } from './next-lesson-fixture.mjs';

const fixture = await createFixture();
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
const longMeaning = '心が落ち着かないときには、目の前の出来事だけで判断せず、これまでの経緯や周囲の人が置かれている事情も考え合わせて、もう一度よく考えてみること。';
const shortMeaning = '短い意味';
const vocabulary = Array.from({length:100}, (_,i)=>({
  id:i+1, no:i+1, sub_no:0, kind:'word', headword:`word ${i+1}`, meaning:i===0 ? longMeaning : i===1 ? shortMeaning : `意味 ${i+1}`,
}));
const grammar = Array.from({length:50}, (_,i)=>({
  id:i+1, unit_id:1, unit_name:'文法', no:i+1, type:'choice',
  question:`問題 ${i+1}: This is a sentence with (   ) words.`,
  choices:['short','long','no','many'], answer:'2', explanation:'長い例文についての解説です。',
}));
let holdRange;
const out = new URL('../test-artifacts/test-print/', import.meta.url);
await mkdir(out,{recursive:true});

const top = page => page.locator('html');
async function checkMeaning(page, answer = false) {
  const pageCells=page.locator('.sheet-frame').nth(answer ? 1 : 0).locator(answer ? '.wr-a' : '.wr-q');
  const check=pageCells.filter({hasText:longMeaning});
  await expect(check).toBeVisible();
  const normal=pageCells.filter({hasText:shortMeaning});
  const measurement=await check.evaluate(el=>{
    const box=el.getBoundingClientRect();
    const text=document.createRange();text.selectNodeContents(el.querySelector(".word-cell-text") ?? el);
    const grid = el.closest(".word-grid");
    const gridBottom = grid.getBoundingClientRect().bottom;
    const rowsInside = [...grid.querySelectorAll(".word-row")].every(r=>r.getBoundingClientRect().bottom <= gridBottom + 0.5);
    return {box:{top:box.top,bottom:box.bottom,left:box.left,right:box.right},
      lineBoxes:[...text.getClientRects()].filter(x=>x.width>0).map(x=>[x.top,x.bottom,x.left,x.right]),
      rowsInside, font:Number.parseFloat(getComputedStyle(el).fontSize)};
  });
  const shortFont=await normal.evaluate(el=>Number.parseFloat(getComputedStyle(el).fontSize));
  assert.ok(measurement.rowsInside, "the last row must stay inside the printable sheet");
  assert.ok(measurement.lineBoxes.length>1,JSON.stringify(measurement));
  assert.ok(measurement.lineBoxes.every(([top,bottom,left,right])=>top>=measurement.box.top-0.5&&bottom<=measurement.box.bottom+0.5&&left>=measurement.box.left-0.5&&right<=measurement.box.right+0.5),JSON.stringify(measurement));
  assert.ok(measurement.font<shortFont&&shortFont>11,JSON.stringify({measurement,shortFont}));
}
try {
  for (const width of [320,390,1280]) {
    const context = await browser.newContext({viewport:{width,height:900},hasTouch:width<640,reducedMotion:'reduce'});
    await context.addInitScript(() => {
      localStorage.setItem('works_session_token','qa');
      localStorage.setItem('works_last_service','/print/');
      window.print = () => { window.printedPreview=document.querySelector('#preview').textContent; };
    });
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror', err=>errors.push(err.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==fixture.base) return route.abort();
      if(url.pathname==='/shared/auth.js') return route.fulfill({contentType:'text/javascript',body:`
        export const getSessionToken=()=> 'qa';
        export const signIn=()=>{};
        export const signOutUser=async()=>{};
        export const getGoogleAccessToken=async()=> 'qa';
        export const isStandaloneHomeScreenApp=()=>false;
        export const watchAuth=({onSignedIn})=>onSignedIn({email:'teacher@example.invalid',picture:''});
      `});
      if(url.pathname==='/api/print/word-books')
        return route.fulfill({json:[
          {id:1,name:'テスト単語帳',entry_count:100,min_no:1,max_no:100},
          ...[1900,1400,1000].map((max_no,i)=>({id:i+2,name:`${i===2?'英熟語':'英単語'}Target ${max_no}`,entry_count:max_no,min_no:1,max_no})),
        ]});
      if(url.pathname==='/api/print/word-books/1/entries'){
        const from=Number(url.searchParams.get('from')), to=Number(url.searchParams.get('to'));
        if(from===2 && holdRange) await holdRange;
        return route.fulfill({json:vocabulary.filter(e=>e.no>=from&&e.no<=to)});
      }
      if (/^\/api\/print\/word-books\/[234]\/entries$/.test(url.pathname)) {
        const max=[1900,1400,1000][Number(url.pathname.split('/')[4])-2];
        const sections=url.searchParams.get('sections')?.split(',').map(Number);
        const from=Number(url.searchParams.get('from')), to=Number(url.searchParams.get('to'));
        const rows=Array.from({length:max},(_,i)=>({
          id:i+1,no:i+1,sub_no:0,kind:'word',headword:`item ${i+1}`,meaning:`意味 ${i+1}`,
        }));
        return route.fulfill({json:rows.filter(e=>sections ? sections.includes(Math.ceil(e.no/100)) : e.no>=from&&e.no<=to)});
      }
      if(url.pathname==='/api/print/grammar-books')
        return route.fulfill({json:[{id:1,name:'テスト文法問題集',units:[{id:1,name:'文法',question_count:50}]}]});
      if(url.pathname==='/api/print/grammar-questions')
        return route.fulfill({json:grammar});
      return route.continue();
    });
    await page.goto(fixture.base);
    await page.waitForURL(fixture.base+'/print/');
    const print=page.getByRole('button',{name:'印刷',exact:true});
    const frames=page.locator('.sheet-frame');
    const count=page.locator('[data-mode-panel="word1"] [name="count"]');
    await expect(print).toBeEnabled();
    await expect(page.locator('.works-page-title')).toHaveText('テスト印刷');
    await expect(page.locator('.works-page-title :is(svg,i)')).toHaveCount(0);
    const layout=await page.evaluate(()=>{
      const rect=el=>el.getBoundingClientRect();
      const bar=document.querySelector('.works-header'), body=document.querySelector('main');
      return {header:rect(bar).height, account:rect(bar.querySelector('.user-icon-btn')).height,
        quick:rect(bar.querySelector('.works-quick-add')).height,
        top:rect(body.querySelector('.print-mode-tabs')).top-rect(bar).bottom,
        overflow:document.documentElement.scrollWidth-innerWidth,
        iframes:document.querySelectorAll('iframe.works-service-frame').length};
    });
    assert.equal(layout.header,61);
    assert.equal(layout.account,44);
    assert.equal(layout.quick,44);
    assert.equal(layout.top,width<640?10:16);
    assert.equal(layout.iframes,0);
    assert.ok(layout.overflow<=1,JSON.stringify(layout));
    assert.ok((await print.boundingBox()).height>=(width<640?44:40));
    assert.equal(await print.evaluate(el=>getComputedStyle(el).borderRadius),'8px');
    await expect(page.locator('.works-service-bar a[href="/print/"]')).toHaveAttribute('aria-current','page');
    await expect(page.locator('.preview-meta')).toHaveText('A4縦・2枚');
    await expect(frames.first().locator('.word-col')).toHaveCount(2);
    if(width===390) {
      let release;
      holdRange=new Promise(resolve=>{release=resolve;});
      const requested=page.waitForRequest(r=>r.url().includes('from=2'));
      await page.locator('[name="from"]').fill('2');
      await expect(print).toBeDisabled();
      await requested;
      await expect(print).toBeDisabled();
      release();
      holdRange=null;
      await expect(print).toBeEnabled();
      await expect(frames.first().locator('.sheet-title')).toContainText('No.2〜100');
      await print.click();
      assert.match(await page.evaluate(()=>window.printedPreview),/No\.2〜100/);
      await page.screenshot({path:new URL('mobile.png',out).pathname});

      const wordForm=page.locator('[data-mode-panel="word1"]');
      const book=wordForm.locator('[name="book"]');
      await book.selectOption('2');
      await wordForm.getByRole('radio',{name:'セクション選択'}).check();
      await expect(wordForm.locator('[name="sections"]')).toHaveCount(19);
      await expect(wordForm.getByRole('checkbox',{name:/Section 19 No\.1801–1900/})).toBeChecked();
      await expect(wordForm.locator('[name="from"]')).toBeHidden();
      await wordForm.locator('[data-sections-toggle]').click();
      await expect(print).toBeDisabled();
      await expect(page.locator('#preview')).toContainText('セクションを1つ以上');
      await wordForm.getByRole('checkbox',{name:/Section 02 /}).check();
      await wordForm.getByRole('checkbox',{name:/Section 19 /}).check();
      await expect(wordForm.locator('.form-summary')).toContainText('200 件');
      await expect(frames.first().locator('.sheet-title')).toContainText('Section 02, 19');
      await wordForm.getByRole('radio',{name:'ランダム'}).check();
      await wordForm.getByRole('checkbox',{name:'解答も印刷'}).uncheck();
      await expect(print).toBeEnabled();
      await expect(frames).toHaveCount(1);
      await print.click();
      const preview = await page.evaluate(()=>window.printedPreview);
      assert.match(preview,/Section 02, 19/);
      assert.ok(await frames.locator('.wr-q').evaluateAll(rows=>rows.every(el=> {
        const n=Number(el.textContent.match(/\d+/u)?.[0]);
        return n>=101&&n<=200||n>=1801&&n<=1900;
      })));
      assert.ok(await frames.locator('.wr-q').count() > 0);
      await page.reload();
      await expect(print).toBeEnabled();
      await expect(book).toHaveValue('2');
      await expect(wordForm.getByRole('checkbox',{name:/Section 02 /})).toBeChecked();
      await expect(wordForm.getByRole('checkbox',{name:/Section 19 /})).toBeChecked();
      await expect(wordForm.locator('[name="sections"]:checked')).toHaveCount(2);
      await expect(wordForm.getByRole('checkbox',{name:'解答も印刷'})).not.toBeChecked();
      await print.click();
      assert.equal(await page.evaluate(()=>window.printedPreview), preview);
      await wordForm.getByRole('radio',{name:'番号で範囲指定'}).check();
      await expect(wordForm.locator('[name="sections"]').first()).toBeHidden();
      await wordForm.locator('[name="from"]').fill('205');
      await wordForm.locator('[name="to"]').fill('209');
      await expect(frames.first().locator('.sheet-title')).toContainText('No.205〜209');
      await book.selectOption('3');
      await wordForm.getByRole('radio',{name:'セクション選択'}).check();
      await expect(wordForm.locator('[name="sections"]')).toHaveCount(14);
      await book.selectOption('4');
      await expect(wordForm.locator('[name="sections"]')).toHaveCount(10);
      await book.selectOption('2');
      await expect(wordForm.locator('[name="from"]')).toHaveValue('205');
      await expect(wordForm.locator('[name="to"]')).toHaveValue('209');
      assert.deepEqual(errors,[]);
    }
    if(width===1280) {
      await count.fill('100');
      await expect(page.locator('.preview-meta')).toHaveText('A4横・2枚');
      await expect(frames.first().locator('.word-col')).toHaveCount(4);
      await checkMeaning(page);
      const words=await page.pdf({preferCSSPageSize:true,path:new URL('word100.pdf',out).pathname});
      assert.equal([...Buffer.from(words).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,2);
      assert.match(Buffer.from(words).toString('latin1'),/\/MediaBox \[0 0 (84[0-9](\.\d+)?) (59[0-9](\.\d+)?)\]/);
      await page.getByRole('button',{name:'文法Ⅰ',exact:true}).click();
      await page.locator('[data-mode-panel="grammar1"] [name="count"]').fill('50');
      await expect(page.locator('#preview')).toContainText('50題');
      await expect(print).toBeEnabled();
      const pages=await frames.count();
      assert.ok(pages>=4);
      const pdf=await page.pdf({preferCSSPageSize:true,path:new URL('grammar50.pdf',out).pathname});
      assert.equal([...Buffer.from(pdf).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,pages);
      assert.match(Buffer.from(pdf).toString('latin1'),/\/MediaBox \[0 0 (59[0-9](\.\d+)?) (84[0-9](\.\d+)?)\]/);
      await page.getByRole('button',{name:'すべて選択／解除'}).click();
      await expect(print).toBeDisabled();
      await expect(page.locator('#preview')).toContainText('単元を1つ以上');
      await page.reload();
      await expect(page.locator('#preview')).toContainText('単元を1つ以上');
      await page.getByRole('button',{name:'単語Ⅰ',exact:true}).click();
      await page.locator('[name="to"]').fill('50');
      await expect(frames.first().locator('.sheet-title')).toContainText('No.1〜50');
      await checkMeaning(page);
      await page.emulateMedia({media:'print'});
      await checkMeaning(page);
      const portrait=await page.pdf({preferCSSPageSize:true,path:new URL('meaning50.pdf',out).pathname});
      assert.equal([...Buffer.from(portrait).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,2);
      await page.emulateMedia({media:'screen'});
      await page.locator('[name="to"]').fill('100');
      await page.getByRole('radio',{name:'意味出題（英語→意味）'}).check();
      await expect(frames.first().locator('.sheet-title')).toContainText('意味出題');
      await expect(page.locator('.preview-meta')).toHaveText('A4横・2枚');
      await page.emulateMedia({media:'print'});
      await checkMeaning(page,true);
      const landscape=await page.pdf({preferCSSPageSize:true,path:new URL('meaning100.pdf',out).pathname});
      assert.equal([...Buffer.from(landscape).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,2);
      await page.emulateMedia({media:'screen'});
      assert.deepEqual(errors,[]);
    }
    await expect(top(page)).toBeAttached();
    await context.close();
  }
} finally {
  await browser.close();
  await fixture.close();
}
console.log('Test print: shared mobile masthead, root restore, stale print prevention, A4 orientation and grammar pagination passed.');
