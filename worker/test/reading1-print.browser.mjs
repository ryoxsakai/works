import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createFixture } from './next-lesson-fixture.mjs';
import { READING_FOLDER, READING_SERIES, READING_TITLES_FILE, attachReadingTitles, expositoryFilename, lexicalFilename, readingFilename, selectReadingFile, spaceReadingSentences, validateReadingPacket } from '../../print/reading1.mjs';

assert.equal(spaceReadingSentences('Dr. Lee waited 3.5 seconds. “Done!” The experiment ended.'),
  'Dr. Lee waited 3.5 seconds.\u00a0 “Done!”\u00a0 The experiment ended.');
assert.equal(spaceReadingSentences('Here is [[1]]. [[2]], it works.'),
  'Here is [[1]].\u00a0 [[2]], it works.');
assert.equal(spaceReadingSentences('One sentence only.'), 'One sentence only.');

const makeRound = (round, cloze) => {
  const sentences = Array.from({length:cloze ? 25 : 50}, () => 'The team recorded the changes carefully before publishing its report.').join(' ');
  const blocks = sentences.match(/(?:[^.]+\.){1,5}/g).map(p => p.trim());
  if (cloze) for (let i=0;i<5;i++) blocks[i] = blocks[i].replace('carefully', `[[${i+1}]]`);
  return {
    round, title:`Synthetic Passage ${round}`, passage:blocks.join('\n\n'),
    translation:Array(cloze?4:7).fill('調査チームは報告書を公開する前に、変化を慎重に記録した。'.repeat(8)).join('\n\n'),
    questions:Array.from({length:5},(_,i)=>({
      stem:`What can be inferred from the report in paragraph ${i+1}?`,
      options:cloze?['carefully','quietly','briefly',i===1?'in spite of the considerable disagreement among the participants and their advisers':'anyway']:['It was checked before the researchers decided to share the results.','It was reviewed only after a company published a competing report.','It was delayed when the team found a major problem.','It was written with no reference to the original observations.'],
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
const titles = realDir
  ? JSON.parse(await readFile(`${realDir}/${READING_TITLES_FILE}`, "utf8"))
  : {version:1, series:Object.fromEntries([...packets].map(([series, packet]) => [
    series,packet.rounds.map(({round,title}) => ({title,titleJa:`練習用英文 第${round}回`})),
  ]))};
const mismatch = structuredClone(titles);
mismatch.series["high-cloze"][0].title += " old";
assert.equal(attachReadingTitles(packets.get("high-cloze"), mismatch).rounds[0].titleJa,undefined);
assert.equal(attachReadingTitles(packets.get("high-cloze"), {}).rounds[0].titleJa,undefined);
const editions = new Map();
const preferredDir = process.env.READING_EXPOSITORY_PACKETS;
if (preferredDir) {
  for (const [series] of packets) {
    try {
      const packet = JSON.parse(await readFile(`${preferredDir}/${expositoryFilename(series)}`, 'utf8'));
      editions.set(series, validateReadingPacket(series, packet, {requireExpository:true}));
    } catch (e) { if(e.code !== 'ENOENT') throw e; }
  }
} else {
  const series='high-cloze';
  const packet=structuredClone(packets.get(series));
  packet.edition='expository';
  packet.rounds.forEach((r,i)=>{
    r.domain=['humanities','natural','social'][i%3];
    r.title=`New Expository Passage ${r.round}`;
    r.titleJa=`説明文の練習 第${r.round}回`;
  });
  validateReadingPacket(series,packet,{requireExpository:true});
  editions.set(series,packet);
  const uneven=structuredClone(packet);
  uneven.rounds[1].domain='humanities';
  assert.throws(()=>validateReadingPacket(series,uneven),/3分野/);
}
const lexical = new Map();
if (process.env.READING_LEXICAL_PACKETS) {
  for (const series of ["high-cloze", "standard-cloze"]) {
    const data = JSON.parse(await readFile(`${process.env.READING_LEXICAL_PACKETS}/${lexicalFilename(series)}`, 'utf8'));
    lexical.set(series, validateReadingPacket(series,data,{requireEdition:"lexical"}));
  }
} else if (!realDir) {
  const series = "high-cloze";
  const data = structuredClone(editions.get(series));
  data.edition = "lexical";
  data.rounds.forEach(r => r.questions.forEach((q,i) => {q.kind=["grammar","logic","vocabulary","vocabulary","vocabulary"][i];}));
  lexical.set(series, validateReadingPacket(series,data,{requireEdition:"lexical"}));
  const invalid = structuredClone(data);
  invalid.rounds[0].questions[0].kind = "vocabulary";
  assert.throws(()=>validateReadingPacket(series,invalid,{requireEdition:"lexical"}),/語彙3問/);
  assert.throws(()=>validateReadingPacket(series,data,{requireEdition:"expository"}),/指定の版/);
}
const syntheticLegacy={id:'old',name:readingFilename('high-cloze')};
const syntheticEdition={id:'current',name:expositoryFilename('high-cloze')};
const syntheticLexical={id:'lexical',name:lexicalFilename('high-cloze')};
assert.equal(selectReadingFile([syntheticLegacy,syntheticEdition,syntheticLexical],'high-cloze').file.id,'lexical');
assert.equal(selectReadingFile([syntheticLegacy,syntheticEdition],'high-cloze').file.id,'current');
assert.throws(()=>selectReadingFile([syntheticLexical,syntheticLexical],'high-cloze'),/重複/);
assert.equal(selectReadingFile([syntheticLegacy],'high-cloze').file.id,'old');
assert.throws(()=>selectReadingFile([syntheticLegacy,syntheticEdition,syntheticEdition],'high-cloze'),/重複/);
const fixture = await createFixture();
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
try {
  for (const width of [320, 1280]) {
    const context = await browser.newContext({ viewport:{width,height:850} });
    await context.addInitScript(() => { localStorage.setItem("works_session_token","qa"); localStorage.setItem("works_last_service","/print/"); });
    const page = await context.newPage();
    const errors = [];
    const downloaded=new Set();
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
      if(url.pathname.startsWith('/api/print/private-packets/')) {
        assert.equal(route.request().headers().authorization,'Bearer qa');
        if(!process.env.WORKS_PRIVATE_PACKET_FIXTURE) return route.fulfill({status:404,json:{error:'Not found'}});
        const series=url.pathname.split('/').at(-1);
        if(series==='reading1-titles') { downloaded.add('titles'); return route.fulfill({json:{packet:titles,edition:null}}); }
        const data=lexical.get(series)??editions.get(series)??packets.get(series);
        if(!data) return route.fulfill({status:404,json:{error:'Not found'}});
        const id=data.edition==='lexical'?'lex-'+series:data.edition==='expository'?'ex-'+series:series;
        downloaded.add(id);
        return route.fulfill({json:{packet:data,edition:data.edition??null}});
      }
      if(url.pathname==='/api/material-library/folders') return route.fulfill({json:[{id:'reading-store',parent_id:null,name:READING_FOLDER}]});
      if(url.pathname==='/api/material-library/files') {
        if(url.searchParams.get('folder_id')!=='reading-store') return route.fulfill({json:[]});
        return route.fulfill({json:[{id:'titles',name:READING_TITLES_FILE,size:Buffer.byteLength(JSON.stringify(titles))},
          ...[...packets].map(([series,data])=>({id:series,name:readingFilename(series),size:Buffer.byteLength(JSON.stringify(data))})),
          ...[...editions].map(([series,data])=>({id:'ex-'+series,name:expositoryFilename(series),size:Buffer.byteLength(JSON.stringify(data))})),
          ...[...lexical].map(([series,data])=>({id:'lex-'+series,name:lexicalFilename(series),size:Buffer.byteLength(JSON.stringify(data))}))]});
      }
      const file=url.pathname.match(/^\/api\/material-library\/files\/([^/]+)\/download$/);
      if(file) {
        assert.equal(route.request().headers().authorization,'Bearer qa');
        downloaded.add(file[1]);
        return route.fulfill({json:file[1]==='titles'?titles:file[1].startsWith('lex-')?lexical.get(file[1].slice(4)):file[1].startsWith('ex-')?editions.get(file[1].slice(3)):packets.get(file[1])});
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({json:[]});
      return route.continue();
    });
    await page.goto(fixture.base+'/print/');
    const service = width<=730
      ? page.frameLocator('iframe:not([inert])') : page;
    const print=service.getByRole('button',{name:'印刷',exact:true});
    await service.getByRole('button',{name:'長文Ⅰ',exact:true}).click();
    const modeTabs=service.locator('.print-mode-tabs .page-tab-btn');
    await expect(modeTabs).toHaveText(['単語Ⅰ','単語Ⅱ','文法Ⅰ','文法Ⅱ','文法Ⅲ','長文Ⅰ']);
    assert.ok(await modeTabs.evaluateAll(tabs=>tabs.every(tab=>tab.offsetTop===tabs[0].offsetTop)));
    const form=service.locator('[data-mode-panel="reading1"]');
    const visibleTitles=service.locator('#preview .reading-title');
    const questionSheets=service.locator('#preview .sheet-reading[data-reading-answer="false"]');
    const answerSheets=service.locator('#preview .sheet-reading[data-reading-answer="true"]');
    const course=form.locator('[name=series]');
    await expect(course.locator('option')).toHaveText([...READING_SERIES.values()].map(v=>v.label));
    for (const [series, legacy] of packets) {
      const packet = lexical.get(series) ?? editions.get(series) ?? legacy;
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
        await expect(questionSheets.locator('.reading-title[lang="en"]')).toHaveText(packet.rounds.map(r=>r.title));
        await expect(answerSheets.locator('.reading-title[lang="ja"]')).toHaveText((packet.edition ? packet.rounds : titles.series[series]).map(r=>r.titleJa));
        assert.ok(await questionSheets.locator('.reading-passage').evaluateAll(rows=>rows.every(p=>{
          const s=getComputedStyle(p);
          return s.textAlign==='justify' && s.textAlignLast==='left' && parseFloat(s.textIndent)>0;
        })));
        assert.ok(await questionSheets.locator('.reading-passage').evaluateAll(rows=>rows.some(p=>p.textContent.includes('\u00a0 '))));
        assert.ok(await answerSheets.locator('.reading-translation').evaluateAll(rows=>rows.every(p=>parseFloat(getComputedStyle(p).textIndent)>0)));
        if(series.endsWith('cloze')) {
          await expect(questionSheets.locator('.reading-blank').first()).toHaveText('1');
          assert.ok(await questionSheets.locator('.reading-blank').evaluateAll(blanks=>blanks.every(b=>parseFloat(getComputedStyle(b).borderInlineStartWidth)>0)));
          for (const [sheets, lang] of [[questionSheets, 'en'], [answerSheets, 'ja']]) {
            const groups = sheets.locator(`.reading-options-across[lang="${lang}"]`);
            await expect(groups).toHaveCount(READING_SERIES.get(series).count*10);
            assert.ok(await groups.evaluateAll(rows=>rows.every(g=>{
              const placements=[...g.children].map(c=>c.getBoundingClientRect());
              const labelTexts=[...g.children].map(c=>c.firstChild.textContent);
              if (labelTexts.join('')!=='ⓐⓑⓒⓓ' || placements.length!==4) return false;
              if(g.matches('.reading-options-paired')) {
                const [a,b,c,d]=placements;
                return g.lang==='en' && a.top===b.top && c.top===d.top && c.top>a.top && a.left===c.left && b.left===d.left && b.left>a.left;
              }
              return placements.every((p,i)=>p.top===placements[0].top && (!i || p.left>placements[i-1].left));
            })));
          }
          if (!realDir && series==='high-cloze') {
            await expect(questionSheets.locator('.reading-options-paired')).toHaveCount(10);
            await expect(questionSheets.locator('.reading-options-across:not(.reading-options-paired)')).toHaveCount(40);
          }
          assert.ok(await questionSheets.locator('.reading-option > :last-child').evaluateAll(choices=>choices.every(c=>c.scrollWidth<=c.clientWidth+1)));
          await expect(answerSheets.locator('.reading-option > :last-child')).toHaveText(packet.rounds.flatMap(r=>r.questions.flatMap(q=>q.meanings)));
        } else {
          for (const sheets of [questionSheets, answerSheets])
            await expect(sheets.locator('.reading-options-across')).toHaveCount(0);
          const align = choices => choices.map(choice => {
            const s = getComputedStyle(choice);
            return [s.textAlign, s.textAlignLast, choice.scrollWidth <= choice.clientWidth + 1];
          });
          const english = await questionSheets.locator('.reading-option > :last-child').evaluateAll(align);
          assert.ok(english.length > 0 && english.every(([alignment, last, fits])=>alignment==='justify' && last==='left' && fits));
          const glosses = await answerSheets.locator('.reading-option > :last-child').evaluateAll(align);
          assert.ok(glosses.length > 0 && glosses.every(([alignment])=>alignment!=='justify'));
        }
        assert.ok((await service.locator('#page-size-style').textContent()).includes(size==='A3'?'A3 landscape':'A4 portrait'));
        const info=await service.locator('#preview .sheet-reading').evaluateAll(els=>els.map(sheet=>({
          round:Number(sheet.dataset.readingRound),key:sheet.dataset.readingAnswer==='true',
          cols:[...sheet.querySelectorAll('.reading-column')].map(c=>c.scrollHeight<=c.clientHeight+1 && c.scrollWidth<=c.clientWidth+1),
        })));
        assert.ok(info.every(r=>r.cols.length===(size==='A3'?2:1)&&r.cols.every(Boolean)));
        assert.deepEqual([...new Set(info.map(e=>`${e.key}:${e.round}`))],
          [false,true].flatMap(k=>Array.from({length:10},(_,i)=>`${k}:${i+1}`)));
      }
      const output=form.locator('[name="outputOrder"]'), questions=form.locator('[name="withQuestion"]');
      const parts=()=>service.locator('#preview .sheet-reading').evaluateAll(els=>els.map(sheet=>sheet.dataset.readingAnswer+':'+sheet.dataset.readingRound));
      const runs=async()=> (await parts()).filter((x,i,a)=>i===0||x!==a[i-1]);
      await output.selectOption('paired');
      await expect.poll(runs).toEqual(Array.from({length:10},(_,i)=>['false:'+(i+1),'true:'+(i+1)]).flat());
      await questions.uncheck();
      await expect(questionSheets).toHaveCount(0);
      await expect(answerSheets.locator('.reading-rationale')).toHaveCount(READING_SERIES.get(series).count*10);
      await questions.check();
      await output.selectOption('grouped');
      await expect.poll(runs).toEqual([false,true].flatMap(k=>Array.from({length:10},(_,i)=>k+':'+(i+1))));
      await form.getByRole('button',{name:'すべて選択／解除'}).click();
      await expect(print).toBeDisabled();
      await form.getByLabel('第1回',{exact:true}).check();
      await expect(print).toBeEnabled();
      const pdfDir=process.env.READING_PDF_DIR;
      if(width===1280 && pdfDir && (process.env.READING_PDF_SERIES || 'high-match') === series) {
        await mkdir(pdfDir,{recursive:true});
        for(const size of ['A4','A3']) {
          await form.getByLabel('用紙').selectOption(size);
          await expect(print).toBeEnabled();
          await page.pdf({preferCSSPageSize:true,path:`${pdfDir}/${series}-${size}.pdf`});
        }
      }
    }
    await form.getByLabel('本文タイトルを印刷').uncheck();
    await form.getByLabel('解答・解説を印刷').uncheck();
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
    await expect(form.getByLabel('本文タイトルを印刷')).not.toBeChecked();
    await expect(form.getByLabel('解答・解説を印刷')).not.toBeChecked();
    assert.deepEqual(errors,[]);
    for (const series of editions.keys()) {
      assert.ok(downloaded.has(lexical.has(series) ? "lex-"+series : "ex-"+series) && !downloaded.has(series));
    }
    await context.close();
  }
  console.log('Reading I: mobile and desktop, A4/A3 pagination, all rounds, titles, answer sheets, state, unpublished handling verified.');
} finally { await browser.close(); await fixture.close(); }
