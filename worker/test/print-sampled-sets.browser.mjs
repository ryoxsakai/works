import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createFixture } from "./next-lesson-fixture.mjs";

const fixture = await createFixture();
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE });
  const width = Number(process.env.TEST_VIEWPORT_WIDTH || 1280);
  const resident = width <= 730;
  const context = await browser.newContext({viewport:{width,height:900}, hasTouch:resident, reducedMotion:"reduce"});
  await context.addInitScript(() => {
    localStorage.setItem("works_session_token", "qa");
    window.print = () => {};
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const wordPool = [...Array.from({length:100},(_,i)=>i+1), ...Array.from({length:15},(_,i)=>i+201)].map(no=>({
    no, sub_no:0, kind:"word", headword:`英語-${no}`, meaning:`意味-${no}`,
  }));
  const units = [{id:9,name:"先の単元",question_count:4},{id:5,name:"後の単元",question_count:2},{id:11,name:"空の単元",question_count:0}];
  const grammarPool = units.flatMap(({id,name,question_count})=>Array.from({length:question_count},(_,i)=>({
    id:id*100+i,unit_id:id,unit_name:name,no:i+1,type:"choice",
    question:`問題-${id}-${i+1} ( )`,choices:[`解答-${id}-${i+1}`,"誤答"],answer:"1",explanation:"解説",
  })));
  await page.route("**/*",async route=>{
    const url = new URL(route.request().url());
    if (url.origin!==fixture.base) return route.abort();
    if (url.pathname==="/shared/auth.js") return route.fulfill({contentType:"text/javascript",body:`
      export const getSessionToken=()=>'qa';
      export const signIn=()=>{};
      export const signOutUser=async()=>{};
      export const getGoogleAccessToken=async()=> 'qa';
      export const isStandaloneHomeScreenApp=()=>false;
      export const watchAuth=({onSignedIn})=>onSignedIn({email:'teacher@example.invalid',picture:''});
    `});
    if (url.pathname==="/api/print/word-books") return route.fulfill({json:[{id:1,name:"単語例",min_no:1,max_no:300},{id:2,name:"Unit付き教材",min_no:1,max_no:240,units:[{section_no:1,first_no:1,last_no:120},{section_no:2,first_no:121,last_no:240}]}]});
    if (url.pathname==="/api/print/word-books/1/entries") {
      assert.equal(url.searchParams.get("target"),"head");
      const sections = url.searchParams.get("sections")?.split(",").map(Number);
      const from = Number(url.searchParams.get("from")), to = Number(url.searchParams.get("to"));
      return route.fulfill({json:wordPool.filter(row=>sections ? sections.includes(Math.ceil(row.no/100)) : row.no>=from&&row.no<=to).reverse()});
    }
    if (url.pathname==="/api/print/word-books/2/entries") {
      const sections = url.searchParams.get("sections")?.split(",").map(Number);
      const from = Number(url.searchParams.get("from")), to = Number(url.searchParams.get("to"));
      return route.fulfill({json:[1,100,120,121,200,240].filter(no=>sections ? sections.includes(Math.ceil(no/120)) : no>=from&&no<=to)
        .map(no=>({no,sub_no:0,kind:"word",headword:`英語-${no}`,meaning:`意味-${no}`}))});
    }
    if (url.pathname==="/api/print/grammar-books") return route.fulfill({json:[{id:1,name:"文法例",units}]});
    if (url.pathname==="/api/print/grammar-questions") {
      const ids = url.searchParams.get("unit_ids").split(",").map(Number);
      assert.deepEqual(ids,units.filter(u=>ids.includes(u.id)).map(u=>u.id));
      return route.fulfill({json:grammarPool.filter(q=>ids.includes(q.unit_id))});
    }
    return route.continue();
  });
  await page.goto(fixture.base+"/print/");
  const service = resident ? page.frameLocator("iframe:not([inert])") : page;
  const word = service.locator('[data-mode-panel="word1"]');
  const grammar = service.locator('[data-mode-panel="grammar1"]');
  const meta = service.locator("#preview-meta");
  const sheets = service.locator(".sheet-frame .sheet");
  const print = service.getByRole("button",{name:"印刷",exact:true});
  const wordRange = word.getByRole("button",{name:"範囲の単語を見る"});
  const list = service.getByRole("dialog",{name:"範囲の単語一覧"});
  const checkRange = async (numbers, rangeLabel) => {
    await wordRange.click();
    await expect(list).toBeVisible();
    await expect(list).toContainText(rangeLabel);
    const rows = list.locator("tbody tr");
    await expect(rows).toHaveCount(numbers.length);
    assert.deepEqual(await rows.evaluateAll(rows=>rows.map(row=>[...row.cells].map(cell=>cell.textContent))),
      numbers.map(no=>[String(no),`英語-${no}`,`意味-${no}`]));
    assert.equal(await list.evaluate(node=>node.scrollWidth <= node.clientWidth+1),true);
    await list.getByRole("button",{name:"閉じる"}).click();
    await expect(list).toBeHidden();
    await expect(wordRange).toBeFocused();
  };


  const printPdf = async ({pages, size}) => {
    if (resident) await print.click();
    const pdf = Buffer.from(await page.pdf({preferCSSPageSize:true})).toString("latin1");
    assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length, pages);
    assert.match(pdf,size);
  };
  const a4wide=/\/MediaBox \[0 0 84[0-9](?:\.\d+)? 59[0-9](?:\.\d+)?\]/;
  const a4tall=/\/MediaBox \[0 0 59[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/;
  const a3wide=/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/;
  const words = () => sheets.evaluateAll(list=>list.map(sheet=>({
    prompts:[...sheet.querySelectorAll(".wr-q")].map(x=>x.textContent),
    answers:[...sheet.querySelectorAll(".wr-a")].map(x=>x.textContent),
  })));
  const wordSet = () => word.getByRole("radio",{name:"セクションごとに1セット"});
  const grammarSet = () => grammar.getByRole("radio",{name:"単元ごとに1セット"});

  const setHeaderText = async (title, name) => {
    await sheets.nth(1).locator('.sheet-edit-title').press('Enter');
    const dialog=service.getByRole('dialog',{name:'印刷文字を編集'});
    await expect(dialog).toContainText('この教材の全ての回・単元・範囲に適用します。');
    await dialog.getByLabel('テスト名',{exact:true}).fill(title);
    await dialog.getByLabel('生徒名',{exact:true}).fill(name);
    await dialog.getByRole('button',{name:'適用',exact:true}).click();
    await expect(print).toBeEnabled();
    await expect(sheets.locator('.sheet-edit-title')).toHaveText(Array(4).fill(title));
    await expect(sheets.locator('.sf-name > b')).toHaveText([name,name]);
    await expect(sheets.locator('.sheet-compact-name')).toHaveText(Array(2).fill('氏名：'+name));
  };

  await expect(print).toBeEnabled();
  const wordColumnGeometry = () => sheets.evaluateAll(nodes => nodes.map(sheet => ({
    footer: sheet.querySelector(".sheet-footer").offsetTop,
    columns: [...sheet.querySelectorAll(".word-col")].map(col => ({
      numbers: [...col.querySelectorAll(".wr-no")].map(no => Number(no.textContent)),
      bottom: col.lastElementChild.offsetTop + col.lastElementChild.offsetHeight,
      height: col.firstElementChild.offsetHeight,
      bottomLine: getComputedStyle(col.lastElementChild).borderBottomColor,
    })),
  })));
  const numericLayout = counts => {
    let n = 0;
    return counts.map(count => Array.from({length:count}, () => ++n));
  };
  const baseline = await wordColumnGeometry();
  for (const sheet of baseline) assert.deepEqual(sheet.columns.map(col => col.numbers), numericLayout([25,25]));
  for (const [count, counts] of [[40,[20,20]],[41,[21,20]]]) {
    await word.locator('[name="count"]').fill(String(count));
    await expect(meta).toHaveText("A4縦・" + count + "問（問題＋解答）");
    const current = await wordColumnGeometry();
    assert.equal(current.length, 2);
    for (const [index, sheet] of current.entries()) {
      assert.deepEqual(sheet.columns.map(col => col.numbers), numericLayout(counts));
      assert.equal(sheet.footer, baseline[index].footer);
      for (const [column, col] of sheet.columns.entries()) {
        assert.ok(Math.abs(col.bottom - baseline[index].columns[column].bottom) <= 1);
        assert.ok(col.height > baseline[index].columns[column].height);
        assert.equal(col.bottomLine, baseline[index].columns[column].bottomLine);
      }
    }
    if (count === 40) await printPdf({pages:2,size:a4tall});
  }
  await word.locator('[name="count"]').fill("50");
  await expect(meta).toHaveText("A4縦・50問（問題＋解答）");
  await expect(wordSet()).toBeHidden();
  await word.getByRole("radio",{name:"セクション選択"}).check();
  await expect(meta).toHaveText("A4縦・50問（問題＋解答）");
  await expect(sheets).toHaveCount(2);
  await word.getByRole("radio",{name:"ランダム"}).check();
  await wordSet().check();
  await expect(meta).toHaveText("A4縦・2セット・計65問（問題＋解答）");
  await expect(sheets.locator(".sheet-title p")).toHaveText([
    "Section 01　スペル出題　50問", "Section 03　スペル出題　15問",
    "Section 01　スペル出題　50問", "Section 03　スペル出題　15問",
  ]);
  await expect(word.locator(".form-summary")).toContainText("Section 02 0問（対象なし・印刷なし）");
  await expect(word.locator(".form-summary")).toContainText("Section 03 15問（全件）");
  const wordPages=await words();
  assert.equal(wordPages[0].prompts.length,50);
  assert.equal(wordPages[1].prompts.length,15);
  for (let i=0;i<2;i++) {
    assert.deepEqual(wordPages[i].prompts,wordPages[i+2].prompts);
    assert.deepEqual(wordPages[i+2].answers,wordPages[i].prompts.map(x=>x.replace("意味","英語")));
    assert.equal(new Set(wordPages[i].prompts).size,wordPages[i].prompts.length);
    assert.ok(wordPages[i].prompts.every(x=>i===0 ? Number(x.split("-")[1])<=100 : Number(x.split("-")[1])>=201));
  }
  await checkRange(wordPool.map(row=>row.no),"115語");
  assert.deepEqual(await words(),wordPages);
  await word.locator('[name="outputOrder"]').selectOption('paired');
  await expect(meta).toContainText('1セットずつ');
  assert.deepEqual(await words(),[wordPages[0],wordPages[2],wordPages[1],wordPages[3]]);
  await word.locator('[name="outputOrder"]').selectOption('grouped');
  await expect(meta).not.toContainText('1セットずつ');
  assert.deepEqual(await words(),wordPages);
  const initial=wordPages[0].prompts;
  await word.getByRole("button",{name:"選び直す"}).click();
  await expect.poll(async()=> (await words())[0].prompts.join(",")).not.toBe(initial.join(","));
  await word.locator('[name="count"]').fill("60");
  await expect(meta).toHaveText("A4横・2セット・計75問（問題＋解答）");
  assert.equal(await service.locator(".sheet.sheet-landscape").count(),4);
  for (const i of [0, 2]) assert.deepEqual((await wordColumnGeometry())[i].columns.map(col => col.numbers), numericLayout([20,20,20]));
  await setHeaderText("単語Ⅰ一括", "サンプル生徒");
  await printPdf({pages:4,size:a4wide});
  await page.reload();
  await expect(wordSet()).toBeChecked();
  await expect(meta).toHaveText("A4横・2セット・計75問（問題＋解答）");
  await expect(sheets.locator(".sheet-edit-title")).toHaveText(Array(4).fill("単語Ⅰ一括"));
  await word.getByRole("radio",{name:"番号で範囲指定"}).check();
  await expect(wordSet()).toBeHidden();
  await word.locator('[name="from"]').fill("201");
  await word.locator('[name="to"]').fill("215");
  await expect(meta).toHaveText("A4縦・15問（問題＋解答）");
  await checkRange(Array.from({length:15},(_,i)=>201+i),"No.201〜215");
  await word.locator('[name="from"]').fill("216");
  await expect(wordRange).toBeDisabled();
  await expect(meta).toBeEmpty();
  await word.locator('[name="from"]').fill("201");
  await expect(wordRange).toBeEnabled();
  await expect(sheets.locator(".sheet-edit-title")).toHaveText(Array(2).fill("単語Ⅰ一括"));
  await expect(sheets.locator(".sf-name > b")).toHaveText("サンプル生徒");
  await expect(sheets.locator(".sheet-compact-name")).toHaveText("氏名：サンプル生徒");
  await expect(sheets).toHaveCount(2);

  await expect(word.locator('[name="book"] option').last()).toContainText("Unit付き教材");
  await word.locator('[name="book"]').selectOption("2");
  await word.getByRole("radio",{name:"Unit選択",exact:true}).check();
  await expect(word.getByRole("checkbox",{name:"Unit 01 No.1–120"})).toBeChecked();
  await expect(word.getByRole("checkbox",{name:"Unit 02 No.121–240"})).toBeChecked();
  await word.getByRole("radio",{name:"Unitごとに1セット"}).check();
  await expect(meta).toHaveText("A4縦・2セット・計6問（問題＋解答）");
  await checkRange([1,100,120,121,200,240],"Unit 01–02");
  const unitPages = await words();
  assert.deepEqual([...unitPages[0].prompts].sort(), ["意味-1","意味-100","意味-120"]);
  assert.deepEqual([...unitPages[1].prompts].sort(), ["意味-121","意味-200","意味-240"]);
  await word.getByRole("radio",{name:"番号で範囲指定"}).check();
  await word.locator('[name="from"]').fill("120");
  await word.locator('[name="to"]').fill("121");
  await expect(meta).toHaveText("A4縦・2問（問題＋解答）");
  await checkRange([120,121],"No.120〜121");
  await page.reload();
  await expect(word.locator('[name="book"]')).toHaveValue("2");
  await expect(word.locator('[name="from"]')).toHaveValue("120");
  await expect(word.locator('[name="to"]')).toHaveValue("121");

  await service.getByRole("button",{name:"文法Ⅰ",exact:true}).click();
  await expect(wordRange).toBeHidden();
  await grammar.locator('[name="count"]').fill("3");
  await expect(meta).toHaveText("A4縦・3題（問題＋解答）");
  await expect(sheets).toHaveCount(2);
  await grammar.getByRole("radio",{name:"ランダム"}).check();
  await grammarSet().check();
  await expect(meta).toHaveText("A4縦・2セット・計5題（問題＋解答）");
  await expect(sheets.locator(".sheet-title p")).toHaveText(["先の単元　3題","後の単元　2題","先の単元　3題","後の単元　2題"]);
  await expect(grammar.locator(".form-summary")).toContainText("後の単元 2題（全件）");
  await expect(grammar.locator(".form-summary")).toContainText("空の単元 0題（対象なし・印刷なし）");
  const question1=await sheets.nth(0).locator(".g-question").allTextContents();
  const question2=await sheets.nth(1).locator(".g-question").allTextContents();
  assert.equal(question1.length,3);
  assert.equal(question2.length,2);
  for (const [i,group] of [question1,question2].entries()) {
    const ids = group.map(s=>s.match(/問題-\d+-\d+/)[0].slice(3));
    const answers=await sheets.nth(i+2).locator(".g-answer").allTextContents();
    assert.deepEqual(answers.map(s=>s.match(/解答-\d+-\d+/)[0].slice(3)),ids);
  }
  const grammarPages = await sheets.evaluateAll(ss=>ss.map(sheet=>sheet.querySelector('.sheet-body').innerText));
  await grammar.locator('[name="outputOrder"]').selectOption('paired');
  await expect(meta).toContainText('1セットずつ');
  assert.deepEqual(await sheets.evaluateAll(ss=>ss.map(sheet=>sheet.querySelector('.sheet-body').innerText)),[grammarPages[0],grammarPages[2],grammarPages[1],grammarPages[3]]);
  await grammar.locator('[name="outputOrder"]').selectOption('grouped');
  await expect(meta).not.toContainText('1セットずつ');
  await setHeaderText("文法Ⅰ一括", "サンプル生徒");
  await printPdf({pages:4,size:a4tall});
  await grammar.locator('[name="paper"]').selectOption("A3");
  await expect(meta).toHaveText("A3横・2セット・計5題（問題＋解答）");
  await expect(sheets.locator(".sampled-grammar-columns")).toHaveCount(4);
  await expect(sheets.locator(".sheet-edit-title")).toHaveText(Array(4).fill("文法Ⅰ一括"));
  await printPdf({pages:4,size:a3wide});
  await page.reload();
  await expect(grammarSet()).toBeChecked();
  await expect(grammar.locator('[name="paper"]')).toHaveValue("A3");
  await expect(meta).toHaveText("A3横・2セット・計5題（問題＋解答）");
  await expect(sheets.locator(".sheet-edit-title")).toHaveText(Array(4).fill("文法Ⅰ一括"));
  await grammar.locator('[name="units"][value="9"]').uncheck();
  await expect(meta).toHaveText("A3横・1セット・計2題（問題＋解答）");
  await expect(sheets.locator(".sheet-edit-title")).toHaveText(Array(2).fill("文法Ⅰ一括"));
  await expect(sheets.locator(".sf-name > b")).toHaveText("サンプル生徒");
  assert.deepEqual(errors,[]);
  console.log(`${width}px: combined/separate sets, per-set shortages, orientation, printed order, numeric range and saved settings OK`);
} finally {
  await browser?.close();
  await fixture.close();
}
