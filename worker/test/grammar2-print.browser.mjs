import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createFixture } from './next-lesson-fixture.mjs';

const real = process.env.GRAMMAR2_FIXTURE_DIR;
const output = process.env.GRAMMAR2_RENDER_DIR;
const syntheticPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/k6cAAAAASUVORK5CYII=';
const numbers = Array.from({length:10},(_,i)=>String(i+1).padStart(2,'0'));
const sample = async no => real
  ? JSON.parse(await readFile(`${real}/Test${no}.json`, 'utf8'))
  : {version:1,test:no,questions:Array(2).fill(syntheticPng),answers:Array(no==='03'?7:8).fill(syntheticPng)};
const f = await createFixture();
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<640,reducedMotion:'reduce'});
    const errors=[];
    const requested=[];
    let releaseDelayed = () => {};
    let unavailable = false;
    let hold09 = true;
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{window.print=()=>window.printed=[...document.querySelectorAll('.fixed-scan')].map(el=>el.alt)});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if (url.origin!==f.base) return route.abort();
      if (url.pathname==='/shared/auth.js') return route.fulfill({contentType:'text/javascript',body:`
        export const getSessionToken=()=> 'qa';
        export const signIn=()=>{};
        export const signOutUser=async()=>{};
        export const getGoogleAccessToken=async()=> 'qa';
        export const isStandaloneHomeScreenApp=()=>false;
        export const watchAuth=({onSignedIn})=>onSignedIn({email:'teacher@example.invalid',picture:''});
      `});
      if (url.pathname==='/api/print/word-books'||url.pathname==='/api/print/grammar-books') return route.fulfill({json:[]});
      const no=url.pathname.match(/\/grammar2\/random-review-basic\/(\d+)$/)?.[1];
      if (!no) return route.continue();
      assert.equal(route.request().headers().authorization,'Bearer qa');
      requested.push(no);
      if (no==='09'&&hold09) await new Promise(resolve=>{releaseDelayed=resolve;});
      if (no==='08'&&unavailable) return route.fulfill({status:503,json:{error:'原本を取得できませんでした。'}});
      return route.fulfill({json:await sample(no)});
    });
    await page.goto(f.base+'/print/');
    await expect(page.getByRole('button',{name:'単語Ⅰ',exact:true})).toHaveAttribute('aria-pressed','true');
    assert.deepEqual(requested,[]);
    const grammar2 = page.getByRole('button',{name:'文法Ⅱ',exact:true});
    await grammar2.click();
    const test=page.getByRole('combobox',{name:'テスト',exact:true});
    const paper=page.getByRole('combobox',{name:'用紙',exact:true});
    const answer=page.getByRole('checkbox',{name:'解答・解説も印刷'});
    const print=page.getByRole('button',{name:'印刷',exact:true});
    const scans=page.locator('.fixed-scan');
    await expect(test.locator('option')).toHaveCount(10);
    await expect(print).toBeEnabled();
    await expect(scans.nth(0)).toHaveAttribute('alt','Test 01 問題 1枚目');
    await expect(scans.nth(2)).toHaveAttribute('alt','Test 01 解答・解説 1枚目');
    assert.ok(await scans.evaluateAll(list=>list.every(img=>img.complete&&img.naturalWidth>0)));
    assert.deepEqual(requested,['01']);
    if (width===1280) {
      const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:output && output+'/a4-test01.pdf'})).toString('latin1');
      assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,10);
      assert.match(pdf,/\/MediaBox \[0 0 84[0-9](?:\.\d+)? 59[0-9](?:\.\d+)?\]/);
    }
    await answer.uncheck();
    await expect(scans).toHaveCount(2);
    await expect(print).toBeEnabled();
    await expect(page.locator('#preview-meta')).toHaveText('A4横・2枚（問題のみ）');
    assert.deepEqual(requested,['01']);
    if (width===1280) {
      for (const no of numbers.filter(n=>!['01','09','10'].includes(n))) {
        await test.selectOption(no);
        await expect(scans.first()).toHaveAttribute('alt',`Test ${no} 問題 1枚目`);
        await answer.check();
        const packet=await sample(no);
        await expect(scans).toHaveCount(packet.questions.length+packet.answers.length);
        await expect(scans.last()).toHaveAttribute('alt',`Test ${no} 解答・解説 ${packet.answers.length}枚目`);
        await answer.uncheck();
        await expect(scans).toHaveCount(2);
      }
      expect(requested).toContain('08');
    }
    const pending=page.waitForRequest(r=>r.url().endsWith('/09'));
    await test.selectOption('09');
    await pending;
    await expect(print).toBeDisabled();
    await test.selectOption('10');
    await expect(scans.first()).toHaveAttribute('alt','Test 10 問題 1枚目');
    await expect(print).toBeEnabled();
    hold09=false;
    releaseDelayed();
    await paper.selectOption('A3');
    await expect(page.locator('#preview-meta')).toHaveText('A3横・2枚（問題のみ）');
    await expect(scans.first()).toHaveAttribute('alt','Test 10 問題 1枚目');
    await print.click();
    assert.deepEqual(await page.evaluate(()=>window.printed),['Test 10 問題 1枚目','Test 10 問題 2枚目']);
    assert.ok((await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth))<=1);
    if (width===1280) {
      const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:output && output+'/a3-test10.pdf'})).toString('latin1');
      assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,2);
      assert.match(pdf,/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
    }
    await page.reload();
    await expect(grammar2).toHaveAttribute('aria-pressed','true');
    await expect(test).toHaveValue('10');
    await expect(paper).toHaveValue('A3');
    await expect(answer).not.toBeChecked();
    await expect(print).toBeEnabled();
    if(width===1280) {
      await test.selectOption('09');
      await expect(scans.first()).toHaveAttribute('alt','Test 09 問題 1枚目');
      await answer.check();
      await expect(scans).toHaveCount(10);
      await expect(print).toBeEnabled();
    }
    unavailable=true;
    await test.selectOption('08');
    await expect(page.locator('#action-error')).toHaveText('原本を取得できませんでした。');
    await expect(print).toBeDisabled();
    await expect(scans).toHaveCount(0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser.close();
  await f.close();
}
