import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createFixture } from "./next-lesson-fixture.mjs";

const fixture = await createFixture();
let browser;
try {
  const [year, month] = fixture.today.split("-").map(Number);
  const season = year + Number(month >= 4);
  const names = ["一次二月大学","一次三月大学","両月大学","一次未入力大学","推薦三月大学","対象外四月大学","推薦十一月大学","共テ二月大学","地域枠三月大学"];
  const schools = names.map((school_name,i)=>({id:i+1,school_name,rank:i<2?i+1:null,school_type:"private"}));
  const event = (i,day,stage="primary",selection_type="general",qualifier="")=>({
    university:names[i]+"医学部"+qualifier, schedule_date:`${season}-${day}`, stage, selection_type,
  });
  const events = [
    event(0,"02-25","primary","general","（前期）"),
    event(0,"03-02","first_result","general","（前期）"),
    event(0,"03-03","secondary","general","（前期）"),
    event(1,"02-01","application_end","general","（後期）"),
    event(1,"03-05","primary","general","（後期）"),
    event(1,"03-12","final_result","general","（後期）"),
    event(2,"02-25"),
    event(2,"02-26"),
    event(2,"03-06"),
    event(3,"01-20","application_end","general","（前期）"),
    event(3,"03-08","first_result","general","（前期）"),
    event(3,"03-09","secondary","general","（前期）"),
    event(4,"03-10","primary","recommendation"),
    event(5,"04-01"),
    { ...event(6,"11-20","primary","recommendation"), schedule_date:`${season-1}-11-20` },
    event(6,"01-07","application_end","recommendation"),
    event(7,"02-21","primary","ct"),
    event(8,"02-28","primary","regional"),
    event(8,"03-31","primary","regional"),
  ];
  const writes=[];
  browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE || undefined});
  const page = await browser.newPage({viewport:{width:320,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>new URL(route.request().url()).origin===fixture.base?route.fallback():route.abort());
  await page.route("**/api/**",route=>{
    const request=route.request(), {pathname}=new URL(request.url());
    if(!["/api/schools","/api/admissions"].includes(pathname)) return route.fallback();
    if(request.method()!=="GET") { writes.push(pathname); return route.abort(); }
    return route.fulfill({json:pathname==="/api/schools"?schools:events});
  });
  await page.goto(fixture.base+"/tutor/?"+new URLSearchParams({record_date:fixture.today,student_calendar:"qa",student_event:"a"}));
  await expect.poll(()=>new URL(page.url()).searchParams.has("student_event")).toBe(false);
  const section=page.locator(".schools-section");
  const general=section.getByRole("checkbox",{name:"一般のみ表示"});
  const early=section.getByRole("checkbox",{name:"前期",exact:true});
  const late=section.getByRole("checkbox",{name:"後期",exact:true});
  const list=section.locator("#schools-summary");
  const school=i=>list.locator(`[data-school-toggle="${i+1}"]`).locator("..");
  const dates=school=>school.locator('[data-stage="primary"] time').evaluateAll(nodes=>nodes.map(n=>n.dateTime));
  const date=(mmdd)=>`${season}-${mmdd}`;
  const namesOnly=()=>list.locator(".school-name strong").allTextContents();
  await expect(school(1).locator('[data-stage="primary"] time')).toBeAttached();
  await expect(early).not.toBeChecked();
  await expect(late).not.toBeChecked();
  const allNames=await namesOnly();
  assert.equal(allNames.length,9);
  const pillStyles=await section.locator("#schools-general-only,[data-school-period]").evaluateAll(pills=>pills.map(pill=>{
    const {left,right,top,height}=pill.getBoundingClientRect(),style=getComputedStyle(pill);
    return {left,right,top,height,radius:style.borderRadius,style:getComputedStyle(pill,"::before").content};
  }));
  assert.deepEqual(pillStyles.map(p=>p.style),['"一般のみ表示"','"前期"','"後期"']);
  assert.ok(pillStyles.every(p=>p.height===pillStyles[0].height&&p.radius===pillStyles[0].radius));
  assert.ok(pillStyles.slice(1).every((p,i)=>p.left>=pillStyles[i].right&&Math.abs(p.top-pillStyles[i].top)<1),JSON.stringify(pillStyles));
  await general.focus();
  await page.keyboard.press("Tab");
  await expect(early).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(late).toBeFocused();
  assert.deepEqual(await dates(school(2)),[date("02-25"),date("02-26"),date("03-06")]);
  assert.deepEqual(await dates(school(5)),[date("04-01")]);

  await early.check();
  assert.deepEqual(await dates(school(0)),[date("02-25")]);
  assert.deepEqual(await dates(school(1)),[]); // February application date is not an exam.
  assert.deepEqual(await dates(school(2)),[date("02-25")]);
  assert.equal(await school(0).locator('[data-stage="first_result"] time').getAttribute("datetime"),date("03-02"));
  assert.equal(await school(0).locator('[data-stage="secondary"] time').getAttribute("datetime"),date("03-03"));
  await expect(school(3).locator(".school-schedule-note")).toContainText("一次試験");
  await expect(school(5).locator(".school-schedule-note")).toBeAttached();

  await late.check();
  assert.deepEqual(await dates(school(0)),[date("02-25")]);
  assert.deepEqual(await dates(school(1)),[date("03-05")]);
  assert.deepEqual(await dates(school(2)),[date("02-25"),date("02-26"),date("03-06")]);
  assert.deepEqual(await dates(school(4)),[date("03-10")]);
  assert.deepEqual(await dates(school(5)),[]);
  await early.uncheck();
  assert.deepEqual(await dates(school(0)),[]); // March result and secondary do not classify a February admission.
  assert.deepEqual(await dates(school(1)),[date("03-05")]);
  assert.deepEqual(await dates(school(2)),[date("02-26"),date("03-06")]);
  await expect(school(3).locator(".school-schedule-note")).toBeAttached();

  await general.check();
  assert.deepEqual(await dates(school(4)),[date("03-10")]); // Spring dates are eligible regardless of recorded method.
  assert.deepEqual(await dates(school(8)),[date("02-28"),date("03-31")]);
  await expect(school(8).locator(".school-program")).toHaveText(["地域枠"]);
  assert.deepEqual(await dates(school(7)),[]); // Late filter still excludes CT held before February 26.
  assert.deepEqual(await dates(school(6)),[]);
  assert.deepEqual(await namesOnly(),allNames); // saved schools and their ordering are unchanged.
  await expect(list.locator(".school-ordinal")).toHaveText(allNames.map((_,i)=>String(i+1)));
  await expect(school(0).locator(".school-rank")).toHaveText("第1志望");
  await page.emulateMedia({media:"print"});
  for (const pill of [general,early,late]) await expect(pill).toBeHidden();
  assert.deepEqual(await list.locator('[data-stage="primary"] time').evaluateAll(nodes=>nodes.map(n=>n.dateTime).sort()),[date("02-26"),date("02-28"),date("03-05"),date("03-06"),date("03-10"),date("03-31")]);
  const pdf=await page.pdf(process.env.SCHOOLS_PERIODS_PDF ? {path:process.env.SCHOOLS_PERIODS_PDF} : {});
  assert.ok(pdf.subarray(0,4).equals(Buffer.from("%PDF")));
  await page.emulateMedia({media:"screen"});

  await page.reload();
  await expect(early).not.toBeChecked();
  await expect(late).toBeChecked();
  await expect(general).toBeChecked();
  await expect(school(1).locator('[data-stage="primary"] time')).toBeAttached();
  assert.deepEqual(await dates(school(0)),[]);
  await late.uncheck();
  assert.deepEqual(await dates(school(5)),[date("04-01")]);
  assert.deepEqual(await dates(school(4)),[date("03-10")]);
  assert.deepEqual(await dates(school(7)),[date("02-21")]);
  await expect(school(7).locator(".school-program")).toHaveText(["共テ利用"]);
  assert.deepEqual(await dates(school(6)),[]); // January deadline cannot convert a November recommendation test.
  await expect(school(6).locator(".school-schedule-note")).toBeAttached();
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log("PASS student admissions: adjacent 320px controls, authoritative primary dates, both/none, general intersection, cross-month dates, print and local storage.");
} finally {
  await browser?.close();
  await fixture.close();
}
