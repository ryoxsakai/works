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
const signature = '担当：酒井';
async function checkSheetFooters(frames) {
  const n = await frames.count();
  assert.ok(n > 0);
  await expect(frames.locator('.sheet-footer')).toHaveText(Array(n).fill(signature));
  await expect(frames.locator('.sheet-page')).toHaveCount(0);
  assert.ok(await frames.evaluateAll(elements => elements.every(frame => {
    const sheet=frame.querySelector('.sheet'), footer=sheet.querySelector('.sheet-footer');
    const paper=sheet.getBoundingClientRect(), mark=footer.getBoundingClientRect();
    const body=sheet.querySelector('.sheet-body').getBoundingClientRect();
    return mark.bottom < paper.bottom && mark.top > body.bottom &&
      mark.left > paper.left + paper.width / 2 && mark.right < paper.right;
  })), 'small footer must fit on the lower right without entering the question body');
}
async function checkGrammarA3Columns(frames) {
  const framesCount=await frames.count();
  await expect(frames.locator('.sampled-grammar-column')).toHaveCount(framesCount*2);
  const orders=await frames.evaluateAll(all=>{
    const ids=els=>els.map(el=>Number(el.querySelector('.g-no').textContent));
    const prompt=[],answer=[];
    let rightSideHasContent=false, clipped=false;
    for (const frame of all) {
      const cols=[...frame.querySelectorAll('.sampled-grammar-column')];
      cols.forEach((col,i)=>{
        if(i===1&&col.childElementCount) rightSideHasContent=true;
        if(col.scrollHeight>col.clientHeight+1) clipped=true;
        prompt.push(...ids([...col.querySelectorAll('.g-item:not(.g-answer-item)')]));
        answer.push(...ids([...col.querySelectorAll('.g-answer-item')]));
      });
    }
    return {prompt,answer,rightSideHasContent,clipped};
  });
  const expected=Array.from({length:50},(_,i)=>i+1);
  assert.deepEqual(orders,{prompt:expected,answer:expected,rightSideHasContent:true,clipped:false});
}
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
const savedSampleTitle = "<b>準備用</b>・" + "英語冬期特別確認テスト".repeat(3);
const savedSampleName = "テスト専用 生徒名" + "氏名確認".repeat(4);
async function checkSheetText(service, openBy = 'dblclick') {
  const preview = service.locator('#preview');
  const edit = service.getByRole('button',{name:'印刷文字を編集',exact:true});
  const print = service.getByRole('button',{name:'印刷',exact:true});
  const titles = preview.locator('.sheet-edit-title');
  const name = preview.locator('.sf-name > b');
  const dialog = service.getByRole('dialog',{name:'印刷文字を編集'});
  await expect(edit).toBeEnabled();
  if(openBy === 'button') await edit.click();
  else if(openBy === 'keyboard') await titles.first().press('Enter');
  else await titles.first().dblclick();
  await expect(dialog.getByLabel('テスト名')).toBeFocused();
  await dialog.getByLabel('テスト名').fill(savedSampleTitle);
  await dialog.getByRole('button',{name:'適用',exact:true}).click();
  await expect(print).toBeEnabled();
  assert.ok((await titles.allTextContents()).every(t => t === savedSampleTitle));
  await expect(titles.locator('b')).toHaveCount(0);
  await name.dblclick();
  await expect(dialog.getByLabel('生徒名')).toBeFocused();
  await dialog.getByLabel('生徒名').fill(savedSampleName);
  await dialog.getByRole('button',{name:'適用',exact:true}).click();
  await expect(print).toBeEnabled();
  await expect(name).toHaveText(savedSampleName);
  await expect(name).toHaveCount(1);
  assert.ok((await preview.locator('.sheet-compact-name').allTextContents()).every(t=>t === '氏名：'+savedSampleName));
  assert.ok(await preview.locator('.sheet-edit-fit').evaluateAll(els=>els.every(el=>{
    const width=el.getBoundingClientRect();
    const text=el.firstElementChild.getBoundingClientRect();
    return text.left>=width.left-1 && text.right<=width.right+1 && text.bottom<=width.bottom+1;
  })));
}

