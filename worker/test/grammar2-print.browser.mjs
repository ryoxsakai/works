import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createFixture } from './next-lesson-fixture.mjs';
import { jPrintedNo } from '../../print/j-source-layout.mjs';
import { J_GRAMMAR_SERIES, J_GRAMMAR_UNITS, GRAMMAR_1000_KEY, GRAMMAR_1000_TITLE, GRAMMAR_1000_UNITS } from '../../shared/print-grammar-j.mjs';

const real = process.env.GRAMMAR2_FIXTURES
  ? JSON.parse(await readFile(process.env.GRAMMAR2_FIXTURES,'utf8')) : [];
const advancedReal = process.env.GRAMMAR2_ADVANCED_FIXTURES
  ? JSON.parse(await readFile(process.env.GRAMMAR2_ADVANCED_FIXTURES,'utf8')) : [];
const paperOut = process.env.GRAMMAR2_RENDER_DIR;
const hiddenAttribution = "SAMPLE UNIVERSITY SOURCE";
const jsamples = process.env.GRAMMAR2_J_FIXTURES
  ? JSON.parse(await readFile(process.env.GRAMMAR2_J_FIXTURES,'utf8')) : {};
const basicKey = 'random-review-basic';
const advancedKey = 'random-review-advanced';
const finalStandardKey = 'grammar-final-standard';
const finalAdvancedKey = 'grammar-final-advanced';
const finals = {
  [finalStandardKey]:process.env.GRAMMAR2_FINAL_STANDARD_FIXTURES,
  [finalAdvancedKey]:process.env.GRAMMAR2_FINAL_ADVANCED_FIXTURES,
};
for (const series of Object.keys(finals)) {
  finals[series]=finals[series] ? JSON.parse(await readFile(finals[series],'utf8')) : [];
}
const oneThousand = process.env.GRAMMAR_1000_FIXTURES
  ? JSON.parse(await readFile(process.env.GRAMMAR_1000_FIXTURES,'utf8')) : [];
