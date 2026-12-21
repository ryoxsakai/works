import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createFixture } from "./next-lesson-fixture.mjs";

const fixture = await createFixture();
let browser, releaseSecond;
try {
  const primary = "サンプル生徒", second = "サンプル別生徒";
  const nextDay = n => new Date(Date.parse(fixture.today+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
  const event = (id,n,name)=>({id,calendar_id:"qa",summary:name,etag:`"${id}-1"`,start:{dateTime:nextDay(n)+"T10:00:00+09:00"},end:{dateTime:nextDay(n)+"T11:00:00+09:00"}});
  const longA = "最長段落の先頭" + "長い段落本文".repeat(650) + "最長段落の末尾";
  const longB = Array.from({length:100},(_,i)=>`行単位の確認 ${i+1} ここにも内容。`).join("\n");
  const data = [
    ...Array.from({length:46},(_,i)=>({ev:event(`chart-${i}`,i+1,primary),plan:i === 7 ? longA : `授業記録トークン ${i+1}\n予定二行目`,memo:i === 10 ? longB : "短い授業メモ"})),
    {ev:event("chart-other",4,second),plan:"別の生徒の授業のみ",memo:"別の授業メモ"},
  ];
  fixture.events.push(...data.map(x=>x.ev));
  await fixture.DB.batch(data.flatMap(({ev,plan,memo})=>[
    fixture.DB.prepare("INSERT INTO curriculum_entries(calendar_event_id,lesson_plan,homework,lesson_memo) VALUES (?,?,?,?)").bind(ev.id,plan,"課題一つ",memo),
    fixture.DB.prepare("INSERT INTO lesson_record_identity(event_id,calendar_id,title,revision) VALUES(?,?,?,0) ON CONFLICT(event_id) DO UPDATE SET calendar_id=excluded.calendar_id,title=excluded.title").bind(ev.id,ev.calendar_id,ev.summary),
  ]));
  const [year,month]=fixture.today.split("-").map(Number), season=year+Number(month>=4);
  const width=Number(process.env.TEST_VIEWPORT_WIDTH||1280);
  const resident=width<=730;
  browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined});
  const ctx=await browser.newContext({viewport:{width,height:848},isMobile:resident,hasTouch:resident,reducedMotion:"reduce"});
  await ctx.addInitScript(() => {
    if (!localStorage.getItem("works_session_token")) localStorage.setItem("works_session_token","qa");
    window.print=()=>{ window.chartPrintCalls=(window.chartPrintCalls||0)+1; };
  });
  const page=await ctx.newPage();
  const writes=[],errors=[];
  page.on("pageerror",err=>errors.push(err.message));
  await page.route("**/*",route=>new URL(route.request().url()).origin===fixture.base?route.fallback():route.abort());
  const secondLoading=new Promise(resolve=>{releaseSecond=resolve;});
  let holdSecond=true;
  await page.route("**/api/**",async route=>{
    const req=route.request(),url=new URL(req.url()),name=url.searchParams.get("name");
    if (req.method() !== "GET") {
      if (["/api/lesson-records","/api/term-lesson-plans","/api/series-continuity-preview"].includes(url.pathname) && req.method()==="POST") return route.fallback();
      if (url.pathname==="/api/student-chart-headings" && req.method()==="PUT") return route.fallback();
      writes.push([req.method(),url.pathname]);
      return route.abort();
    }
    if (url.pathname==="/api/schools") return route.fulfill({json:name===primary ? [
      {id:1,school_name:"合成大学",school_type:"private",rank:3},
      {id:2,school_name:"日程あり大学",school_type:"national",rank:1},
      {id:3,school_name:"日程なし大学",school_type:"private",rank:2},
    ] : []});
    if (url.pathname==="/api/admissions") return route.fulfill({json:[
      {university:"合成大学",selection_type:"general",stage:"primary",schedule_date:`${season}-02-12`},
      {university:"合成大学（3月日程）",selection_type:"regional",stage:"primary",schedule_date:`${season}-03-15`},
      {university:"日程あり大学",selection_type:"general",stage:"primary",schedule_date:`${season}-02-26`},
      {university:"日程あり大学",selection_type:"general",stage:"final_result",schedule_date:`${season}-03-03`},
    ]});
    if (url.pathname==="/api/goals") {
      if (name===second && holdSecond) await secondLoading;
      return route.fulfill({json:name===primary ? [{id:1,text:"合成目標のみ",category:"short",completed:true,sort_order:1}] : [{id:2,text:"別生徒目標",category:"short",completed:false,sort_order:1}]});
    }
    if (url.pathname==="/api/student-materials") return route.fulfill({json:name===primary ? [{id:1,material_id:2,material_name:"合成教材のみ",chapters:[{id:1,name:"第1章確認",completed:true},{id:2,name:"第2章確認",completed:false}]}] : []});
    return route.fallback();
  });
  await page.goto(fixture.base+"/tutor/?"+new URLSearchParams({record_date:fixture.today,student_calendar:"qa",student_event:"a"}));
  const ui=resident?page.frameLocator("iframe:not([inert])"):page;
  const panel=ui.locator("#student-chart-panel");
  const preview=panel.locator(".student-chart-preview");
  const sheets=preview.locator("article.student-chart-sheet");
  const title=sheets.first().locator(".student-chart-title"), name=sheets.first().locator(".student-chart-name");
  const print=panel.getByRole("button",{name:"印刷",exact:true});
  const paper=panel.getByRole("combobox",{name:"用紙"});
  const edit=panel.getByRole("button",{name:"見出しを編集"});
  if (width < 720) {
    await expect(ui.getByRole("textbox", {name:"授業方針",exact:true})).toHaveValue("既存の生徒メモ");
    await expect(panel).toBeHidden();
    await panel.locator("#print-curriculum").evaluate(button => button.click());
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator("#works-student-chart-output")).toHaveCount(0);
    assert.equal(await page.evaluate(() => window.chartPrintCalls || 0), 0);
    assert.deepEqual(writes,[]);
    console.log(`PASS ${width}px: student tab loads without print controls or a printable student chart.`);
  } else {
  await expect(print).toBeEnabled({timeout:15000});
  if (!resident) {
    await edit.click();
    await expect(panel.locator("dialog")).toBeVisible();
    await page.setViewportSize({width:719,height:848});
    await expect(panel).toBeHidden();
    await expect(panel.locator("dialog")).not.toHaveAttribute("open","");
    await panel.locator("#print-curriculum").evaluate(button => button.click());
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator("#works-student-chart-output")).toHaveCount(0);
    assert.equal(await page.evaluate(() => window.chartPrintCalls || 0), 0);
    await page.setViewportSize({width:720,height:848});
    await expect(panel).toBeVisible();
    await expect(print).toBeEnabled();
    await page.setViewportSize({width,height:848});
  }
  await expect(title).toHaveText("生徒カルテ");
  await expect(name).toHaveText("印刷サンプル");
  await expect(ui.locator('[data-section-toggle="memo"]')).toHaveText("授業方針");
  await expect(ui.getByRole("textbox", {name:"授業方針",exact:true})).toHaveValue("既存の生徒メモ");
  await expect(preview).not.toContainText("既存の生徒メモ");
  await expect(preview.locator(".student-chart-section-memo")).toHaveCount(0);
  await expect(preview).toContainText("✓ 合成目標のみ");
  await expect(preview).toContainText("✓ 第1章確認");
  await expect(preview).toContainText("合成大学");
  const schoolTable = preview.getByRole("table", {name:"受験校・志望校",exact:true});
  async function assertSchoolTable(table) {
    await expect(table).toHaveCount(1);
    await expect(table.locator("[role=columnheader]")).toHaveText(["大学・方式","一次試験","一次発表","二次試験","合格発表"]);
    await expect(table.locator(".student-chart-ordinal")).toHaveText(["1","2","3"]);
    await expect(table.locator(".student-chart-school-name")).toHaveText(["合成大学","日程あり大学","日程なし大学"]);
    const rows = table.locator(".student-chart-school-row");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0).locator("[role=rowheader]")).toHaveText("1合成大学一般第3志望 私立");
    await expect(rows.nth(0).locator("[role=cell]").first()).toContainText("2/12");
    await expect(rows.nth(1).locator("[role=rowheader]")).toContainText("3月日程");
    await expect(rows.nth(1).locator(".student-chart-school-name")).toHaveCount(0);
    await expect(rows.nth(2).locator("[role=cell]").first()).toContainText("2/26");
    await expect(rows.nth(2).locator("[role=cell]").last()).toContainText("3/3");
    await expect(rows.nth(3).locator("[role=cell]")).toHaveAttribute("aria-colspan","4");
    await expect(rows.nth(3).locator("[role=cell]")).toContainText("入試管理に日程が登録されていません");
  }
  await assertSchoolTable(schoolTable);
  await expect(panel.locator("[data-chart-status]")).toBeHidden();

  await ui.locator('[data-section-print="memo"]').check();
  await expect(preview).toContainText("既存の生徒メモ");
  await ui.getByRole("checkbox",{name:"後期",exact:true}).check();
  await expect(preview).toContainText("3月日程");
  await expect(schoolTable).not.toContainText("2/12");
  await expect(schoolTable).toContainText("2/26");
  await expect(schoolTable.locator(".student-chart-school-row").first().locator("[role=rowheader]")).toContainText("3月日程");
  await expect(schoolTable).toContainText("選択した時期に該当する一次試験の日程はありません");
  await ui.getByRole("checkbox",{name:"後期",exact:true}).uncheck();
  await expect(preview.locator(".student-chart-section-schools")).toContainText("2/12");
  await ui.getByRole("checkbox",{name:"前期",exact:true}).check();
  await expect(schoolTable).not.toContainText("2/26");
  await ui.getByRole("checkbox",{name:"前期",exact:true}).uncheck();

  if (!resident) await title.dblclick();
  else await edit.click();
  const dialog=panel.getByRole("dialog",{name:"印刷用の見出しを編集"});
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox",{name:"タイトル",exact:true}).fill("学習レポート（テスト）");
  await dialog.getByRole("textbox",{name:"生徒名",exact:true}).fill("印刷用だけの名前");
  await dialog.getByRole("button",{name:"保存"}).click();
  await expect(title).toHaveText("学習レポート（テスト）");
  await expect(name).toHaveText("印刷用だけの名前");
  await expect(ui.locator("#curriculum-print-name")).toHaveValue("印刷サンプル");
  assert.deepEqual(writes,[]);

  async function assertSheetSpacing(size) {
    const actual=await sheets.first().evaluate(sheet=>{
      const mm=px=>Math.round(parseFloat(px)*25.4/96*100)/100;
      const css=selector=>getComputedStyle(selector?sheet.querySelector(selector):sheet);
      const page=css(), title=css(".student-chart-header"), content=css(".student-chart-content");
      const section=css(".student-chart-section"), heading=css(".student-chart-section h4");
      const row=css(".student-chart-section-progress .student-chart-row:not(.student-chart-table-head)");
      const value=css(".student-chart-section-progress .student-chart-row:not(.student-chart-table-head) > span");
      const header=css(".student-chart-section-progress .student-chart-table-head");
      const schoolRow=css(".student-chart-schools-table .student-chart-school-row");
      return {
        width:mm(page.width), height:mm(page.height),
        block:mm(page.paddingTop), inline:mm(page.paddingLeft), gap:content.columnGap==="normal"?null:mm(content.columnGap),
        leading:Number((parseFloat(page.lineHeight)/parseFloat(page.fontSize)).toFixed(2)),
        titleGap:mm(title.marginBottom), sectionGap:mm(section.marginBottom), headingGap:mm(heading.marginBottom),
        rowBlock:mm(row.paddingTop), rowInline:mm(row.paddingLeft), rowGap:mm(row.columnGap),
        headLeading:Number((parseFloat(header.lineHeight)/parseFloat(header.fontSize)).toFixed(2)),
        schoolLeading:Number((parseFloat(schoolRow.lineHeight)/parseFloat(schoolRow.fontSize)).toFixed(2)),
        valuePadding:value.padding, valueBorder:value.borderWidth,
      };
    });
    assert.deepEqual(actual,size==="A3"
      ? {width:420,height:296.7,block:12,inline:14,gap:10,leading:2.4,titleGap:5,sectionGap:4.5,headingGap:1.8,rowBlock:.85,rowInline:1.5,rowGap:2.6,headLeading:1.65,schoolLeading:1.65,valuePadding:"0px",valueBorder:"0px"}
      : {width:210,height:296.7,block:10,inline:11,gap:null,leading:2.37,titleGap:4,sectionGap:3.5,headingGap:1.4,rowBlock:.65,rowInline:1.2,rowGap:2,headLeading:1.65,schoolLeading:1.65,valuePadding:"0px",valueBorder:"0px"});
  }

  async function pdfFor(size, pageBox) {
    await assertSheetSpacing(size);
    const n=await sheets.count();
    assert.ok(n>1, "long synthetic curriculum must paginate");
    await expect(sheets.locator(".student-chart-header")).toHaveCount(n);
    const headers=await sheets.locator(".student-chart-header").evaluateAll(nodes=>nodes.map(node=>[...node.children].map(el=>el.className)));
    assert.ok(headers.every(parts=>parts.join(",")==="student-chart-title,student-chart-name"), "selected year and term must not be repeated in the header");
    await expect(sheets.locator(".student-chart-footer")).toHaveText(Array(n).fill("担当：酒井"));
    assert.ok(await sheets.locator(".student-chart-footer").evaluateAll(footers=>footers.every(footer=>{
      const f=footer.getBoundingClientRect(), body=footer.previousElementSibling.getBoundingClientRect(), sheet=footer.parentElement.getBoundingClientRect();
      return getComputedStyle(footer).textAlign==="right" && f.height>0 && f.top>=body.bottom && f.bottom<sheet.bottom && f.right<sheet.right;
    })), "footer must have reserved space inside every sheet");
    const exactParts=await sheets.locator(".student-chart-section-progress .student-chart-row:not(.student-chart-table-head) > span:nth-child(3)").allTextContents();
    assert.ok(exactParts.join("").includes(longA), "one paragraph crosses pages with all text");
    await expect(preview).toContainText("行単位の確認 100");
    assert.ok(await sheets.locator(".student-chart-column").evaluateAll(cols=>cols.every(col=>col.scrollHeight<=col.clientHeight+1)));
    if (process.env.SCHOOLS_CHART_SCREEN && size==="A3") await preview.screenshot({path:process.env.SCHOOLS_CHART_SCREEN});
    await print.click();
    await expect.poll(()=>page.evaluate(()=>window.chartPrintCalls||0)).toBe(size==="A4"?1:2);
    const staged=page.locator("#works-student-chart-output");
    await expect(staged.locator("article.student-chart-sheet")).toHaveCount(n);
    await expect(staged.locator(".student-chart-name").first()).toHaveText("印刷用だけの名前");
    await assertSchoolTable(staged.locator(".student-chart-schools-table"));
    await expect(staged.locator(".student-chart-section-memo h4")).toHaveText("授業方針");
    await expect(staged.locator(".student-chart-section-memo")).toContainText("既存の生徒メモ");
    await expect(staged.locator(".student-chart-footer")).toHaveText(Array(n).fill("担当：酒井"));
    const path=process.env.SCHOOLS_CHART_FILES && `${process.env.SCHOOLS_CHART_FILES}-${width}-${size}.pdf`;
    const pdf=Buffer.from(await page.pdf({preferCSSPageSize:true,path})).toString("latin1");
    assert.match(pdf,pageBox);
    assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,n,`${size}: preview page count must match PDF`);
    await expect(staged).toHaveCount(0);
  }
  await expect(sheets.first().locator(".student-chart-content > div")).toHaveCount(1);
  await pdfFor("A4",/\/MediaBox \[0 0 59[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);
  await paper.selectOption("A3");
  await expect(sheets.first()).toHaveClass(/student-chart-a3/);
  const firstA3=await sheets.first().locator(".student-chart-content").evaluate(content=>{
    const [left,right]=[...content.children].map(column=>column.getBoundingClientRect());
    const bounds=content.getBoundingClientRect();
    return { left:left.width, right:right.width, middle:(left.right+right.left)/2, center:(bounds.left+bounds.right)/2 };
  });
  assert.ok(Math.abs(firstA3.left-firstA3.right)<.2 && Math.abs(firstA3.middle-firstA3.center)<.2,
    `A3 lanes must be equally wide with a centered gutter: ${JSON.stringify(firstA3)}`);
  await expect(sheets.first().locator(".student-chart-left h4")).toHaveText(["授業方針","目標","受験校・志望校"]);
  await expect(sheets.first().locator(".student-chart-right h4").first()).toHaveText("授業進行");
  await expect(sheets.locator(".student-chart-right .student-chart-section-materials h4")).toHaveText("教材・提出物進捗");
  await pdfFor("A3",/\/MediaBox \[0 0 119[0-9](?:\.\d+)? 84[0-9](?:\.\d+)?\]/);

  // A printer may override the CSS paper size. The B5 width falls below the
  // desktop breakpoint during printing, but all A3 pages must remain chart pages.
  const b5PageCount = await sheets.count();
  await print.click();
  const b5Pdf = Buffer.from(await page.pdf({
    width: "182mm", height: "257mm", preferCSSPageSize: false,
  })).toString("latin1");
  const boxes = [...b5Pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
  assert.equal(boxes.length, b5PageCount, "B5 override must keep the preview page count");
  assert.ok(boxes.every(([,w,h])=>Number(w)>Number(h)), "B5 override must keep all A3 preview pages in landscape");
  await expect(page.locator("#works-student-chart-output")).toHaveCount(0);

  // Force a single university to span physical sheets without saving real data.
  await ui.locator(".school-schedule-group").first().evaluate(group=>{
    const row=group.querySelector(".school-schedule-row");
    for (let i=1;i<=75;i++) {
      const copy=row.cloneNode(true);
      copy.dataset.syntheticSchoolRow="1";
      copy.querySelector(".school-program").textContent=`追加方式 ${i}`;
      group.append(copy);
    }
  });
  await expect(schoolTable.last()).toContainText("追加方式 75");
  const schoolPageCount=await schoolTable.count();
  assert.ok(schoolPageCount>1, "a long school table must paginate");
  for (let i=0;i<schoolPageCount;i++) {
    const segment=schoolTable.nth(i);
    await expect(segment.locator(".student-chart-table-head")).toHaveCount(1);
    const first=segment.locator(".student-chart-school-row").first();
    await expect(first.locator(".student-chart-school-name")).toHaveText("合成大学");
    await expect(first.locator(".student-chart-ordinal")).toHaveText("1");
  }
  await expect(preview.locator(".student-chart-school-program").filter({hasText:/^追加方式 75$/})).toHaveCount(1);
  await ui.locator(".school-schedule-group").first().evaluate(group=>group.querySelectorAll("[data-synthetic-school-row]").forEach(row=>row.remove()));
  await assertSchoolTable(schoolTable);

  const secondButton=ui.locator('#student-selector [data-student-index]').filter({hasText:second});
  await secondButton.click();
  await expect(ui.locator("#student-selector")).toHaveAttribute("aria-busy","true");
  await expect(sheets).toHaveCount(0);
  await expect(print).toBeDisabled();
  await expect(preview).not.toContainText("印刷用だけの名前");
  holdSecond=false;
  releaseSecond();
  await expect(name).toHaveText(second);
  await expect(title).toHaveText("生徒カルテ");
  await expect(preview).toContainText("別生徒目標");
  await expect(preview.locator(".student-chart-section-memo")).toContainText("別生徒のメモ");
  await expect(preview).not.toContainText("合成目標のみ");
  await ui.locator('#student-selector [data-student-index]').filter({hasText:primary}).click();
  await expect(name).toHaveText("印刷用だけの名前");
  await expect(title).toHaveText("学習レポート（テスト）");
  const saved = await fixture.DB.prepare("SELECT title,print_name,revision,student_group,student_name FROM student_chart_headings").first();
  assert.equal(saved.title,"学習レポート（テスト）");
  assert.equal(saved.print_name,"印刷用だけの名前");
  assert.equal(saved.student_name,primary);
  assert.equal(saved.revision,1);
  assert.equal(await fixture.DB.prepare("SELECT print_name FROM student_prefs WHERE name=?").bind(primary).first("print_name"),"印刷サンプル");

  // A new browser context has no access to the first context's storage.
  const otherCtx=await browser.newContext({viewport:{width,height:848},isMobile:resident,hasTouch:resident,reducedMotion:"reduce"});
  await otherCtx.addInitScript(() => localStorage.setItem("works_session_token","qa"));
  const otherPage=await otherCtx.newPage();
  await otherPage.route("**/*",route=>new URL(route.request().url()).origin===fixture.base?route.fallback():route.abort());
  await otherPage.goto(fixture.base+"/tutor/?"+new URLSearchParams({record_date:fixture.today,student_calendar:"qa",student_event:"a"}));
  const otherUi=resident?otherPage.frameLocator("iframe:not([inert])"):otherPage;
  const otherPanel=otherUi.locator("#student-chart-panel");
  const otherDialog=otherPanel.getByRole("dialog",{name:"印刷用の見出しを編集"});
  await expect(otherPanel.locator(".student-chart-title").first()).toHaveText("学習レポート（テスト）");
  await expect(otherPanel.locator(".student-chart-name").first()).toHaveText("印刷用だけの名前");
  await edit.click();
  await dialog.getByRole("textbox",{name:"タイトル",exact:true}).fill("最初の端末のタイトル");
  await otherPanel.getByRole("button",{name:"見出しを編集"}).click();
  await otherDialog.getByRole("textbox",{name:"生徒名",exact:true}).fill("別端末で保存した氏名");
  await otherDialog.getByRole("button",{name:"保存"}).click();
  await expect(otherDialog).toBeHidden();
  await dialog.getByRole("button",{name:"保存"}).click();
  await expect(dialog.getByRole("status")).toContainText("別の端末の保存内容");
  await expect(dialog.getByRole("textbox",{name:"タイトル",exact:true})).toHaveValue("最初の端末のタイトル");
  await expect(dialog.getByRole("textbox",{name:"生徒名",exact:true})).toHaveValue("別端末で保存した氏名");
  await dialog.getByRole("button",{name:"保存"}).click();
  await expect(dialog).toBeHidden();
  await expect(title).toHaveText("最初の端末のタイトル");
  await expect(name).toHaveText("別端末で保存した氏名");
  await edit.click();
  await dialog.getByRole("textbox",{name:"タイトル",exact:true}).fill("");
  await dialog.getByRole("textbox",{name:"生徒名",exact:true}).fill("");
  await dialog.getByRole("button",{name:"保存"}).click();
  await expect(title).toHaveText("生徒カルテ");
  await expect(name).toHaveText("印刷サンプル");
  await otherPage.reload();
  await expect(otherPanel.locator(".student-chart-title").first()).toHaveText("生徒カルテ");
  await expect(otherPanel.locator(".student-chart-name").first()).toHaveText("印刷サンプル");
  await otherCtx.close();
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log(`PASS ${width}px: live chart preview and isolated heading edits; A4/A3 pagination and actual PDF; no stale student or writes.`);
  }
} finally {
  releaseSecond?.();
  await browser?.close();
  await fixture.close();
}
