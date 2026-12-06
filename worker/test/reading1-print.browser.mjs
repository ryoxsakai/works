import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createFixture } from './next-lesson-fixture.mjs';
import { READING_FOLDER, READING_SERIES, readingFilename, validateReadingPacket } from '../../print/reading1.mjs';

const makeRound = (round, cloze) => {
  const sentences = Array.from({length:cloze ? 25 : 50}, () => 'The team recorded the changes carefully before publishing its report.').join(' ');
  const blocks = sentences.match(/(?:[^.]+\.){1,5}/g).map(p => p.trim());
  if (cloze) for (let i=0;i<5;i++) blocks[i] = blocks[i].replace('carefully', `[[${i+1}]]`);
  return {
    round, title:`Synthetic Passage ${round}`, passage:blocks.join('\n\n'),
    translation:Array(cloze?4:7).fill('調査チームは報告書を公開する前に、変化を慎重に記録した。'.repeat(8)).join('\n\n'),
    questions:Array.from({length:5},(_,i)=>({
      stem:`What can be inferred from the report in paragraph ${i+1}?`,
      options:cloze?['carefully','quietly','briefly','anyway']:['It was checked before the researchers decided to share the results.','It was reviewed only after a company published a competing report.','It was delayed when the team found a major problem.','It was written with no reference to the original observations.'],
      meanings:['正しい選択肢','誤答A','誤答B','誤答C'], answer:0,
      rationale:'「資料の公開前に調査チームが記録を取った」という英文の順序が正答の根拠となる。',
    })),
  };
};
const packets = new Map();
for (const series of ['high-cloze','high-match']) {
  const packet = {version:1, series, rounds:Array.from({length:10},(_,i)=>makeRound(i+1,series.endsWith('cloze')))};
  validateReadingPacket(series,packet);
  packets.set(series, packet);
}
const broken = structuredClone(packets.get('high-cloze'));
broken.rounds[0].passage = broken.rounds[0].passage.replace('[[5]]','[[4]]');
assert.throws(()=>validateReadingPacket('high-cloze',broken),/空所番号/);
assert.throws(()=>validateReadingPacket('basic-match',packets.get('high-match')),/教材データ/);

