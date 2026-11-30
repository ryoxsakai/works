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
        return route.fulfill({json:round(match[1])});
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
    await expect(sheets.locator(".sheet-title p")).toHaveText(["第1回","第20回","第1回","第20回"]);
    await expect(sheets.locator(".sheet-title h1")).toHaveText(["直前語彙テスト","直前語彙テスト","直前語彙テスト 解答","直前語彙テスト 解答"]);
    await expect(sheets.first().locator(".sf-score")).toContainText("100");
    await expect(sheets.first().locator(".w2-section u")).toHaveCount(4);
    await expect(sheets.first().locator(".w2-lm-bank .w2-label")).toHaveText([..."ABCDEFGH"]);
    await expect(sheets.first().locator(".w2-lm-pair")).toHaveCount(4);
    await expect(sheets.first().locator(".w2-slots .w2-item")).toHaveCount(20);
    await expect(sheets.first()).not.toContainText("下線部の模擬解答");
    await expect(sheets.nth(2).locator(".w2-section strong")).toHaveCount(20);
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
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`PASS ${width}px: authentic Works Print entry, books, two rounds, section layout, no clipped sheet, A4 PDF, question-only mode.`);
  }
} finally {
  await browser?.close();
  await fixture.close();
}
