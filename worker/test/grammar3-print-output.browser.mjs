import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {createFixture} from './next-lesson-fixture.mjs';

const fixture=await createFixture();
const browser=await chromium.launch({...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
const packet={version:1,units:['01','02'].map((id,i)=>({id,title:'合成単元'+id,
  order:'They [ read / books ] every day.',orderKey:'They read books every day.',
  items:Array.from({length:10},()=>({ja:'私は本を読む。',en:'I {{r}} books.',key:'read'}))}))};
try {
  for(const viewport of [{width:320,height:900},{width:1280,height:900}]) {
    const page=await browser.newPage({viewport});
    await page.addInitScript(()=>{ localStorage.setItem('works_session_token','qa'); window.print=()=>{}; });
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==fixture.base)return route.abort();
      if(url.pathname==='/api/print/private-packets/grammar3/rapid')return route.fulfill({json:{packet}});
      if(url.pathname==='/api/print/word-books'||url.pathname==='/api/print/grammar-books')return route.fulfill({json:[]});
      if(url.pathname==='/api/print/grammar2/medical-availability')return route.fulfill({json:{unit01:false,units:[]}});
      return route.continue();
    });
    await page.goto(fixture.base+'/print/');
    const resident=viewport.width<=730;
    const service=resident?page.frameLocator('iframe:not([inert])'):page;
    await service.getByRole('button',{name:'文法Ⅲ',exact:true}).click();
    const form=service.locator('[data-mode-panel="grammar3"]');
    const answer=form.locator('[name="withAnswer"]'), question=form.locator('[name="withQuestion"]'), order=form.locator('[name="outputOrder"]');
    const pages=service.locator('#preview .sheet-grammar3');
    const plan=()=>pages.evaluateAll(ss=>ss.map(s=>s.dataset.grammar3Unit+':'+s.dataset.grammar3Answer));
    const print=service.getByRole('button',{name:'印刷',exact:true});
    await form.locator('[name="fixedSelections"][value="02"]').check();
    await expect.poll(plan).toEqual(['01:false','02:false','01:true','02:true']);
    await order.selectOption('paired');
    await expect.poll(plan).toEqual(['01:false','01:true','02:false','02:true']);
    await expect(print).toBeEnabled();
    if(resident)await print.click();
    const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true})).toString('latin1');
    assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,4);
    if(resident)await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    await question.uncheck();
    await expect.poll(plan).toEqual(['01:true','02:true']);
    await expect(service.locator('#preview .g3-key')).toHaveCount(20);
    await expect(order).toBeHidden();
    await answer.uncheck();
    await expect(question).toBeChecked();
    await expect.poll(plan).toEqual(['01:false','02:false']);
    await expect(service.locator('#preview .g3-key')).toHaveCount(0);
    await answer.check();
    await expect.poll(plan).toEqual(['01:false','01:true','02:false','02:true']);
    await expect(order).toHaveValue('paired');
    assert.deepEqual(errors,[]);
    console.log(viewport.width+'px: Grammar III grouped, paired, answer-only, question-only and actual PDF OK');
    await page.close();
  }
}finally{await browser.close();await fixture.close();}