const realDir = process.env.READING_PRIVATE_PACKETS;
if (realDir) for (const [series] of READING_SERIES) {
  try { const packet = JSON.parse(await readFile(`${realDir}/${readingFilename(series)}`,'utf8')); packets.set(series,validateReadingPacket(series,packet)); }
  catch (error) { if(error.code!=='ENOENT')throw error; }
}
const fixture = await createFixture();
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
try {
  for (const width of [320, 1280]) {
    const context = await browser.newContext({ viewport:{width,height:850} });
    await context.addInitScript(() => { localStorage.setItem("works_session_token","qa"); localStorage.setItem("works_last_service","/print/"); });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.route('**/*', async route=>{
      const url = new URL(route.request().url());
      if (url.origin!==fixture.base) return route.abort();
      if (url.pathname==='/shared/auth.js') return route.fulfill({contentType:'text/javascript',body:`
        export const getSessionToken=()=> 'qa';
        export const getGoogleAccessToken=async()=> 'qa';
        export const signIn=()=>{};
        export const signOutUser=async()=>{};
        export const isStandaloneHomeScreenApp=()=>false;
        export const watchAuth=({onSignedIn})=>onSignedIn({email:'teacher@example.invalid',picture:''});
      `});
      if(url.pathname==='/api/material-library/folders') return route.fulfill({json:[{id:'reading-store',parent_id:null,name:READING_FOLDER}]});
      if(url.pathname==='/api/material-library/files') {
        if(url.searchParams.get('folder_id')!=='reading-store') return route.fulfill({json:[]});
        return route.fulfill({json:[...packets].map(([series,data])=>({id:series,name:readingFilename(series),size:Buffer.byteLength(JSON.stringify(data))}))});
      }
      const file=url.pathname.match(/^\/api\/material-library\/files\/([^/]+)\/download$/);
      if(file) {
        assert.equal(route.request().headers().authorization,'Bearer qa');
        return route.fulfill({json:packets.get(file[1])});
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({json:[]});
      return route.continue();
    });
    await page.goto(fixture.base+'/print/');
    const service = width<=730
      ? page.frameLocator('iframe:not([inert])') : page;
    const print=service.getByRole('button',{name:'印刷',exact:true});
    await service.getByRole('button',{name:'長文Ⅰ',exact:true}).click();
    assert.ok(await service.locator('.print-mode-tabs .page-tab-btn').evaluateAll(tabs=>
      tabs.length===5 && tabs.every(tab=>tab.offsetTop===tabs[0].offsetTop)));
    const form=service.locator('[data-mode-panel="reading1"]');
    const visibleTitles=service.locator('#preview .reading-title');
    const questionSheets=service.locator('#preview .sheet-reading[data-reading-answer="false"]');
    const answerSheets=service.locator('#preview .sheet-reading[data-reading-answer="true"]');
    const course=form.locator('[name=series]');
    await expect(course.locator('option')).toHaveText([...READING_SERIES.values()].map(v=>v.label));
    for (const [series, packet] of packets) {
      await course.selectOption(series);
      await form.getByRole('button',{name:'すべて選択／解除'}).click();
      for (const size of ['A3','A4']) {
        await form.getByLabel('用紙').selectOption(size);
        await expect(print).toBeEnabled();
        await expect(questionSheets.locator('.reading-question')).toHaveCount(READING_SERIES.get(series).count*10);
        await expect(answerSheets.locator('.reading-rationale')).toHaveCount(READING_SERIES.get(series).count*10);
        await expect(questionSheets.locator('.reading-key')).toHaveCount(0);
        await expect(questionSheets.locator('.reading-blank')).toHaveCount(series.endsWith('cloze')?50:0);
        await expect(visibleTitles).toHaveCount(packet.rounds.length*2);
        assert.ok((await service.locator('#page-size-style').textContent()).includes(size==='A3'?'A3 landscape':'A4 portrait'));
        const info=await service.locator('#preview .sheet-reading').evaluateAll(els=>els.map(sheet=>({
          round:Number(sheet.dataset.readingRound),key:sheet.dataset.readingAnswer==='true',
          cols:[...sheet.querySelectorAll('.reading-column')].map(c=>c.scrollHeight<=c.clientHeight+1 && c.scrollWidth<=c.clientWidth+1),
        })));
        assert.ok(info.every(r=>r.cols.length===(size==='A3'?2:1)&&r.cols.every(Boolean)));
        assert.deepEqual([...new Set(info.map(e=>`${e.key}:${e.round}`))],
          [false,true].flatMap(k=>Array.from({length:10},(_,i)=>`${k}:${i+1}`)));
      }
      await form.getByRole('button',{name:'すべて選択／解除'}).click();
      await expect(print).toBeDisabled();
      await form.getByLabel('第1回',{exact:true}).check();
      await expect(print).toBeEnabled();
      const pdfDir=process.env.READING_PDF_DIR;
      if(width===1280 && pdfDir && series==='high-match') {
        await mkdir(pdfDir,{recursive:true});
        for(const size of ['A4','A3']) {
          await form.getByLabel('用紙').selectOption(size);
          await expect(print).toBeEnabled();
          await page.pdf({preferCSSPageSize:true,path:`${pdfDir}/${series}-${size}.pdf`});
        }
      }
    }
    await form.getByLabel('英文タイトルを印刷').uncheck();
    await form.getByLabel('解答・解説も印刷').uncheck();
    await expect(print).toBeEnabled();
    await expect(visibleTitles).toHaveCount(0);
    await expect(answerSheets).toHaveCount(0);
    await expect(questionSheets.locator('.sheet-footer').first()).toHaveText('担当：酒井');
    if(!packets.has('basic-match')) {
      await course.selectOption('basic-match');
      await expect(service.locator('#preview')).toContainText('この教材は準備中です');
      await expect(print).toBeDisabled();
    }
    await page.reload();
    await expect(form).toBeVisible();
    await expect(form.getByLabel('英文タイトルを印刷')).not.toBeChecked();
    await expect(form.getByLabel('解答・解説も印刷')).not.toBeChecked();
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log('Reading I: mobile and desktop, A4/A3 pagination, all rounds, titles, answer sheets, state, unpublished handling verified.');
} finally { await browser.close(); await fixture.close(); }
