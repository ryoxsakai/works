import assert from "node:assert/strict";
import { chromium, expect } from "../../worker/node_modules/@playwright/test/index.mjs";
import { createFixture } from "../../worker/test/next-lesson-fixture.mjs";
import { nextRecordLesson, recordDayProgress } from "../record-next-lesson.mjs";

assert.equal(nextRecordLesson([{ start: 9 }, { start: 10, completed: true }, { start: 12 }, { start: 11 }], 10).start, 11);
assert.equal(nextRecordLesson([{ start: 10 }], 10).start, 10);
assert.equal(nextRecordLesson([{ start: NaN }, { start: 9 }], 10), null);

assert.deepEqual(recordDayProgress([{start:1,end:7}, {start:2,end:12}, {start:15,completed:true}],10), { done:2,total:3,next:null });
const fixture = await createFixture();
const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || undefined });
try {
  const day = fixture.events[0].start.dateTime.slice(0, 10);
  const event = (id, time, summary = id, status = "confirmed", end = "22:00") => ({
    id, calendar_id: "qa", summary, status, etag: '"test"',
    start: { dateTime: day + "T" + time + ":00+09:00" },
    end: { dateTime: day + "T" + end + ":00+09:00" },
  });
  fixture.events.splice(0, fixture.events.length,
    ...["07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:25"].map((time, i) => event("past" + i, time, "past" + i, "confirmed", i === 9 ? "11:55" : "11:28")),
    event("empty", "11:35", "空き"), event("cancel", "11:40", "休講"),
    event("next", "12:00", "例 <A>", "confirmed", "13:30"), event("after", "14:00"));
  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 670 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => new URL(route.request().url()).origin === fixture.base ? route.continue() : route.abort());
    await page.clock.install({ time: new Date(day + "T11:30:00+09:00") });
    await page.goto(fixture.base + "/tutor/");
    const next = page.locator('tr[data-event-id="next"]');
    await expect(next).toHaveAttribute("aria-current", "true");
    const progress = page.locator("#record-progress-summary");
    const meter = progress.getByRole("progressbar");
    await expect(meter).toHaveAttribute("aria-valuemax", "12");
    await expect(meter).toHaveAttribute("aria-valuenow", "9");
    await expect(progress.locator("[data-record-progress-next]")).toHaveText("次の授業 12:00 例 <A>");
    await expect(next.locator(".lesson-next-badge")).toHaveText("次回");
    await expect.poll(() => progress.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if (process.env.RECORD_QA_DIR) {
      await progress.screenshot({path:process.env.RECORD_QA_DIR + "/summary-" + width + ".png"});
      await next.locator(".record-card-heading").screenshot({path:process.env.RECORD_QA_DIR + "/highlight-" + width + ".png"});
      if (width >= 641) await next.evaluate(el => el.scrollIntoView({block:"start",behavior:"instant"}));
    }
    if (width < 641) await expect(next).toHaveClass(/\bactive\b/);
    else await expect.poll(() => next.evaluate(el => {
      const top = el.getBoundingClientRect().top;
      return top >= 0 && top < innerHeight / 2;
    })).toBe(true);
    const position = await page.evaluate(() => ({ y: scrollY, x: document.querySelector("#record-tbody").scrollLeft }));
    await page.clock.fastForward(31 * 60 * 1000);
    await expect(page.locator('tr[data-event-id="after"]')).toHaveAttribute("aria-current", "true");
    assert.deepEqual(await page.evaluate(() => ({ y: scrollY, x: document.querySelector("#record-tbody").scrollLeft })), position);
    await expect(meter).toHaveAttribute("aria-valuenow", "10");
    await expect(progress.locator("[data-record-progress-next]")).toHaveText("次の授業 14:00 after");
    await expect(next.locator(".lesson-next-badge")).toHaveCount(0);
    await expect(page.locator("#record-tbody .lesson-next-badge")).toHaveCount(1);
    await page.locator('#record-date-nav [data-day="prev"], [data-day="prev"]').first().click();
    await expect(page.locator("#record-tbody .is-next-record-lesson")).toHaveCount(0);
    await expect(progress).toBeHidden();
    await page.goto(fixture.base + "/tutor/?" + new URLSearchParams({
      record_date: day, todo_event: "past2", todo_calendar: "qa",
    }));
    await expect(page.locator('tr[data-event-id="after"]')).toHaveAttribute("aria-current", "true");
    const linked = page.locator('tr[data-event-id="past2"]');
    await expect(linked.locator(".record-student-link")).toBeFocused();
    if (width < 641) await expect(linked).toHaveClass(/\bactive\b/);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("PASS actual tutor view at PC and mobile: default next-card reveal, time transition without jumping, past date");
} finally {
  await browser.close();
  await fixture.close();
}