function sample(test, series = basicKey) {
  if(series===GRAMMAR_1000_KEY) {
    return oneThousand.find(x=>x.test===test) ?? {
      version:2,title:GRAMMAR_1000_TITLE,unitTitle:GRAMMAR_1000_UNITS.get(test),test,count:2,
      sections:[{position:1,label:'Vocabulary Review',directions:'共通語群',context:'[999] and [1000].',sharedOptions:['one','two'],
        sharedOptionLabels:['①','②'],sharedOptionsPlacement:'after',questions:[
        {no:1,sourceLabel:'999',kind:'choice',stem:'(A ) Choose __one__ and keep a(n) option.',questionType:'A',options:[],answerLabel:1,answer:'one',explanation:'語法。'},
        {no:2,sourceLabel:'1000',kind:'choice',stem:'(B) Select [[ub:two]] and ( c ).',options:[],answerLabel:2,answer:'two',explanation:'語法。'},
      ]}],
    };
  }
  if (J_GRAMMAR_SERIES.has(series)) {
    const writing = series === 'j-grammar-a' ? [
      {no:4,sourceLabel:"3",kind:"fill",stem:"(a) Complete ( ) and (b ). Keep (note).",options:[],
        answerLabel:null,answer:"① S、② V、③ M",explanation:"記入式。"},
      {no:5,sourceLabel:"4",kind:"fill",stem:"Complete （　）.",options:[],
        answerLabel:null,answer:"第1文型。彼は今、会社にいる。",explanation:"記入式。"},
      {no:6,sourceLabel:"5",kind:"order",stem:"She ( ).",options:["the","door","opened"],
        answerLabel:null,answer:"opened the door",explanation:"整序。"},
      {no:7,sourceLabel:"6",kind:"order",stem:"She [ it / tried ].",options:[],
        answerLabel:null,answer:"tried it",explanation:"整序。"},
    ] : [];
    const combinations = series === 'j-grammar-b'
      ? [{no:4,sourceLabel:"3",kind:"fill",stem:"Use (a / b / c) and (x / y / z).",options:[],
          answerLabel:null,answer:"b; z",explanation:"組み合わせの根拠。"}] : [];
    const markup = test==="17" ? [{position:writing.length?4:3,label:"7",directions:"（　）内から適切なものを選びなさい。",questions:[
      {no:20,sourceLabel:"1",kind:"choice",stem:"Use ( ) now.",options:["one","two"],answerLabel:2,answer:"two",explanation:"適切な語。"},
      {no:21,sourceLabel:"2",kind:"fill",stem:'[underlined label="a" label-shape="parenthesis"]Write[/underlined] [blank mode="parenthesis" hint="b" size="wide" /]. [bold]Note[/bold].',options:[],answerLabel:null,answer:"blue",explanation:"記入式。"},
      {no:test==="17"&&series==="j-grammar-a"?102:22,sourceLabel:"3",kind:"order",stem:'日本文。We [word-bank layout="inline" frame="brackets" separator="slash"]saw / a bird[/word-bank] yesterday.',options:[],answerLabel:null,answer:"saw a bird",explanation:'整序。'},
      {no:23,sourceLabel:"4",kind:"fill",stem:'[blank mode="bracket" label="A" /] [ref type="blank" mode="bracket"]A[/ref]\n[blank mode="underline" size="full" /]',options:[],answerLabel:null,answer:"sample",explanation:'記入式。'},
      {no:24,sourceLabel:"5",kind:"choice",stem:"Select.",options:["A long synthetic sentence with many different words that should occupy a line.","Second option.","Third option.","Fourth option."],answerLabel:1,answer:"first",explanation:"例。"},
    ]}] : [];
    const roles = test==="17" && series==="j-grammar-a" ? [
      {position:5,label:"8",directions:"英文の下線部が S、V、M のいずれであるか答えなさい。",questions:[
        {no:25,sourceLabel:"1",kind:"fill",stem:"[[u1:A sample]] [[u2:works]] [[u3:today]].",options:[],answerLabel:null,answer:"① S / ② V / ③ M",explanation:"文型判別。"},
      ]},
      {position:6,label:"9",directions:"下線部の英文の文型を答え、和訳しなさい。",questions:[
        {no:26,sourceLabel:"1-a",kind:"fill",stem:"[[u:A sample works successfully today.]]",options:[],answerLabel:null,answer:"第1文型。例文。",explanation:"文型と訳。"},
      ]},
      {position:7,label:"10",directions:"英文の下線部が補語ならC、目的語ならOと答えなさい。",questions:[
        {no:27,sourceLabel:"1",kind:"fill",stem:"A sample is [[u:ready]].",options:[],answerLabel:null,answer:"C",explanation:"補語。"},
      ]},
    ] : [];
    const matching = test==="17" && series==="j-grammar-b" ? [{position:4,label:"8",directions:"次の各英文の文型と同じ文型のものを選びなさい。",sharedOptions:["one example","another example"],sharedOptionLabels:["a","b"],sharedOptionsPlacement:"after",questions:[
      {no:25,sourceLabel:"01",kind:"fill",stem:"A sample works.",options:[],answerLabel:null,answer:"a",explanation:"対応。"},
      {no:26,sourceLabel:"02",kind:"fill",stem:"A second sample works.",options:[],answerLabel:null,answer:"b",explanation:"対応。"},
    ]}] : [];
    const fiveChoices = test==="17" && series==="j-grammar-c" ? [
      {position:4,label:"9",directions:"共通語群",sharedOptions:["one","two","three","four","five"],sharedOptionLabels:["a","b","c","d","e"],sharedOptionsPlacement:"after",questions:[
        {no:25,sourceLabel:"20-1",kind:"choice",stem:"Use ( ).",options:[],answerLabel:2,answer:"two",explanation:"共有語群。"}]},
      {position:5,label:"10",directions:"各空所に適切なものを選びなさい。",questions:[
        {no:27,sourceLabel:"21",kind:"order",stem:"〈空所に［ ］内の語（句）を入れて英文を完成させなさい〉\nA ( ) ( ) sample.\n[one / two]",options:[],answerLabel:null,answer:"one two",explanation:"空所補充。"},
        {no:26,sourceLabel:"22-A",kind:"choice",stem:"A sample ( ).",options:["one","two","three","four","five"],answerLabel:5,answer:"[[u:five]]",explanation:"五択。"}]},
    ] : [];
    const genericChoices = test==="17" && series==="j-grammar-b" ? [
      {position:5,label:"9",directions:"適切なものを選びなさい。指示のあるものはそれに従って答えなさい。",questions:[
        {no:27,sourceLabel:"201",kind:"choice",stem:"A synthetic learner ( ) today.",options:["reads","read"],answerLabel:1,answer:"[[u:reads]]",explanation:"Why [[ua:present form]] and [u]note[/u]. ( )\n[bold]Keep[/bold]"},
        {no:28,sourceLabel:"202",kind:"choice",stem:"A synthetic learner has ( ) ( ).",options:["a","b"],answerLabel:2,answer:"b",explanation:"二空所。"},
        {no:29,sourceLabel:"203",kind:"choice",stem:"Select a sentence. ( )",options:["A synthetic sentence.","Another synthetic sentence."],answerLabel:1,answer:"A synthetic sentence.",explanation:"独立文。"},
        {no:32,sourceLabel:"206",kind:"choice",stem:'“Do you agree?” “Well! ( ).”',options:["yes","no","maybe"],answerLabel:3,answer:"maybe",explanation:"会話。"},
        {no:30,sourceLabel:"204",kind:"choice",stem:"A synthetic learner ( ) today.",options:["reads","read"],optionLabels:["a","b"],answerLabel:1,answer:"reads",explanation:"選択肢ラベル。"},
      ]},
      {position:6,label:"10",directions:"適切なものを選びなさい。",sharedOptions:["shared one","shared two"],sharedOptionLabels:["a","b"],questions:[
        {no:31,sourceLabel:"205",kind:"choice",stem:"A synthetic learner ( ) today.",options:["reads","read"],answerLabel:2,answer:"read",explanation:"共有語群。"},
      ]},
    ] : [];
    const corrections = test==="02" && series!=="j-grammar-c" ? [
      {position:9,label:"11",directions:"次の英文の下線部が正しければ○を、間違っていれば正しい答えを書きなさい。",questions:[
        {no:49,sourceLabel:"601",kind:"error_correction",stem:"A synthetic sentence with a fairly long passage [[u:has a mistake]] before the final phrase.",options:[],answerLabel:null,answer:"has no mistake",explanation:"訂正。"},
        ...(series==="j-grammar-a"?[{no:50,sourceLabel:"602",kind:"error_correction",stem:"[[ua:First]] [[ub:second]] [[uc:third]].",options:[],answerLabel:null,answer:"a. first / b. second / c. third",explanation:"複数の訂正。"}]:[]),
      ]},
      {position:10,label:"12",directions:"別の誤り訂正形式",questions:[
        {no:51,sourceLabel:"603",kind:"error_correction",stem:"A different [[u:sample]].",options:[],answerLabel:null,answer:"sample",explanation:"従来形式。"},
      ]},
    ] : [];
    const extraCorrections=series==="j-grammar-a" && test==="07" ? [
      {position:9,label:"13",directions:"日本文に合うように、（ ）内の語を変化させなさい。",questions:[
        {no:1,sourceLabel:"604",kind:"fill",stem:"A (sample) phrase.",options:[],answerLabel:null,answer:"sampled",explanation:"語形変化。"},
      ]},
    ] : series==="j-grammar-a" && test==="17" ? [
      {position:9,label:"13",directions:"次の英文の下線部が正しければ〇を、間違っていれば正しい答えを書きなさい。",questions:[
        {no:22,sourceLabel:"605",kind:"fill",stem:"A [[u:sample]] phrase.",options:[],answerLabel:null,answer:"sampled",explanation:"語形変化。"},
      ]},
    ] : [];
    return jsamples[series]?.find(x=>x.test===test) ?? {
      version:2,title:J_GRAMMAR_SERIES.get(series),unitTitle:J_GRAMMAR_UNITS.get(test),test,count:3+combinations.length+writing.length+(writing.length?1:0)+markup.flatMap(x=>x.questions).length+roles.length+matching.flatMap(x=>x.questions).length+fiveChoices.flatMap(x=>x.questions).length+genericChoices.flatMap(x=>x.questions).length+corrections.flatMap(x=>x.questions).length+extraCorrections.flatMap(x=>x.questions).length,
      sections:[
        {position:1,directions:"共通語群",sharedOptions:["foo","bar"],sharedOptionLabels:["a","b"],sharedOptionsPlacement:"after",questions:[
          {no:test==="07"&&series==="j-grammar-a"?100:1,sourceLabel:"1",kind:"choice",stem:"Choose ( ).",options:[],answerLabel:2,answer:"bar",explanation:"「合成例です。」\n根拠。\n追加説明。"}
        ]},
        {position:2,directions:"下線",questions:[
          {no:2,sourceLabel:"1-a",kind:"error_choice",stem:"Read [[ua:one]] [[ub:extra]].",options:[],answerLabel:1,answer:"one",explanation:"根拠。"},
          {no:3,sourceLabel:"2",kind:"choice",stem:"",options:["one","two","three"],optionLabels:["a","b","c"],answerLabels:[1,3],answerLabel:null,answer:"one and three",explanation:"根拠。"},
          ...combinations, ...writing,
        ]},
        ...(writing.length?[{position:3,directions:"次の英文の下線部を強調する文をつくりなさい。",questions:[
          {no:8,sourceLabel:"1",kind:"fill",stem:"It ( ).",options:[],answerLabel:null,
            answer:"was the door that she opened earlier this morning",explanation:"強調。"}
        ]}]:[]),
        ...extraCorrections,...markup,...roles,...matching,...fiveChoices,...genericChoices,...corrections,
      ],
    };
  }
  if (Object.hasOwn(finals,series)) {
    return finals[series].find(x=>x.test===test) ?? {
      version:2, title:series===finalStandardKey?'英文法ファイナル 標準編':'英文法ファイナル 難関大編',
      test, count:3, sections:[{position:1,label:'会話 A',directions:'共通の指示',
        context:'A: <i>Keep</i> this literal. [451]\nB: Shared context.',sharedOptions:['a','b'],
        questions:[
          {no:451,kind:'choice',stem:'Read [[u:two words]].',options:[],answerLabel:2,answer:'b',explanation:'語句の解説。'},
          {no:452,kind:'error_choice',stem:'Find [[u2:one]] and [[u4:error]].',options:[],answerLabel:4,answer:'error',explanation:'下線部の解説。'},
          {no:453,kind:'order',stem:'Turn ( page / the ).',options:[],answerLabel:null,answer:'Turn the page.',explanation:'語順の解説。'},
        ]}],
    };
  }
  if (series === advancedKey) {
    const original = advancedReal.find(x=>x.test===test);
    if (original) return original;
    const n = Number(test) * 10;
    return {version:2, title:'ランダム総点検 難関大編', test, count:4, sections:[
      {position:1,directions:'応用例です。\n指示の続き。',questions:[
        {no:n+1,kind:'choice',stem:'Choose the word. ( )',options:['One','Two','Three','Four','Five'],answerLabel:5,
          answer:'Five',explanation:'選択肢の解説です。'},
        {no:n+2,kind:'error_choice',stem:'[u]one[/u] [u]two[/u] [u]three[/u] [u]four[/u] [u]five[/u] [u]six[/u].',
          options:[],answerLabel:6,answer:'six',explanation:'下線の解説です。'},
        {no:n+4,kind:'order',stem:'Order ( ) ( ) ( ).',options:['one','two','three','extraA','extraB'],answerLabel:null,
          answer:'one two three',explanation:'余る語句の解説です。'},
        {no:n+5,kind:'fill',stem:'(a) Choose ( ).\n① one　② two　③ three　④ four\n(b) Choose ( ).\n① red　② blue　③ green　④ pink',
          options:[],answerLabel:null,answer:'(a) ① one\n(b) ④ pink',explanation:'二つの空所について解説します。'},
      ]},
    ]};
  }
  return real.find(x=>x.test===test) ?? {
    version: 2, title: '固定テスト', test, count: 40,
    sections: Array.from({length:test==='01' ? 1 : 4},(_,s)=>({
      position:s+1,directions:'問題を解いてください。',questions:Array.from({length:test==='01' ? 40 : 10},(_,i)=>({
        no:(Number(test)-1)*40+s*10+i+1,kind:s===2?'error_choice':s===1?'order':'choice',
        stem:test==='01'?'A section long enough to cross pages.\nSecond line of the same item.\nThird line ending with ( ).':s===2?'This is [u]a[/u] short [u]sentence[/u] [u]with[/u] an [u]underlined phrase[/u].':'English ( ) test.',
        options:s===1?['first','second']:s===2?[]:['One','Two','Three','Four'],
        answerLabel:s===1?null:1, answer:s===1?'first second':s===2?'訂正':'One',
        explanation:'これは解答の根拠です。\n誤った選択肢との違いも確認してください。',
      })),
    })),
  };
}
const f = await createFixture();
const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {});
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<640,reducedMotion:'reduce'});
    const seen=[];
    const errors=[];
    let fail08=false, hold09=true, unblock09;
    page.on('pageerror',err=>errors.push(err.message));
    await page.addInitScript(()=>{window.print=()=>{
      window.printed=Array.from(document.querySelectorAll('.fixed-question .g-no')).map(e=>e.textContent);
      window.printedSheet=document.querySelector('#preview').textContent;
    };});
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
      const match=url.pathname.match(/\/grammar2\/(random-review-(?:basic|advanced)|grammar-final-(?:standard|advanced)|j-grammar-[abc]|grammar-1000)\/text\/(\d+)$/);
      if(!match) return route.continue();
      const [,series,no]=match;
      assert.equal(route.request().headers().authorization,'Bearer qa');
      seen.push([series,no]);
      if(series===basicKey&&no==='09'&&hold09) await new Promise(resolve=>{unblock09=resolve;});
      if(series===basicKey&&no==='08'&&fail08) return route.fulfill({status:503,json:{error:'問題データが未登録です。'}});
      const bundle=sample(no,series);
      // Exercise old/cached payloads too: the renderer must not expose stored attribution.
      const sections=bundle.sections.map(sec=>({...sec, questions:sec.questions.map(q=>({...q, attribution:hiddenAttribution}))}));
      return route.fulfill({json:{...bundle,sections}});
    });
    await page.goto(f.base+'/print/');
    const mode=page.locator('[data-mode="grammar2"]');
    await expect(mode).toBeEnabled();
    assert.deepEqual(seen,[]);
    await mode.click();
    const seriesSelect=page.getByRole('combobox',{name:'教材',exact:true});
    const checklist=page.locator('[data-mode-panel="grammar2"] [data-fixed-choices]');
    const box=no=>checklist.locator('input[value="'+no+'"]');
    const chosen=()=>checklist.locator('input:checked').evaluateAll(es=>es.map(e=>e.value));
    const chooseOne=async no=>{
      for (const value of await chosen()) if(value!==no) await box(value).uncheck();
      await box(no).check();
    };
    const entries=checklist.locator('label');
    const paper=page.getByRole('combobox',{name:'用紙',exact:true});
    const answer=page.getByRole('checkbox',{name:'解答・解説も印刷'});
    const print=page.getByRole('button',{name:'印刷',exact:true});
    const numbers=page.locator('.fixed-question .g-no');
    const ids=(no,series)=>sample(no,series).sections.flatMap(s=>s.questions).map(q=>q.sourceLabel != null && J_GRAMMAR_SERIES.has(series) ? jPrintedNo(q.sourceLabel) : q.sourceLabel ?? String(q.no).padStart(3,'0'));
    async function verify(no, withAnswer, series=basicKey) {
      await expect(print).toBeEnabled();
      await expect(page.locator('.preview-meta')).not.toContainText(/枚/);
      const sheetCount=await page.locator('.sheet-frame').count();
      await expect(page.locator('.sheet-footer')).toHaveText(Array(sheetCount).fill('担当：酒井'));
      await expect(page.locator('.sheet-page')).toHaveCount(0);
      await expect(page.locator('#preview')).not.toContainText(hiddenAttribution);
      await expect(page.locator('.fixed-attribution')).toHaveCount(0);
      await expect(numbers).toHaveText(ids(no,series));
      await expect(page.locator('.fixed-column .g-answer-item .g-no')).toHaveText(withAnswer ? ids(no,series) : []);
      assert.equal(await page.locator('.fixed-columns img').count(),0);
      assert.ok(await page.locator('.fixed-column').evaluateAll(cols=>cols.every(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1)));
      assert.ok((await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth))<=1);
      const expectedHeadings = {
        [basicKey]: ['ランダム総点検', `基礎編 Test ${no}`],
        [advancedKey]: ['ランダム総点検', `難関大編 Test ${no}`],
        [finalStandardKey]: ['英文法ファイナル', `標準編 Test ${no}`],
        [finalAdvancedKey]: ['英文法ファイナル', `難関大編 Test ${no}`],
        'j-grammar-a': ['Jシリーズ英文法', `A問題 ${J_GRAMMAR_UNITS.get(no)}`],
        'j-grammar-b': ['Jシリーズ英文法', `B問題 ${J_GRAMMAR_UNITS.get(no)}`],
        'j-grammar-c': ['Jシリーズ英文法', `C問題 ${J_GRAMMAR_UNITS.get(no)}`],
        [GRAMMAR_1000_KEY]: ['英文法・語法 1000', `Unit ${no}`],
      };
      const [title, subtitle] = expectedHeadings[series];
      const titleElements = page.locator('.sheet-title');
      const titleRows = await titleElements.evaluateAll(elements => elements.map(el => {
        const heading = el.querySelector('h1');
        const detail = el.querySelector('p');
        return {
          title: heading.firstChild.textContent.trim(),
          subtitle: detail.textContent,
          smaller: parseFloat(getComputedStyle(detail).fontSize) < parseFloat(getComputedStyle(heading).fontSize),
        };
      }));
      assert.deepEqual(titleRows, Array.from({length:sheetCount},()=>({title,subtitle,smaller:true})));
      const test=sample(no,series);
      const headings=test.sections.map(sec=>{
        const label=sec.label || `大問 ${sec.position}`;
        return ["j-grammar-a","j-grammar-b"].includes(series) ? label.replace(/^大問\s+(\d{1,2})$/u,"$1") : label;
      });
      await expect(page.locator('.fixed-section-title strong')).toHaveText(withAnswer ? headings.concat(headings) : headings);
      await expect(page.locator('.fixed-section-title strong').filter({hasText:'続き'})).toHaveCount(0);
      assert.deepEqual(await page.locator('.fixed-section-title p').allTextContents(),test.sections.map(x=>x.directions));
      if(withAnswer) {
        const all=test.sections.flatMap(sec=>sec.questions);
        const answers=page.locator('.fixed-explanation');
        for(const n of [0,all.length-1]) {
          const original=all[n].explanation;
          const expected=series==='j-grammar-b'
            ? original.replace(/^(「[\s\S]*?」)[ \t]*\r?\n[ \t]*(?=\S)/u,"$1　")
            : original;
          assert.equal(await answers.nth(n).textContent(),expected);
        }
      }
    }
    await expect(seriesSelect).toHaveValue(basicKey);
    await expect(paper.locator('option')).toHaveText(['A4縦', 'A3横']);
    await expect(entries).toHaveText(Array.from({length:10},(_,i)=>`Test ${String(i+1).padStart(2,'0')}`));
    await verify('01',true);
    await expect(page.locator('.sheet:not(.sheet-portrait)')).toHaveCount(0);
    await expect(page.locator('.preview-meta')).toContainText('A4縦');
    assert.ok(await page.locator('.fixed-columns').evaluateAll(bodies=>bodies.every(body=>body.children.length===1)));
    const assertAnswerBadgeAlignment=async()=>{
      const offsets=await page.locator('.answer-badge').evaluateAll(elements=>elements.map(badge=>{
        const text=document.createRange();
        text.selectNodeContents(badge.parentNode.querySelector('.sheet-edit-title'));
        const title=text.getBoundingClientRect(), box=badge.getBoundingClientRect(), sheet=badge.closest('.sheet');
        const scale=sheet.getBoundingClientRect().width/sheet.offsetWidth;
        return ((box.top+box.bottom)-(title.top+title.bottom))/2/scale;
      }));
      assert.ok(offsets.length>0 && offsets.every(offset=>Math.abs(offset)<=1.5),JSON.stringify(offsets));
    };
    await assertAnswerBadgeAlignment();
    const readPadding=()=>page.locator('.fixed-question').first().evaluate(e=>parseFloat(getComputedStyle(e).paddingTop));
    const compactPadding=await readPadding();
    if (!real.length) {
      const questionColumns = page.locator('.fixed-column').filter({has:page.locator('.fixed-question')});
      assert.ok(await questionColumns.count()>1, 'one section must span more than one A4 question page');
      await expect(questionColumns.nth(1).locator('.fixed-section-title')).toHaveCount(0);
    }
    if(width===1280) {
      const count=await page.locator('.sheet-frame').count();
      const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:paperOut && paperOut+'/text-a4.pdf'})).toString('latin1');
      assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,count);
      assert.match(pdf,/\/MediaBox \[0 0 59[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      for (const test of real.filter(x=>x.test!=='01'&&x.test!=='09')) {
        await chooseOne(test.test);
        await verify(test.test,true);
      }
    }
    await answer.uncheck();
    await verify((await chosen())[0],false);
    const late=page.waitForRequest(r=>r.url().endsWith('/text/09'));
    await chooseOne('09');
    await late;
    await expect(print).toBeDisabled();
    await chooseOne('10');
    await verify('10',false);
    hold09=false; unblock09();
    await paper.selectOption('A3');
    await verify('10',false);
    await expect(page.locator('.sheet:not(.sheet-a3.sheet-landscape)')).toHaveCount(0);
    await expect(page.locator('.preview-meta')).toContainText('A3横');
    assert.ok(await page.locator('.fixed-columns').evaluateAll(bodies=>bodies.every(body=>body.children.length===2)));
    assert.ok(await readPadding() > compactPadding + 1, 'Grammar II A3 has taller rows than A4');
    await print.click();
    assert.deepEqual(await page.evaluate(()=>window.printed),ids('10'));
    assert.doesNotMatch(await page.evaluate(()=>window.printedSheet),new RegExp(hiddenAttribution));
    await expect(page.locator('.fixed-section-title strong').filter({hasText:'続き'})).toHaveCount(0);
    await page.emulateMedia({media:'print'});
    await expect(page.locator('#preview')).not.toContainText(hiddenAttribution);
    await expect(page.locator('.print-form:visible')).toHaveCount(0);
    await expect(page.locator('.works-header')).toBeHidden();
    if(width===1280) {
      const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:paperOut && paperOut+'/text-a3.pdf'})).toString('latin1');
      assert.match(pdf,/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
    }
    await page.emulateMedia({media:'screen'});
    await page.reload();
    await expect(mode).toHaveAttribute('aria-pressed','true');
    assert.deepEqual(await chosen(),['10']);
    await expect(paper).toHaveValue('A3');
    await expect(answer).not.toBeChecked();
    await verify('10',false);
    await answer.check();
    await box('01').check();
    await expect(print).toBeEnabled();
    const titles=page.locator('.sheet-edit-title'), subtitles=page.locator('.sheet-title p');
    const originalSubtitles=await subtitles.allTextContents();
    await titles.last().press('Enter');
    const batchDialog=page.getByRole('dialog',{name:'印刷文字を編集'});
    await expect(batchDialog).toContainText('この教材の全ての回・単元・範囲に適用します。');
    await batchDialog.getByLabel('テスト名',{exact:true}).fill('固定文法タイトル');
    await batchDialog.getByLabel('生徒名',{exact:true}).fill('固定文法の生徒');
    await batchDialog.getByRole('button',{name:'適用',exact:true}).click();
    await expect(titles).toHaveText(Array(originalSubtitles.length).fill('固定文法タイトル'));
    await expect(subtitles).toHaveText(originalSubtitles);
    const nameCount=async()=>page.locator('.sheet-frame').evaluateAll(frames=>frames.map(frame=>{
      const field=frame.querySelector('.sheet-head :is(.sheet-compact-name,.sf-name > b)');
      const value=field?.firstElementChild;
      if (!field || !value) return {text:null,fits:false};
      const a=field.getBoundingClientRect(), b=value.getBoundingClientRect();
      return {text:value.textContent?.replace(/^氏名：/,''),fits:b.left>=a.left-1&&b.right<=a.right+1&&b.top>=a.top-1&&b.bottom<=a.bottom+1};
    }));
    assert.deepEqual(await nameCount(),Array(originalSubtitles.length).fill({text:'固定文法の生徒',fits:true}));
    await assertAnswerBadgeAlignment();
    await print.click();
    assert.match(await page.evaluate(()=>window.printedSheet),/氏名：固定文法の生徒/);
    if (width===1280) {
      await page.emulateMedia({media:'print'});
      await assertAnswerBadgeAlignment();
      const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:paperOut && paperOut+'/text-a3-batch.pdf'})).toString('latin1');
      assert.deepEqual(await nameCount(),Array(originalSubtitles.length).fill({text:'固定文法の生徒',fits:true}));
      await page.emulateMedia({media:'screen'});
      assert.match(pdf,/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
      assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,originalSubtitles.length);
    }
    await page.reload();
    await expect(titles).toHaveText(Array(originalSubtitles.length).fill('固定文法タイトル'));
    await chooseOne('02');  // Unselected when the shared heading was saved.
    await expect(subtitles.first()).toHaveText('基礎編 Test 02');
    await expect(titles.first()).toHaveText('固定文法タイトル');
    await expect(page.locator('.sf-name > b').first()).toHaveText('固定文法の生徒');
    await titles.first().press('Enter');
    await batchDialog.getByRole('button',{name:'既定に戻す',exact:true}).click();
    await expect(titles.first()).toHaveText('ランダム総点検');
    await expect(page.locator('.sheet-compact-name')).toHaveCount(0);
    await chooseOne('10');
    await answer.uncheck();
    // Same test number, different source: verify no cached basic test can replace advanced.
    await seriesSelect.selectOption(advancedKey);
    await chooseOne('10');
    await verify('10',false,advancedKey);
    await expect(page.locator('.sheet-title p').first()).toHaveText('難関大編 Test 10');
    assert.ok(seen.some(([series,no])=>series===advancedKey&&no==='10'));
    await chooseOne('01');
    await answer.check();
    await verify('01',true,advancedKey);
    if (!advancedReal.length) {
      const fixed=page.locator('.fixed-question');
      await expect(fixed.nth(0).locator('.g-choices span')).toHaveText(['① One','② Two','③ Three','④ Four','⑤ Five']);
      await expect(fixed.nth(1).locator('.u-no')).toHaveText(['①','②','③','④','⑤','⑥']);
      await expect(fixed.nth(2).locator('.g-words')).toContainText('extraA ／ extraB');
      await expect(fixed.nth(2).locator('.g-blank')).toHaveCount(3);
      await expect(fixed.nth(3).locator('.g-blank')).toHaveCount(2);
      await expect(fixed.nth(3)).toContainText('④ four');
      await expect(fixed.nth(3)).toContainText('④ pink');
      assert.equal(await page.locator('.g-answer').nth(3).textContent(),'(a) ① one\n(b) ④ pink');
      assert.equal(await page.locator('.g-answer').nth(3).evaluate(e=>getComputedStyle(e).whiteSpace),'pre-wrap');
    }
    await print.click();
    assert.deepEqual(await page.evaluate(()=>window.printed),ids('01',advancedKey));
    await page.reload();
    await expect(seriesSelect).toHaveValue(advancedKey);
    assert.deepEqual(await chosen(),['01']);
    await expect(paper).toHaveValue('A3');
    await expect(answer).toBeChecked();
    await verify('01',true,advancedKey);
    if (width === 1280 && advancedReal.length) {
      await paper.selectOption('A4');
      for (const test of advancedReal) {
        await chooseOne(test.test);
        await verify(test.test,true,advancedKey);
      }
      await chooseOne('01');
    }
    for (const series of Object.keys(finals)) {
      await seriesSelect.selectOption(series);
      await verify('01',true,series);
      if (!finals[series].length) {
        const preview=page.locator('#preview');
        await expect(preview.locator('.fixed-section-context')).toHaveCount(1);
        await expect(preview.locator('.fixed-section-context')).toContainText('<i>Keep</i>');
        await expect(preview.locator('.fixed-section-context i')).toHaveCount(0);
        await expect(preview.locator('.fixed-shared-options span')).toHaveText(['① a','② b']);
        await expect(preview.locator('.fixed-numbered-blank')).toHaveText(['[451]']);
        await expect(preview.locator('.fixed-question').last().locator('.g-line')).toHaveCount(1);
        await expect(preview.locator('.fixed-question u')).toHaveText(['two words','one','error']);
        await expect(preview.locator('.fixed-question .u-no')).toHaveText(['②','④']);
      } else if (width===1280) {
        await paper.selectOption('A4');
        for (const bundle of finals[series]) {
          await chooseOne(bundle.test);
          await verify(bundle.test,true,series);
          if (paperOut) {
            await page.emulateMedia({media:'print'});
            const count=await page.locator('.sheet-frame').count();
            const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:`${paperOut}/${series}-${bundle.test}.pdf`})).toString('latin1');
            assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,count);
            await page.emulateMedia({media:'screen'});
          }
        }
        await chooseOne('01');
      }
    }
    for (const [series] of J_GRAMMAR_SERIES) {
      await seriesSelect.selectOption(series);
      await expect(page.locator('#grammar2-test-label')).toHaveText('単元');
      await expect(entries).toHaveText([...J_GRAMMAR_UNITS.values()]);
      await verify('01',true,series);
      await expect(page.locator('.sheet-title').first()).toContainText('01 文型');
      if (series === 'j-grammar-a') {
        const verifyWriting = async (no, selectedPaper) => {
          await verify(no,true,series);
          const qs = sample(no,series).sections.flatMap(section=>section.questions);
          const blankRe = /[（(](?:[ \t　]*|[ \t　]+[a-zA-Z][ \t　]*|[a-zA-Z][ \t　]+)[）)]/g;
          const written = qs.flatMap(q=>q.kind==='fill'?[...q.stem.matchAll(blankRe)]:[]);
          const expectedOrders = qs.filter(q=>q.kind==='order').length;
          await expect(page.locator('.j-a-writing-space')).toHaveCount(written.length);
          await expect(page.getByRole('img',{name:'整序の解答欄'})).toHaveCount(expectedOrders);
          assert.ok(await page.locator('.j-a-writing-space').evaluateAll(es=>es.every(e=>e.offsetWidth>=90)));
          assert.ok(await page.locator('.j-a-order-line').evaluateAll(es=>es.every(e=>e.offsetHeight>=24)));
          await expect(page.locator('.g-answer-item .j-a-writing-space,.g-answer-item .j-a-order-line,.g-choice .j-a-writing-space')).toHaveCount(0);
          assert.ok(await page.locator('.fixed-question .g-content').evaluateAll(es=>es.every(e=>e.scrollWidth<=e.clientWidth+1)),no+' horizontal fit');
          if (width===1280 && (paperOut || no==='01')) {
            const count=await page.locator('.sheet-frame').count();
            await page.emulateMedia({media:'print'});
            assert.ok(await page.locator('.fixed-column').evaluateAll(es=>es.every(e=>e.scrollHeight<=e.clientHeight+1)),no+' '+selectedPaper+' printed vertical fit');
            const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:paperOut && `${paperOut}/${series}-${no}-${selectedPaper}.pdf`})).toString('latin1');
            await page.emulateMedia({media:'screen'});
            assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,count,no+' print page count');
          }
        };
        for (const selectedPaper of ['A4','A3']) {
          await paper.selectOption(selectedPaper);
          for (const each of (width===1280 ? jsamples[series]||[] : []).map(b=>b.test).concat('01').filter((x,i,a)=>a.indexOf(x)===i)) {
            await chooseOne(each);
            await verifyWriting(each,selectedPaper);
          }
        }
        await chooseOne('01');
        await verify('01',true,series);
        if (!jsamples[series]?.length) {
          const fill = page.locator('.fixed-question').nth(3);
          await expect(fill).toContainText('(a) Complete');
          await expect(fill).toContainText('(note)');
          await expect(fill.locator('.j-a-writing-space').nth(1)).toHaveText('b');
          await expect(fill.locator('.g-line')).toHaveCount(0);
          await expect(page.locator('.fixed-question').nth(4).locator('.j-a-inline-blank.is-wide')).toHaveCount(1);
          await expect(page.locator('.fixed-question').nth(5).locator('.g-question .works-markup-bank')).toHaveText('[ the / door / opened ]');
          await expect(page.locator('.fixed-question').nth(5).locator('.j-a-order-line .j-order-fixed')).toHaveText(['She','.']);
          const sentence = page.locator('.j-a-inline-blank.is-sentence .j-a-writing-space');
          await expect(sentence).toHaveCount(1);
          assert.ok(await sentence.evaluate(e=>e.offsetWidth>400));
          await expect(page.locator('.g-answer').nth(3)).toHaveText('① S / ② V / ③ M');
          await expect(page.locator('.g-answer').nth(4)).toHaveText('第1文型 / 彼は今、会社にいる。');
        }
      } else {
        await expect(page.locator('.j-a-writing-space,.j-a-order-line')).toHaveCount(0);
      }
      if (!jsamples[series]?.length) {
        await expect(page.locator('.fixed-shared-options span')).toHaveText(['a. foo','b. bar']);
        assert.equal(await page.locator('.fixed-shared-options').evaluate(e=>e.previousElementSibling.querySelector('.g-no').textContent),'1');
        await expect(page.locator('.fixed-question .u-no')).toHaveText(['(a)','(b)']);
        const combinations = series === 'j-grammar-b';
        const firstExplanation=page.locator('.g-expl').first();
        assert.equal(await firstExplanation.textContent(),combinations
          ? '「合成例です。」　根拠。\n追加説明。'
          : '「合成例です。」\n根拠。\n追加説明。');

        await expect(page.locator('.g-answer').nth(2)).toHaveText('(a)・(c) one and three');
        await expect(page.locator('.g-choices.is-combination')).toHaveCount(combinations ? 1 : 0);
        if (combinations) {
          const combined = page.locator('.fixed-question').last();
          await expect(combined.locator('.g-choices span')).toHaveText([
            '① a / x', '② a / y', '③ a / z', '④ b / x', '⑤ b / y', '⑥ b / z', '⑦ c / x', '⑧ c / y', '⑨ c / z',
          ]);
          await expect(combined.locator('.g-box')).toHaveCount(1);
          await expect(combined.locator('.g-question')).not.toContainText('a / b / c');
          await expect(page.locator('.g-answer').last()).toHaveText('⑥ b / z');
          const layout=page.getByRole('combobox',{name:'B問題の選択形式'});
          await expect(layout).toHaveValue('combined');
          await layout.selectOption('original');
          await expect(page.locator('.g-choices.is-combination')).toHaveCount(0);
          await expect(page.locator('.fixed-question').last().locator('.g-question')).toHaveText('Use (a / b / c) and (x / y / z).');
          await expect(page.locator('.fixed-question').last().locator('.g-line,.g-box')).toHaveCount(0);
          await expect(page.locator('.g-answer').last()).toHaveText('b; z');
          await page.reload();
          await expect(layout).toHaveValue('original');
          await verify('01',true,series);
          await expect(page.locator('.g-choices.is-combination')).toHaveCount(0);
          if (width===1280 && paperOut) {
            for (const size of ['A4','A3']) {
              await paper.selectOption(size);
              await verify('01',true,series);
              await page.emulateMedia({media:'print'});
              const pages=await page.locator('.sheet-frame').count();
              const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:`${paperOut}/j-grammar-b-original-${size}.pdf`})).toString('latin1');
              await page.emulateMedia({media:'screen'});
              assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,pages);
            }
          }
          await layout.selectOption('combined');
          await expect(page.locator('.g-answer').last()).toHaveText('⑥ b / z');
        }
      } else if(width===1280 && series!=='j-grammar-a') {
        for (const bundle of jsamples[series]) {
          await chooseOne(bundle.test);
          await verify(bundle.test,true,series);
          if (paperOut) {
            await page.emulateMedia({media:'print'});
            const count=await page.locator('.sheet-frame').count();
            const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:`${paperOut}/${series}-${bundle.test}.pdf`})).toString('latin1');
            assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,count);
            await page.emulateMedia({media:'screen'});
          }
        }
      }
      await chooseOne('17');
      await verify('17',true,series);
      await expect(page.locator('.sheet-title').first()).toContainText('17 前置詞');
      if(!jsamples[series]?.length && series==="j-grammar-a"){
        const preRow=page.locator('.fixed-question').filter({has:page.locator('.g-no[data-source-label="605"]')});
        await expect(preRow.locator('.j-correction-response .works-markup-blank')).toHaveCount(1);
        await expect(preRow.locator('.g-line')).toHaveCount(0);
        await expect(preRow.locator('.g-question u')).toHaveText('sample');
      }
      if (!jsamples[series]?.length) {
        const extraRoles=series==='j-grammar-a'?3:0;
        const extraMatching=series==='j-grammar-b'?2:0;
        const extraFive=series==='j-grammar-c'?3:0;
        const extraGeneric=series==='j-grammar-b'?6:0;
        const extra=extraRoles+extraMatching+extraFive+extraGeneric;
        const last=page.locator('.fixed-question').nth((await page.locator('.fixed-question').count())-1-extra);
        const firstNew=page.locator('.fixed-question').nth((await page.locator('.fixed-question').count())-5-extra);
        await expect(page.locator('.j-source-section-number').filter({hasText:/^7$/}).first()).toHaveText('7');
        if(series!=='j-grammar-c') await expect(page.locator('.j-source-section-number').first()).toHaveText('1');
        await expect(page.locator('.works-markup-underlined > u')).toHaveText('Write');
        await expect(page.locator('.works-markup-underlined-label')).toHaveText('(ａ)');
        await expect(page.locator('.works-markup-blank-entry.is-hint')).toHaveText('b');
        await expect(page.locator('.works-markup-blank.is-ref')).toHaveCount(1);
        await expect(page.locator('.works-markup-blank.mode-underline.size-full')).toHaveCount(1);
        await expect(page.locator('.fixed-question .j-order-line .j-order-fixed').filter({hasText:'yesterday.'})).toHaveCount(1);
        await expect(last.locator('.j-source-choices')).toHaveClass(/j-cols-1/);
        if(series!=='j-grammar-c') {
          await expect(firstNew.locator('.works-markup-bank')).toHaveText('( one / two )');
          await expect(firstNew.locator('.g-choices,.g-box')).toHaveCount(0);
          await expect(page.locator('.g-answer').nth((await page.locator('.g-answer').count())-5-extra)).toHaveText('two');
        } else {
          await expect(firstNew.locator('.g-choices')).toHaveCount(1);
          await expect(last.locator('.g-choices > span')).toHaveText(['a. A long synthetic sentence with many different words that should occupy a line.','b. Second option.','c. Third option.','d. Fourth option.']);
        }
        if (extraRoles) {
          const roleRow=page.locator('.fixed-question').filter({has:page.locator('.j-role-responses')});
          await expect(roleRow.locator('.j-role-response')).toHaveText(['①( )','②( )','③( )']);
          await expect(roleRow.locator('.g-line')).toHaveCount(0);
          await expect(page.locator('.g-answer').nth((await page.locator('.g-answer').count())-3)).toHaveText('① S / ② V / ③ M');
          const pattern=page.locator('.fixed-question').filter({has:page.locator('.j-pattern-translation-response')});
          await expect(pattern).toHaveCount(1);
          await expect(pattern.locator('.j-pattern-response')).toHaveText('第 ( ) 文型');
          await expect(pattern.locator('.j-translation-response')).toHaveText('「 」');
          await expect(pattern.locator('.g-line')).toHaveCount(0);
          await expect(page.locator('.fixed-question').last().locator('.j-source-response')).toHaveText('( )');
          await expect(page.locator('.fixed-question').last().locator('.g-line')).toHaveCount(0);
          await expect(page.locator('.g-answer').last()).toHaveText('C');
        } else await expect(page.locator('.j-role-responses')).toHaveCount(0);
        if(extraMatching) {
          const matchingRows=page.locator('.fixed-question').filter({has:page.locator('.j-source-response')});
          await expect(matchingRows).toHaveCount(2);
          await expect(matchingRows.locator('.g-no')).toHaveText(['1','2']);
          await expect(matchingRows.locator('.g-no').first()).toHaveAttribute('data-source-label','01');
          await expect(matchingRows.locator('.g-line')).toHaveCount(0);
          await expect(page.locator('.fixed-shared-options').filter({hasText:'another example'}).locator('span')).toHaveText(['a. one example','b. another example']);
        }
        if(extraGeneric) {
          const row=label=>page.locator('.fixed-question').filter({has:page.locator(`.g-no[data-source-label="${label}"]`)});
          const answerRow=label=>page.locator('.fixed-column .g-answer-item').filter({has:page.locator(`.g-no[data-source-label="${label}"]`)});
          await expect(row('201').locator('.works-markup-bank')).toHaveText('( reads / read )');
          await expect(row('201').locator('.g-choices,.g-box')).toHaveCount(0);
          await expect(answerRow('201').locator('.g-answer')).toHaveText('reads');
          await expect(answerRow('201').locator('.g-answer u')).toHaveText('reads');
          await expect(answerRow('201').locator('.g-expl u')).toHaveText(['present form','note']);
          await expect(answerRow('201').locator('.g-expl .u-no')).toHaveText('(a)');
          await expect(answerRow('201').locator('.g-expl')).toContainText('( )');
          await expect(answerRow('201').locator('.g-expl .g-blank')).toHaveCount(0);
          for(const label of ['202','203','204','205']) {
            await expect(row(label).locator('.g-choices')).toHaveCount(1);
            await expect(row(label).locator('.works-markup-bank')).toHaveCount(0);
          }
          await expect(answerRow('202').locator('.g-answer')).toHaveText('② b');
          await expect(answerRow('204').locator('.g-answer')).toHaveText('(a) reads');
          await expect(answerRow('205').locator('.g-answer')).toHaveText('② read');
          await expect(row('206').locator('.works-markup-bank')).toHaveText('( yes / no / maybe )');
          await expect(row('206').locator('.g-choices')).toHaveCount(0);
          await expect(answerRow('206').locator('.g-answer')).toHaveText('maybe');
        }
        if(extraFive) {
          const slotRow=page.locator('.fixed-question').filter({has:page.locator('.g-no[data-source-label="21"]')});
          await expect(slotRow.locator('.g-blank')).toHaveCount(2);
          await expect(slotRow.locator('.works-markup-bank')).toHaveText('[ one / two ]');
          await expect(slotRow.locator('.j-order-line')).toHaveCount(0);
          await expect(page.locator('.fixed-question .j-order-line').first()).toBeVisible();
          await expect(page.locator('.fixed-question').last().locator('.g-no')).toHaveText('22-A');
          await expect(page.locator('.fixed-question').last().locator('.g-choices')).toHaveClass(/j-cols-3/);
          await expect(page.locator('.fixed-question').last().locator('.g-choices > span')).toHaveText(['a. one','b. two','c. three','d. four','e. five']);
          await expect(page.locator('.fixed-shared-options').last()).toHaveClass(/j-cols-3/);
          await expect(page.locator('.fixed-shared-options').last().locator('span')).toHaveText(['a. one','b. two','c. three','d. four','e. five']);
          await expect(page.locator('.g-answer').last()).toHaveText('(e) five');
          await expect(page.locator('.g-answer').last().locator('u')).toHaveText('five');
        }
        assert.ok(await page.locator('.fixed-question').evaluateAll(rows=>rows.every(e=>getComputedStyle(e).borderBottomStyle==='none')));
        if(width===1280&&paperOut) {
          for(const size of ['A4','A3']) {
            await paper.selectOption(size);
            await verify('17',true,series);
            await page.emulateMedia({media:'print'});
            const count=await page.locator('.sheet-frame').count();
            const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:`${paperOut}/${series}-markup-${size}.pdf`})).toString('latin1');
            await page.emulateMedia({media:'screen'});
            assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,count);
          }
        }
      }
      if (!jsamples[series]?.length && series!=="j-grammar-c") {
        await chooseOne('02');
        await verify('02',true,series);
        const single=page.locator('.fixed-question').filter({has:page.locator('.g-no[data-source-label="601"]')});
        const unchanged=page.locator('.fixed-question').filter({has:page.locator('.g-no[data-source-label="603"]')});
        await expect(single.locator('.j-correction-response .works-markup-blank.size-wide')).toHaveCount(1);
        await expect(single.locator('.g-line')).toHaveCount(0);
        await expect(unchanged.locator('.g-line')).toContainText('訂正');
        if(series==="j-grammar-a") {
          const triple=page.locator('.fixed-question').filter({has:page.locator('.g-no[data-source-label="602"]')});
          await expect(triple.locator('.j-correction-response.is-multiple .works-markup-blank')).toHaveCount(3);
          await expect(triple.locator('.j-correction-response-item')).toHaveText(['(a)( )','(b)( )','(c)( )']);
          await expect(triple.locator('.g-line')).toHaveCount(0);
          await expect(page.locator('.g-answer-item').filter({has:page.locator('.g-no[data-source-label="602"]')}).locator('.g-answer')).toHaveText('a. first / b. second / c. third');
        }
        if(width===1280&&paperOut) {
          for(const size of ['A4','A3']) {
            await paper.selectOption(size);
            await verify('02',true,series);
            assert.ok(await single.locator('.j-correction-response').evaluate(el=>el.getBoundingClientRect().right<=el.closest('.g-content').getBoundingClientRect().right+1));
            await page.emulateMedia({media:'print'});
            const pages=await page.locator('.sheet-frame').count();
            const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:paperOut+'/'+series+'-correction-'+size+'.pdf'})).toString('latin1');
            await page.emulateMedia({media:'screen'});
            assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,pages);
          }
        }
      }
      if (!jsamples[series]?.length && series==="j-grammar-a") {
        await chooseOne('07');
        await verify('07',true,series);
        const changeRow=page.locator('.fixed-question').filter({has:page.locator('.g-no[data-source-label="604"]')});
        await expect(changeRow.locator('.j-correction-response .works-markup-blank')).toHaveCount(1);
        await expect(changeRow.locator('.g-line')).toHaveCount(0);
        await expect(changeRow.locator('.g-question')).toContainText('(sample)');
        await expect(page.locator('.g-answer-item').filter({has:page.locator('.g-no[data-source-label="604"]')}).locator('.g-answer')).toHaveText('sampled');
      }
      await chooseOne('01');
    }
    await seriesSelect.selectOption(GRAMMAR_1000_KEY);
    await expect(page.locator('#grammar2-test-label')).toHaveText('単元');
    await expect(entries).toHaveText([...GRAMMAR_1000_UNITS.values()]);
    await verify('01',true,GRAMMAR_1000_KEY);
    await chooseOne('20');
    await verify('20',true,GRAMMAR_1000_KEY);
    await expect(page.locator('.sheet-title').first()).toContainText('Unit 20');
    if (!oneThousand.length) {
      await expect(page.locator('.fixed-shared-options span')).toHaveText(['① one','② two']);
      await expect(page.locator('.fixed-question .g-no')).toHaveText(['999','1000']);
      await expect(page.locator('.fixed-numbered-blank')).toHaveText(['[999]','[1000]']);
      for (const size of ['A4','A3']) {
        await paper.selectOption(size);
        await verify('20',true,GRAMMAR_1000_KEY);
        await expect(page.locator('.fixed-question-type')).toHaveText(['A']);
        await expect(page.locator('.g-answer-item .fixed-question-type')).toHaveCount(0);
        const box=page.locator('.fixed-question-type');
        assert.equal(await box.evaluate(el=>getComputedStyle(el).borderTopStyle),'solid');
        await expect(page.locator('.fixed-question .g-question u')).toHaveText(['one','two']);
        await expect(page.locator('.fixed-question .g-question .u-no')).toHaveText(['(b)']);
        assert.deepEqual(await page.locator('.g-initial-blank').allTextContents(), ['( A　)','( c　)']);
        await expect(page.locator('.fixed-question .g-question').first()).toContainText('a(n)');
        await expect(page.locator('.fixed-question .g-question').last()).toContainText('(B)');
        await expect(page.locator('.fixed-question .g-question').first()).not.toContainText('__');
      }
      await paper.selectOption('A4');
    } else if (width===1280) {
      for (const bundle of oneThousand) {
        await chooseOne(bundle.test);
        await verify(bundle.test,true,GRAMMAR_1000_KEY);
        if(paperOut) {
          await page.emulateMedia({media:'print'});
          const sheetCount=await page.locator('.sheet-frame').count();
          const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path:`${paperOut}/grammar-1000-${bundle.test}.pdf`})).toString('latin1');
          assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,sheetCount);
          await page.emulateMedia({media:'screen'});
        }
      }
    }
    await seriesSelect.selectOption(basicKey);
    await expect(entries).toHaveCount(10);
    assert.deepEqual(await chosen(),['10']);
    await chooseOne('03');
    await box('01').check();
    await expect(print).toBeEnabled();
    const both=[...ids('01',basicKey),...ids('03',basicKey)];
    await expect(numbers).toHaveText(both);
    await expect(page.locator('.fixed-column .g-answer-item .g-no')).toHaveText(both);
    await expect(page.locator('.preview-meta')).toContainText('2セット');
    await page.reload();
    await expect(entries).toHaveCount(10);
    assert.deepEqual(await chosen(),['01','03']);
    await expect(numbers).toHaveText(both);
    await box('01').uncheck();
    await box('03').uncheck();
    await expect(print).toBeDisabled();
    await expect(page.locator('#preview')).toContainText('1つ以上');
    await chooseOne('01');
    await verify('01',true);
    fail08=true;
    await box('08').check();
    await expect(page.locator('#action-error')).toHaveText('Test 08：問題データが未登録です。');
    await expect(print).toBeDisabled();
    await expect(numbers).toHaveCount(0);
    assert.deepEqual(errors,[]);
    if(width===1280 && !jsamples['j-grammar-b']?.length) {
      const legacyJob='WTEST1:G2:J-GRAMMAR-B:01:A4P:S:1:A4P:BW:-';
      // An old QR has no B-layout field and must still render the combined
      // exercise even if the same browser previously selected original.
      await page.goto(f.base+'/print/?qr=1#job='+encodeURIComponent(legacyJob));
      await expect(page.locator('.g-choices.is-combination')).toHaveCount(1);
      await expect(page.locator('.g-answer').last()).toHaveText('⑥ b / z');
      await expect(page.locator('[data-j-b-layout]')).toBeHidden();
      await expect(page.locator('body')).toHaveAttribute('data-works-qr-ready','true');
      assert.deepEqual(errors,[]);
    }
    await page.close();
  }
} finally {
  await browser.close();
  await f.close();
}
