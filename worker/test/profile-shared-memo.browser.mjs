import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createFixture } from "./next-lesson-fixture.mjs";
import { lessonEventRef, sameLessonEvent } from "../../shared/lesson-plan.js";
import { profileSharedMemoSource } from "../../tutor/profile-shared-memo.mjs";

const fixture = await createFixture();
const data = new Map([["owner-a", { memo: "合成共有メモ・先頭", revision: 1 }],
  ["owner-b", { memo: "同名だが別教室のメモ", revision: 1 }]]);
const ownerForEvent = target => target.calendar_id === "qa-tomas" ? "owner-b"
  : ["a", "b", "c"].includes(target.id) ? "owner-a" : null;
const targetA = lessonEventRef(fixture.events.find(ev => ev.id === "a"), "qa");
const targetB = lessonEventRef(fixture.events.find(ev => ev.id === "other"), "qa-tomas");
const row = (target, owner_id) => ({ target, record: { record_storage: "d1_owner",
  attribution_status: "confirmed", owner_memo_storage: "owner_id", owner_id } });
const ambiguous = [row(targetA, "owner-a"), row(targetB, "owner-b")];
assert.deepEqual(profileSharedMemoSource(ambiguous), { kind: "ambiguous" });
assert.deepEqual(profileSharedMemoSource(ambiguous, targetB), { kind: "owner", ownerId: "owner-b", target: targetB });
assert.deepEqual(profileSharedMemoSource(ambiguous, { ...targetB, title: "別の予定" }), { kind: "unavailable" });
assert.deepEqual(profileSharedMemoSource([{ target: targetA, record: {record_storage:"d1_owner", attribution_status:"owner_unassigned"} }]), { kind: "unavailable" });
assert.deepEqual(profileSharedMemoSource([{ target: targetA, record: { attribution_status:"confirmed" } }]), { kind: "legacy" });

let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE });
  for (const width of [390, 1280]) {
    data.set("owner-a", { memo: "合成共有メモ・先頭", revision: 1 });
    const mobile = width <= 730;
    const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: mobile, hasTouch: mobile, reducedMotion:"reduce" });
    await context.addInitScript(() => localStorage.setItem("works_session_token", "qa"));
    const page = await context.newPage(), writes = [], errors = [];
    page.on("pageerror", err => errors.push(err.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== fixture.base) return route.abort();
      if (url.pathname === "/api/lesson-records") return route.fulfill({ json: req.postDataJSON().targets.map(target => {
        const owner_id = ownerForEvent(target);
        return { calendar_event_id: target.id, record_read_target: target, record_revision: 1,
          ...(owner_id ? { record_storage:"d1_owner", attribution_status:"confirmed",
            owner_memo_storage:"owner_id", owner_id } : {}) };
      }) });
      if (url.pathname === "/api/lesson-history/owner-memo") {
        const body = req.method() === "PUT" ? req.postDataJSON() : null;
        const target = body?.target ?? JSON.parse(url.searchParams.get("target"));
        const owner_id = body?.owner_id ?? url.searchParams.get("owner_id");
        const event = fixture.events.find(ev => ev.id === target?.id && ev.calendar_id === target.calendar_id);
        if (!event || !sameLessonEvent(target, lessonEventRef(event, event.calendar_id)) || ownerForEvent(target) !== owner_id)
          return route.fulfill({ status: 409, json: { error: "共有先未確認" } });
        const old = data.get(owner_id);
        if (body) {
          assert.equal(body.revision, old.revision);
          assert.equal(body.owner_revision, 1);
          assert.equal(body.expected_memo, old.memo);
          writes.push([body.owner_id, body.target.id, body.memo]);
          data.set(owner_id, { memo: body.memo, revision: old.revision + 1 });
        }
        return route.fulfill({ json: { ...data.get(owner_id), owner_id, owner_revision: 1, target } });
      }
      if (url.pathname === "/api/next-lesson-plan") {
        const ev = fixture.events.find(event => event.id === url.searchParams.get("event_id"));
        return route.fulfill({json:{source:lessonEventRef(ev,ev.calendar_id),reason:"none",target:null}});
      }
      if (url.pathname.startsWith("/api/") && req.method() === "PUT") {
        writes.push(["unexpected", url.pathname]);
        return route.abort();
      }
      return route.continue();
    });
    const entry = fixture.base + "/tutor/?" + new URLSearchParams({ record_date: fixture.today, student_calendar:"qa", student_event:"a" });
    await page.goto(entry);
    const ui = mobile ? page.frameLocator("iframe:not([inert])") : page;
    const profile = ui.locator("#profile-shared-memo-editor textarea");
    const policy = ui.locator("#student-memo");
    const record = ui.locator('#record-tbody tr[data-event-id="a"] .owner-memo-input');
    await expect(profile).toBeEditable();
    await expect(profile).toHaveValue("合成共有メモ・先頭");
    await expect(policy).toHaveValue("既存の生徒メモ");
    await expect(profile).toHaveAccessibleName("生徒メモ");
    assert.ok(await profile.evaluate(el => el.getBoundingClientRect().top > document.querySelector("#student-memo").getBoundingClientRect().bottom));

    await profile.fill("生徒情報で変更");
    await profile.press("Tab");
    await expect.poll(() => data.get("owner-a").memo).toBe("生徒情報で変更");
    await expect(policy).toHaveValue("既存の生徒メモ");
    await expect(record).toHaveValue("生徒情報で変更");
    await ui.locator('[data-page-tab="record"]').click();
    await expect(record).toBeVisible();
    await record.fill("カードで再変更");
    await record.press("Tab");
    await expect.poll(() => data.get("owner-a").memo).toBe("カードで再変更");
    await ui.locator('#record-tbody tr[data-event-id="a"] .record-student-link').click();
    await expect(profile).toBeEditable();
    await expect(profile).toHaveValue("カードで再変更");
    await expect(policy).toHaveValue("既存の生徒メモ");
    await expect(ui.locator("#student-chart-panel .student-chart-preview")).not.toContainText("カードで再変更");

    await ui.locator('[data-page-tab="record"]').click();
    if (mobile) {
      const current = ui.locator('#record-tbody tr.active');
      // The same-named TOMAS record is another card on narrow screens.
      const total = await ui.locator('#record-tbody tr[data-record-card]').count();
      for (let i=0;i<total && await current.getAttribute("data-event-id") !== "other";i++) {
        const before = await current.getAttribute("data-card-key");
        // Initial selection follows the next lesson and can be any card at CI run time.
        const cards=ui.locator('#record-tbody tr[data-record-card]');
        const ids=await cards.evaluateAll(rows=>rows.map(row=>row.dataset.eventId));
        const index=ids.indexOf(await current.getAttribute("data-event-id"));
        const destination=ids.indexOf("other");
        assert.ok(index>=0 && destination>=0);
        const key=index<destination?"ArrowRight":"ArrowLeft";
        await current.evaluate((el,key) => el.dispatchEvent(new KeyboardEvent("keydown", {key,bubbles:true})),key);
        await expect(current).not.toHaveAttribute("data-card-key", before);
      }
    }
    await ui.locator('#record-tbody tr[data-event-id="other"] .record-student-link').click();
    await expect(profile).toHaveValue("同名だが別教室のメモ");
    await expect(profile).toBeEditable();
    assert.deepEqual(writes, [["owner-a","a","生徒情報で変更"],["owner-a","a","カードで再変更"]]);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`PASS ${width}px: record ↔ profile sync, reload target proof, independent policy, same-name separation, no print exposure`);
  }
} finally {
  await browser?.close();
  await fixture.close();
}
