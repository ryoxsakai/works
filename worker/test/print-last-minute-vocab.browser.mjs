import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createFixture } from "./next-lesson-fixture.mjs";
import { syntheticLastMinuteRound as round } from "./last-minute-vocab-fixture.mjs";

const fixture = await createFixture();
let browser;
try {
  browser = await chromium.launch({executablePath: process.env.BROWSER_EXECUTABLE});
  for (const width of [390,1280]) {
    const resident = width <= 730;
    const context = await browser.newContext({viewport:{width,height:920},hasTouch:resident,reducedMotion:"reduce"});
    await context.addInitScript(() => {
      localStorage.setItem("works_session_token","qa");
      window.print = () => {};
    });
    const page = await context.newPage(), errors=[], got=[];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const url=new URL(route.request().url());
      if (url.origin!==fixture.base) return route.abort();
      if (url.pathname==="/shared/auth.js") return route.fulfill({contentType:"text/javascript",body:`
        export const getSessionToken=()=>'qa';
        export const signIn=()=>{};
        export const signOutUser=async()=>{};
        export const getGoogleAccessToken=async()=> 'qa';
        export const isStandaloneHomeScreenApp=()=>false;
        export const watchAuth=({onSignedIn})=>onSignedIn({email:'teacher@example.invalid',picture:''});
      `});
      if (["/api/print/word-books","/api/print/grammar-books"].includes(url.pathname)) return route.fulfill({json:[]});
      const match=/^\/api\/print\/word2\/last-minute-vocab\/(\d{2})$/.exec(url.pathname);
      if (match) {
        got.push(match[1]);
        assert.equal(route.request().headers().authorization,"Bearer qa");
        const data=round(match[1]);
        if(match[1]==="20") for (const item of data.items.slice(16)) {
          item.third="[[T]] results made the synthetic case clearer.";
          item.senses=["模擬の試し","受ける試験","診断の検査"];
          item.thirdNote="第三の文の模擬訳。";
          item.note="重複を避けるため表示しない旧形式の模擬訳。";
          item.translations=["第一の文の模擬訳。","第二の文の模擬訳。",item.thirdNote];
        }
        return route.fulfill({json:data});
      }
      const fixed = /^\/api\/print\/word2\/(target-head|target-finish)\/(01|20)$/.exec(url.pathname);
      if (fixed) {
        const rows=Array.from({length:4},() => ({
          translation:"模擬訳",glosses:["短い語義","説明が長い語義を折り返すための模擬テキスト","中くらい","短め"],
        }));
        return route.fulfill({json:{
          book:fixed[1],range:fixed[2],
          ...(fixed[1] === "target-finish" ? {wordNumbers:Array.from({length:20}, (_, i) => i+301)} : {}),directions:["語義","文脈","頭文字","選択"],
          matching:Array(8).fill("sample"),meanings:Array(8).fill("意味"),
          context:Array.from({length:4},()=>["A","sample",".",true,false]),
          initial:Array(4).fill("A (s)."),choice:Array.from({length:4},()=>["A ( ).",["sample","faux","placeholder","synthetic"]]),
          keys:{matching:"abcdefgh",context:Array(4).fill("意味"),initial:Array(4).fill("sample"),choice:"abcd"},
          explanations:{contextJa:Array(4).fill("例文訳"),choiceJa:rows},
        }});
      }
      return route.continue();
    });
    await page.goto(fixture.base+"/print/");
    const service=resident?page.frameLocator("iframe:not([inert])"):page;
    await service.getByRole("button",{name:"単語Ⅱ",exact:true}).click();
    const form=service.locator('[data-mode-panel="word2"]');
    const book=form.getByRole("combobox",{name:"単語帳"});
    for (const [key,n] of [["target-head",19],["target-derived",19],["teppeki",10],["last-minute-vocab",20]]) {
      await book.selectOption(key);
      await expect(form.locator("[data-fixed-choices] input")).toHaveCount(n);
    }
    await form.getByRole("checkbox",{name:"第20回",exact:true}).check();
    await form.getByRole("checkbox",{name:"第1回",exact:true}).check();
    const sheets=service.locator(".sheet-frame .sheet");
    await expect(sheets).toHaveCount(4);
    await expect(sheets.locator(".w2-body[data-w2-spacing]")).toHaveCount(4);
    await expect(sheets.locator(".sheet-title p")).toHaveText(["第1回","第20回","第1回","第20回"]);
    await expect(sheets.locator(".sheet-title h1")).toHaveText(["医学部入試直前語彙テスト","医学部入試直前語彙テスト","医学部入試直前語彙テスト 解答","医学部入試直前語彙テスト 解答"]);
    await expect(sheets.first().locator(".sf-score")).toContainText("100");
    await expect(sheets.first().locator(".w2-section u")).toHaveCount(4);
    await expect(sheets.first().locator(".w2-lm-bank .w2-label")).toHaveText([..."ABCDEFGH"]);
    await expect(sheets.first().locator(".w2-lm-pair")).toHaveCount(4);
    await expect(sheets.first().locator(".w2-slots .w2-item")).toHaveCount(20);
    const hasPairedQuestionSpacing = (sheet) => sheet.evaluate(node => {
      const sections = [...node.querySelectorAll(".w2-questions > .w2-section")];
      if (sections.length !== 4) return false;
      const scale = node.getBoundingClientRect().width / node.offsetWidth;
      return sections.slice(0, 3).every((section, index) => {
        const grids = [...section.querySelectorAll(":scope > .w2-grid")];
        const gapAfter = sections[index + 1].getBoundingClientRect().top - section.getBoundingClientRect().bottom;
        return parseFloat(getComputedStyle(section).marginBlockEnd) > 0
          && grids.length > 0 && grids.every(grid => gapAfter > scale * parseFloat(getComputedStyle(grid).rowGap));
      });
    });
    assert.ok(await hasPairedQuestionSpacing(sheets.first()), "last-minute questions group their pairs tightly");
    assert.equal(await sheets.nth(2).locator(".w2-answers > .w2-section").first().evaluate(section =>
      getComputedStyle(section).marginBlockEnd), "0px", "solution spacing is unaffected");
    await expect(sheets.first()).not.toContainText("下線部の模擬解答");
    await expect(sheets.nth(0).locator(".w2-section h2").last()).toContainText("両方の英文");
    await expect(sheets.nth(1).locator(".w2-section h2").last()).toContainText("3つの英文");
    await expect(sheets.nth(1).locator(".w2-lm-pair").first().locator(".w2-text")).toHaveCount(3);
    await expect(sheets.nth(1).locator(".w2-lm-pair").first().locator(".w2-lm-blank").last()).toContainText("T");
    await expect(sheets.nth(1)).not.toContainText("模擬の試し");
    await expect(sheets.nth(2).locator(".w2-section strong")).toHaveCount(20);
    await expect(sheets.nth(3).locator(".w2-lm-sense")).toHaveCount(12);
    await expect(sheets.nth(3).locator(".w2-lm-senses").first().locator("b")).toHaveText(["①","②","③"]);
    const firstTranslations = sheets.nth(3).locator(".w2-lm-translations").first();
    await expect(firstTranslations.locator(".w2-lm-translation")).toHaveText([
      "①第一の文の模擬訳。","②第二の文の模擬訳。","③第三の文の模擬訳。",
    ]);
    await expect(sheets.nth(3).locator(".w2-lm-translation")).toHaveCount(12);
    await expect(sheets.nth(3)).not.toContainText("重複を避けるため");
    await expect(sheets.nth(2)).toContainText("let me know");
    assert.deepEqual([...new Set(got)].sort(),["01","20"]);
    assert.ok(await sheets.evaluateAll(nodes=>nodes.every(sheet => {
      const root=sheet.querySelector(".sheet-body").getBoundingClientRect();
      const last=sheet.querySelector(".sheet-body > :last-child").getBoundingClientRect();
      return last.bottom <= root.bottom+1;
    })), "all test sections stay in the printable area");
    if (resident) await service.getByRole("button",{name:"印刷",exact:true}).click();
    const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true})).toString("latin1");
    assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,4);
    assert.match(pdf,/\/MediaBox \[0 0 59[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
    await form.getByRole("checkbox",{name:"解答・解説をつける"}).uncheck();
    await expect(sheets).toHaveCount(2);
    await book.selectOption("target-head");
    await form.getByRole("checkbox",{name:"解答・解説をつける"}).check();
    await expect(sheets).toHaveCount(2);
    await expect(sheets.nth(1).locator(".w2-choice-gloss-label")).toHaveCount(16);
    assert.ok(await hasPairedQuestionSpacing(sheets.first()), "regular Word II follows the same question spacing");
    const rows=await sheets.nth(1).locator(".w2-choice-glosses").evaluateAll(nodes =>
      nodes.map(row=>[...row.querySelectorAll(".w2-choice-gloss-label")].map(x=>[x.textContent,x.getBoundingClientRect().left])));
    assert.ok(rows.every(row=>row.every(([label,left],i)=>label===`(${"abcd"[i]})` && Math.abs(left-rows[0][i][1])<=0.5)));
    assert.deepEqual(await book.locator("option").evaluateAll(options => options.map(option => option.value)),
      ["target-head", "target-derived", "target-finish", "teppeki", "last-minute-vocab"]);
    await expect(book.locator('option[value="target-finish"]')).toHaveText("英単語Target 1900 完成テスト");
    await expect(book.locator('option[value="teppeki"]')).toHaveText("鉄壁 確認テスト");
    await book.selectOption("target-finish");
    await expect(form.locator("[data-fixed-choices] input")).toHaveCount(20);
    await form.getByRole("checkbox",{name:"第20回",exact:true}).check();
    await form.getByRole("checkbox",{name:"第1回",exact:true}).uncheck();
    await expect(sheets).toHaveCount(2);
    await expect(sheets.locator(".sheet-title h1")).toHaveText(["英単語Target 1900 完成テスト","英単語Target 1900 完成テスト 解答"]);
    await expect(sheets.locator(".sheet-title p")).toHaveText(["第20回", "第20回"]);
    await expect(sheets.first().locator(".w2-word-number")).toHaveCount(0);
    await expect(sheets.nth(1).locator(".w2-word-number")).toHaveText(Array.from({length:20}, (_, i) => "No."+(i+301)));
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`PASS ${width}px: authentic Works Print entry, books, two rounds, section layout, no clipped sheet, A4 PDF, question-only mode.`);
  }
} finally {
  await browser?.close();
  await fixture.close();
}