try {
  for (const width of [320,390,1280]) {
    const resident = width <= 730;
    const context = await browser.newContext({viewport:{width,height:900},hasTouch:width<640,reducedMotion:'reduce'});
    await context.addInitScript(() => {
      if (!localStorage.getItem('works_test_seeded')) {
        localStorage.setItem('works_test_seeded','yes');
        localStorage.setItem('works_session_token','qa');
        localStorage.setItem('works_last_service','/print/');
        localStorage.setItem('works_print_state', JSON.stringify({word1:{target:'derived'}}));
      }
      window.print = () => {
        window.printedPreview = document.querySelector('#works-test-print-output, #preview')?.textContent;
        window.printActivated = navigator.userActivation.isActive;
      };
    });
    const page=await context.newPage();
    const errors=[];
    const wordTargets=[];
    page.on('pageerror', err=>errors.push(err.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==fixture.base) return route.abort();
      if(url.pathname==='/shared/auth.js') return route.fulfill({contentType:'text/javascript',body:`
        export const getSessionToken=()=> 'qa';
        export const signIn=path=>{window.signInPath=path;};
        export const signOutUser=async()=>localStorage.removeItem('works_session_token');
        export const getGoogleAccessToken=async()=> 'qa';
        export const isStandaloneHomeScreenApp=()=>false;
        export const watchAuth=({onSignedIn,onSignedOut})=>localStorage.getItem('works_session_token')
          ? onSignedIn({email:'teacher@example.invalid',picture:''}) : onSignedOut();
      `});
      if(url.pathname==='/api/print/word-books')
        return route.fulfill({json:[
          {id:1,name:'テスト単語帳',entry_count:100,min_no:1,max_no:100},
          ...[1900,1400,1000].map((max_no,i)=>({id:i+2,name:`${i===2?'英熟語':'英単語'}Target ${max_no}`,entry_count:max_no,min_no:1,max_no})),
        ]});
      if (/^\/api\/print\/word-books\/\d+\/entries$/.test(url.pathname)) {
        wordTargets.push(url.searchParams.get('target'));
      }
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
      const fixedWordMatch=url.pathname.match(/^\/api\/print\/word2\/(target-head|target-derived|teppeki)\/(\d{2})$/);
      if(fixedWordMatch) {
        const [,book,range]=fixedWordMatch;
        return route.fulfill({json:{
          book,range,directions:Array(4).fill('練習用の選択肢を選びなさい。'),
          matching:['sample1','sample2','sample3','sample4','sample5','sample6','sample7','sample8'],
          meanings:Array(8).fill('意味'),context:Array(4).fill(['The','example','is useful.',true,true]),
          initial:Array(4).fill('Use ( e ) as a sample.'),
          choice:Array(4).fill(['This is an ( ).',['answer','apple','orange','example']]),
          explanations:{contextJa:Array(4).fill('その例は役に立ちます。'),
            choiceJa:Array.from({length:4}, () => ({translation:'これは答えです。',glosses:['答え','リンゴ','オレンジ','例']}))},
          keys:{matching:'abcdefgh',context:Array(4).fill('例'),initial:Array(4).fill('example'),choice:'abcd',
            ...(book === 'teppeki' && range === '10' ? {matching:'-bcdefgh',excludeFromScoring:[1],notes:{1:'採点対象外の例'}} : {}),
          },
        }});
      }
      if(url.pathname==='/api/print/grammar2/random-review-basic/text/01')
        return route.fulfill({json:{
          version:2, title:'固定構成の印刷テスト', test:'01', count:3,
          sections:[{position:1, directions:'空欄を埋めなさい。', questions:grammar.slice(0,3).map(q=>({
            no:q.no, kind:q.type, stem:q.question, options:q.choices, answerLabel:2, answer:'long', explanation:q.explanation,
          }))}],
        }});
      return route.continue();
    });
    await page.goto(fixture.base);
    await page.waitForURL(fixture.base+'/print/');
    const service = resident ? page.frameLocator('iframe:not([inert])') : page;
    const print=service.getByRole('button',{name:'印刷',exact:true});
    const frames=service.locator('.sheet-frame');
    const count=service.locator('[data-mode-panel="word1"] [name="count"]');
    await expect(print).toBeEnabled({timeout:15000});
    await expect(service.locator('[data-mode-panel="word1"]')).not.toContainText('出題対象');
    await expect(service.locator('[data-mode-panel="word1"] [name="target"]')).toHaveCount(0);
    assert.deepEqual(wordTargets, ['head']);
    await expect(service.locator('.works-page-title')).toHaveText('テスト印刷');
    await expect(service.locator('.works-page-title :is(svg,i)')).toHaveCount(0);
    const layout=await service.locator(".works-header").evaluate(()=>{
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
    assert.equal(await top(page).evaluate(el=>el.classList.contains('works-service-host')),resident);
    assert.ok(layout.overflow<=1,JSON.stringify(layout));
    assert.ok((await print.boundingBox()).height>=(width<640?44:40));
    assert.equal(await print.evaluate(el=>getComputedStyle(el).borderRadius),'8px');
    await expect(service.locator('.works-service-bar a[href="/print/"]')).toHaveAttribute('aria-current','page');
    await expect(service.locator('.preview-meta')).toHaveText('A4縦・50問（問題＋解答）');
    await expect(frames.first().locator('.word-col')).toHaveCount(2);
    await checkSheetFooters(frames);
    if(width===390) {
      let release;
      holdRange=new Promise(resolve=>{release=resolve;});
      const requested=page.waitForRequest(r=>r.url().includes('from=2'));
      await service.locator('[name="from"]').fill('2');
      await expect(print).toBeDisabled();
      await requested;
      await expect(print).toBeDisabled();
      release();
      holdRange=null;
      await expect(print).toBeEnabled();
      await expect(frames.first().locator('.sheet-title')).toContainText('No.2〜100');
      // Navigate away and back first: the frame document and current pending
      // selection must survive, rather than being restored by a top-page load.
      await page.evaluate(() => { window.shellMarker = true; document.querySelector('iframe:not([inert])').contentWindow.printMarker = true; });
      await service.locator('.works-service-bar a[href="/todo/"]').click();
      await page.waitForURL(fixture.base + '/todo/');
      await page.goBack();
      await page.waitForURL(fixture.base + '/print/');
      await expect(service.locator('[name="from"]')).toHaveValue('2');
      assert.equal(await top(page).evaluate(()=>window.shellMarker && document.querySelector('iframe:not([inert])').contentWindow.printMarker),true);
      await print.click();
      assert.match(await page.evaluate(()=>window.printedPreview),/No\.2〜100/);
      assert.equal(await page.evaluate(()=>window.printActivated),true,'native print is called inside the original gesture');
      const printOutput=page.locator('#works-test-print-output');
      await expect(printOutput).toBeHidden();
      assert.equal(await printOutput.locator('.sheet-frame').count(),2);
      assert.equal(await printOutput.locator('iframe, nav, .print-form').count(),0);
      const mobilePrint=await page.pdf({preferCSSPageSize:true,path:new URL('resident-word.pdf',out).pathname});
      const raw=Buffer.from(mobilePrint).toString('latin1');
      assert.equal([...raw.matchAll(/\/Type \/Page\b/g)].length,2);
      assert.match(raw,/\/MediaBox \[0 0 (59[0-9](\.\d+)?) (84[0-9](\.\d+)?)\]/);
      await expect(printOutput).toHaveCount(0);
      const menuPdf=await page.pdf({preferCSSPageSize:true});
      assert.equal([...Buffer.from(menuPdf).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,2,'browser menu print uses the same sheets');
      await expect(printOutput).toHaveCount(0);
      await print.click();
      await expect(printOutput).toHaveCount(1);
      await page.evaluate(()=>dispatchEvent(new Event('afterprint'))); // e.g. user cancels
      await expect(printOutput).toHaveCount(0);
      await expect(print).toBeEnabled();
      await page.screenshot({path:new URL('mobile.png',out).pathname});
      // Browsers that never enter print cannot leave a stale snapshot forever.
      await page.clock.install();
      await print.click();
      await expect(printOutput).toHaveCount(1);
      await page.clock.fastForward(15001);
      await expect(printOutput).toHaveCount(0);
      // Once print has started, even an open dialog beyond the timeout stays intact.
      await print.click();
      await page.evaluate(()=>dispatchEvent(new Event('beforeprint')));
      await page.clock.fastForward(15001);
      await expect(printOutput).toHaveCount(1);
      await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
      await expect(printOutput).toHaveCount(0);

      const wordForm=service.locator('[data-mode-panel="word1"]');
      const book=wordForm.locator('[name="book"]');
      await book.selectOption('2');
      await wordForm.getByRole('radio',{name:'セクション選択'}).check();
      await expect(wordForm.locator('[name="sections"]')).toHaveCount(19);
      await expect(wordForm.getByRole('checkbox',{name:/Section 19 No\.1801–1900/})).toBeChecked();
      await expect(wordForm.locator('[name="from"]')).toBeHidden();
      await wordForm.locator('[data-sections-toggle]').click();
      await expect(print).toBeDisabled();
      await expect(service.locator('#preview')).toContainText('セクションを1つ以上');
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

      // If an engine signals neither print event, leaving the service clears the snapshot.
      await print.click();
      await expect(printOutput).toHaveCount(1);
      await service.locator('.works-service-bar a[href="/todo/"]').click();
      await page.waitForURL(fixture.base+'/todo/');
      await expect(printOutput).toHaveCount(0);
      // Printing from a different service's host must override its
      // print styles and avoid rendering unrelated UI or hidden frames.
      await page.goto(fixture.base+'/admission/');
      await service.locator('.works-service-bar a[href="/print/"]').click();
      await page.waitForURL(fixture.base+'/print/');
      await expect(print).toBeEnabled();
      const portraitFromAdmission=await page.pdf({preferCSSPageSize:true});
      assert.match(Buffer.from(portraitFromAdmission).toString('latin1'),/\/MediaBox \[0 0 59[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      await service.getByRole('button',{name:'文法Ⅰ',exact:true}).click();
      const mobileGrammar1=service.locator('[data-mode-panel="grammar1"]');
      await mobileGrammar1.locator('[name="count"]').fill('50');
      await expect(service.locator('.preview-meta')).toHaveText('A4縦・50題（問題＋解答）');
      await expect(print).toBeEnabled();
      await expect(frames.locator('.sampled-grammar-column')).toHaveCount(0);
      await print.click();
      const mobileA4Grammar=Buffer.from(await page.pdf({preferCSSPageSize:true,path:new URL('resident-grammar-a4.pdf',out).pathname})).toString('latin1');
      assert.match(mobileA4Grammar,/\/MediaBox \[0 0 59[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      await expect(printOutput).toHaveCount(0);
      await mobileGrammar1.getByRole('combobox',{name:'用紙'}).selectOption('A3');
      await expect(service.locator('.preview-meta')).toHaveText('A3横・50題（問題＋解答）');
      await expect(print).toBeEnabled();
      await checkSheetFooters(frames);
      await checkGrammarA3Columns(frames);
      const mobileGrammarPages=await frames.count();
      await print.click();
      await expect(printOutput.locator('.sheet-footer')).toHaveText(Array(mobileGrammarPages).fill(signature));
      const grammarLandscapeA3=Buffer.from(await page.pdf({preferCSSPageSize:true,path:new URL('resident-grammar-a3.pdf',out).pathname})).toString('latin1');
      assert.equal([...grammarLandscapeA3.matchAll(/\/Type \/Page\b/g)].length,mobileGrammarPages);
      assert.match(grammarLandscapeA3,/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      await service.getByRole('button',{name:'文法Ⅱ',exact:true}).click();
      await expect(print).toBeEnabled();
      await service.locator('[data-mode-panel="grammar2"] [name="paper"]').selectOption('A3');
      await expect(service.locator('.preview-meta')).toContainText('A3横');
      await expect(print).toBeEnabled();
      await print.click();
      await expect(printOutput.locator('.fixed-question')).toHaveCount(3);
      await expect(printOutput.locator('.fixed-columns .g-answer-item')).toHaveCount(3);
      await expect(printOutput.locator('.sheet-footer')).toHaveText([signature,signature]);
      await expect(service.locator('.preview-meta')).toHaveText('A3横・3題（問題＋解答・解説）');
      const a3=Buffer.from(await page.pdf({preferCSSPageSize:true,path:new URL('resident-fixed-a3.pdf',out).pathname})).toString('latin1');
      assert.equal([...a3.matchAll(/\/Type \/Page\b/g)].length,2);
      assert.match(a3,/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      await expect(printOutput).toHaveCount(0);
      await checkSheetText(service, 'button');
      await print.click();
      await expect(printOutput.locator('.sheet-edit-title').first()).toHaveText(savedSampleTitle);
      await expect(printOutput.locator('.sf-name > b')).toHaveText(savedSampleName);
      const customA3=Buffer.from(await page.pdf({preferCSSPageSize:true,path:new URL('resident-custom-a3.pdf',out).pathname})).toString('latin1');
      assert.match(customA3,/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      page.once('dialog', dialog => dialog.accept());
      await service.getByRole('button',{name:'ログアウト',exact:true}).click();
      await expect(page.getByRole('button',{name:'Googleでログイン',exact:true})).toBeVisible();
      await expect(page.locator('iframe.works-service-frame')).toHaveCount(0);
      assert.equal(new URL(page.url()).pathname,'/print/');
      assert.equal(await page.evaluate(()=>localStorage.getItem('works_pending_destination')),null);
      await page.getByRole('button',{name:'Googleでログイン',exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>[window.signInPath,localStorage.getItem('works_pending_destination')]),['/tutor/','/print/']);
    }
    if(width===1280) {
      await count.fill('100');
      await expect(page.locator('.preview-meta')).toHaveText('A4横・100問（問題＋解答）');
      await expect(frames.first().locator('.word-col')).toHaveCount(4);
      await checkMeaning(page);
      await checkSheetFooters(frames);
      const words=await page.pdf({preferCSSPageSize:true,path:new URL('word100.pdf',out).pathname});
      assert.equal([...Buffer.from(words).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,2);
      assert.match(Buffer.from(words).toString('latin1'),/\/MediaBox \[0 0 (84[0-9](\.\d+)?) (59[0-9](\.\d+)?)\]/);
      await page.getByRole('button',{name:'文法Ⅰ',exact:true}).click();
      await page.locator('[data-mode-panel="grammar1"] [name="count"]').fill('50');
      await expect(page.locator('#preview')).toContainText('50題');
      await expect(print).toBeEnabled();
      await expect(page.locator('.preview-meta')).toHaveText('A4縦・50題（問題＋解答）');
      const grammar1=page.locator('[data-mode-panel="grammar1"]');
      const grammarPaper=grammar1.getByRole('combobox',{name:'用紙'});
      await expect(grammarPaper).toHaveValue('A4');
      await checkSheetFooters(frames);
      const pages=await frames.count();
      assert.ok(pages>=4);
      const pdf=await page.pdf({preferCSSPageSize:true,path:new URL('grammar50.pdf',out).pathname});
      assert.equal([...Buffer.from(pdf).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,pages);
      assert.match(Buffer.from(pdf).toString('latin1'),/\/MediaBox \[0 0 (59[0-9](\.\d+)?) (84[0-9](\.\d+)?)\]/);
      await grammarPaper.selectOption('A3');
      await expect(page.locator('.preview-meta')).toHaveText('A3横・50題（問題＋解答）');
      await expect(print).toBeEnabled();
      await checkSheetFooters(frames);
      await checkGrammarA3Columns(frames);
      const a3Pages=await frames.count();
      const a3Landscape=Buffer.from(await page.pdf({preferCSSPageSize:true,path:new URL('grammar50-a3.pdf',out).pathname})).toString('latin1');
      assert.equal([...a3Landscape.matchAll(/\/Type \/Page\b/g)].length,a3Pages);
      assert.match(a3Landscape,/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      assert.ok(a3Pages<pages);
      await page.reload();
      await expect(grammarPaper).toHaveValue('A3');
      await expect(page.locator('.preview-meta')).toHaveText('A3横・50題（問題＋解答）');
      await page.locator('[data-mode-panel="grammar1"]').getByRole('button',{name:'すべて選択／解除'}).click();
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
      await expect(page.locator('.preview-meta')).toHaveText('A4横・100問（問題＋解答）');
      await page.emulateMedia({media:'print'});
      await checkMeaning(page,true);
      const landscape=await page.pdf({preferCSSPageSize:true,path:new URL('meaning100.pdf',out).pathname});
      assert.equal([...Buffer.from(landscape).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,2);
      await page.emulateMedia({media:'screen'});
      // Word II uses the same sheet/footer in real preview and print output.
      await page.getByRole('button',{name:'単語Ⅱ',exact:true}).click();
      await expect(print).toBeEnabled();
      await expect(page.locator('.preview-meta')).toHaveText('A4縦・20問（問題＋解答・解説）');
      await expect(frames.locator('.word2-sheet')).toHaveCount(2);
      await expect(frames.locator('.word2-sheet .w2-section')).toHaveCount(8);
      await expect(frames.locator('.word2-sheet .sheet-title h1')).toHaveText(['英単語Target 1900','英単語Target 1900 解答']);
      await expect(frames.locator('.word2-sheet .sheet-title p')).toHaveText(['見出し語 Section 01','見出し語 Section 01']);
      await expect(frames.locator('.word2-sheet .sf > span')).toHaveText(['実施日','クラス','氏名','得点']);
      await expect(frames.locator('.word2-sheet .sf-score b')).toHaveText('/ 100');
      await expect(frames.locator('.w2-slots .w2-item')).toHaveCount(20);
      await expect(frames.locator('.w2-questions .w2-translation, .w2-questions .w2-choice-glosses')).toHaveCount(0);
      await expect(frames.locator('.w2-answers .w2-translation')).toHaveText([
        ...Array(4).fill('和訳：その例は役に立ちます。'), ...Array(4).fill('和訳：これは答えです。'),
      ]);
      await expect(frames.locator('.w2-choice-gloss')).toHaveText(
        Array.from({length:4}, () => ['(a) 答え','(b) リンゴ','(c) オレンジ','(d) 例']).flat());

      assert.ok(await frames.locator('.w2-body').evaluateAll(bodies =>
        bodies.every(body => body.scrollHeight <= body.clientHeight+1 && body.scrollWidth <= body.clientWidth+1)));
      await checkSheetFooters(frames);
      const word2Form=page.locator('[data-mode-panel="word2"]');
      const rangeBox=no=>word2Form.locator('input[name="fixedSelections"][value="'+no+'"]');
      const ranges=()=>word2Form.locator('input[name="fixedSelections"]:checked').evaluateAll(es=>es.map(e=>e.value));
      const chooseRange=async no=>{
        for(const old of await ranges())if(old!==no)await rangeBox(old).uncheck();
        await rangeBox(no).check();
      };
      await word2Form.locator('[name="book"]').selectOption('teppeki');
      await chooseRange('10');
      await expect(frames.first().locator('.sheet-title h1')).toHaveText('鉄壁 確認テスト');
      await expect(frames.first().locator('.sheet-title p')).toHaveText('#46-50');
      await expect(frames.locator('.word2-sheet .sf-score b')).toHaveText('/ 95');
      await expect(print).toBeEnabled();
      await page.reload();
      await expect(word2Form.locator('[name="book"]')).toHaveValue('teppeki');
      assert.deepEqual(await ranges(),['10']);
      await expect(print).toBeEnabled();
      await print.click();
      assert.match(await page.evaluate(()=>window.printedPreview),/担当：酒井/);
      await page.emulateMedia({media:'print'});
      await expect(page.locator('.print-form:visible')).toHaveCount(0);
      await checkSheetFooters(frames);
      const word2=Buffer.from(await page.pdf({preferCSSPageSize:true,path:new URL('word2-a4.pdf',out).pathname})).toString('latin1');
      assert.equal([...word2.matchAll(/\/Type \/Page\b/g)].length,2);
      assert.match(word2,/\/MediaBox \[0 0 59[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      await page.emulateMedia({media:'screen'});
      await checkSheetText(service);
      await page.reload();
      await expect(frames.first().locator('.sheet-edit-title')).toHaveText(savedSampleTitle);
      await expect(frames.locator('.sf-name > b')).toHaveText(savedSampleName);
      await word2Form.locator('[name="withAnswer"]').uncheck();
      await expect(frames).toHaveCount(1);
      await expect(frames.first().locator('.sheet-edit-title')).toHaveText(savedSampleTitle);
      await chooseRange('09');
      await expect(frames.locator('.sheet-title p')).toHaveText('#41-45');
      await expect(frames.first().locator('.sheet-edit-title')).toHaveText(savedSampleTitle);
      await expect(frames.locator('.sf-name > b')).toHaveText(savedSampleName);
      await word2Form.locator('[name="book"]').selectOption('target-head');
      await expect(frames.first().locator('.sheet-edit-title')).toHaveText('英単語Target 1900');
      await expect(frames.locator('.sf-name > b')).toHaveText('');
      await word2Form.locator('[name="book"]').selectOption('teppeki');
      await chooseRange('10');
      await expect(frames.first().locator('.sheet-edit-title')).toHaveText(savedSampleTitle);
      await expect(frames.locator('.sf-name > b')).toHaveText(savedSampleName);
      await rangeBox('09').check();
      await expect(frames.locator('.sheet-title p')).toHaveText(['#41-45','#46-50']);
      await expect(frames.locator('.sheet-edit-title')).toHaveText(Array(2).fill(savedSampleTitle));
      // Older installations may have a different override saved for each round.
      await page.evaluate(({title,name})=>localStorage.setItem('works_print_sheet_text:teacher@example.invalid',
        JSON.stringify({[JSON.stringify(['word2','teppeki','10'])]:{title,name}})),{title:savedSampleTitle,name:savedSampleName});
      await page.reload();
      await expect(frames.locator('.sheet-edit-title')).toHaveText(['鉄壁 確認テスト',savedSampleTitle]);
      await expect(frames.locator('.sf-name > b')).toHaveText(['',savedSampleName]);
      const editDialog=page.getByRole('dialog',{name:'印刷文字を編集'});
      await frames.nth(0).locator('.sheet-edit-title').dblclick();
      await expect(editDialog).toContainText('この教材の全ての回・単元・範囲に適用します。');
      await expect(editDialog.getByLabel('テスト名',{exact:true})).toHaveAttribute('placeholder','以前の設定が回ごとに異なります');
      await editDialog.getByLabel('テスト名',{exact:true}).fill('冬期単語確認');
      await editDialog.getByRole('button',{name:'適用',exact:true}).click();
      await expect(frames.locator('.sheet-edit-title')).toHaveText(['冬期単語確認','冬期単語確認']);
      // Editing only the title must preserve previously different names.
      await expect(frames.locator('.sf-name > b')).toHaveText(['',savedSampleName]);
      await frames.nth(1).locator('.sf-name > b').dblclick();
      await editDialog.getByLabel('生徒名',{exact:true}).fill('一括記入の生徒');
      await editDialog.getByRole('button',{name:'適用',exact:true}).click();
      await expect(frames.locator('.sf-name > b')).toHaveText(['一括記入の生徒','一括記入の生徒']);
      await word2Form.locator('[name="withAnswer"]').check();
      await page.reload();
      await expect(rangeBox('10')).toBeChecked();
      assert.deepEqual(await ranges(),['09','10']);
      await expect(frames.locator('.sheet-title p')).toHaveText(['#41-45','#46-50','#41-45','#46-50']);
      await expect(frames.locator('.sheet-edit-title')).toHaveText(Array(4).fill('冬期単語確認'));
      await expect(frames.locator('.answer-badge')).toHaveText(['解答','解答']);
      await expect(frames.locator('.sheet-compact-name')).toHaveText(['氏名：一括記入の生徒','氏名：一括記入の生徒']);
      await page.locator('#print-btn').click();
      assert.match(await page.evaluate(()=>window.printedPreview),/氏名：一括記入の生徒/);
      await frames.nth(1).locator('.sheet-edit-title').dblclick();
      await editDialog.getByRole('button',{name:'既定に戻す',exact:true}).click();
      await expect(frames.locator('.sheet-edit-title')).toHaveText(Array(4).fill('鉄壁 確認テスト'));
      await expect(frames.locator('.sf-name > b')).toHaveText(['','']);
      await expect(frames.locator('.sheet-compact-name')).toHaveCount(0);
      const order=word2Form.locator('[name="outputOrder"]'), question=word2Form.locator('[name="withQuestion"]');
      const printedParts=()=>frames.evaluateAll(fs=>fs.map(f=>Boolean(f.querySelector('.answer-badge'))));
      await order.selectOption('paired');
      await expect(frames.locator('.sheet-title p')).toHaveText(['#41-45','#41-45','#46-50','#46-50']);
      assert.deepEqual(await printedParts(),[false,true,false,true]);
      await question.uncheck();
      await expect(frames.locator('.sheet-title p')).toHaveText(['#41-45','#46-50']);
      assert.deepEqual(await printedParts(),[true,true]);
      await expect(order).toBeHidden();
      await question.check();
      await expect(order).toHaveValue('paired');
      await order.selectOption('grouped');
      await expect(frames.locator('.sheet-title p')).toHaveText(['#41-45','#46-50','#41-45','#46-50']);
      const printToggles=page.locator('.print-answer-toggle');
      await expect(printToggles.filter({has:page.locator('input[name="withAnswer"]')})).toHaveCount(6);
      await expect(printToggles.filter({has:page.locator('input[name="withQuestion"]')})).toHaveCount(4);
      await expect(printToggles.filter({has:page.locator('input[name="showTitle"]')})).toHaveCount(1);
      await expect(printToggles.filter({has:page.locator('input[name="scopeBold"]')})).toHaveCount(1);
      await expect(page.locator('[data-mode-panel="grammar3"] input[name="withAnswer"]')).toHaveCount(1);
      const checkboxMetrics=await printToggles.evaluateAll(es=>es.map(e=>{
        const label=getComputedStyle(e), box=getComputedStyle(e.querySelector('input'));
        return [label.gap,label.margin,label.minHeight,label.fontSize,box.inlineSize,box.blockSize,box.margin];
      }));
      assert.equal(checkboxMetrics.length,12);
      assert.ok(checkboxMetrics.every(x=>JSON.stringify(x)===JSON.stringify(checkboxMetrics[0])));
      await page.reload();
      await expect(frames.locator('.sheet-edit-title')).toHaveText(Array(4).fill('鉄壁 確認テスト'));
      await expect(frames.locator('.sf-name > b')).toHaveText(['','']);
      await expect(frames.locator('.sheet-compact-name')).toHaveCount(0);
      await page.getByRole('button',{name:'単語Ⅰ',exact:true}).click();
      await checkSheetText(service,'keyboard');
      await page.getByRole('button',{name:'文法Ⅰ',exact:true}).click();
      await page.locator('[data-mode-panel="grammar1"]').getByRole('button',{name:'すべて選択／解除'}).click();
      await checkSheetText(service);
      await page.getByRole('button',{name:'文法Ⅱ',exact:true}).click();
      await checkSheetText(service);
      assert.deepEqual(errors,[]);
    }
    assert.ok(wordTargets.every(target=>target === "head"), JSON.stringify(wordTargets));
    await expect(top(page)).toBeAttached();
    await context.close();
  }
} finally {
  await browser.close();
  await fixture.close();
}
console.log('Test print: shared mobile masthead, root restore, stale print prevention, A3/A4 portrait/landscape, signatures and grammar pagination passed.');

await import("./reading1-print.browser.mjs");
