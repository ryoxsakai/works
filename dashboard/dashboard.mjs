import { cardLoading } from "../shared/card-loading.mjs?v=1";
import { homeLessonModel, lessonApi } from "./lesson-model.mjs?v=6-numbered";
import {
  MODULES,
  WIDGETS,
  defaults,
  readLayout,
  validateLayout,
  dayJst,
  todoSummary,
  summaryPreview,
  metadataDateJst,
  esc,
} from "./model.mjs";
import { createReader } from "./data.mjs?v=3";

import { icon } from "../shared/ui/icons.mjs";
import { isListedServicePath } from "../shared/menu-visibility.mjs";

const listedModules = MODULES.filter(([path]) => isListedServicePath(path));
const $ = (id) => document.getElementById(id);
const time = (value) =>
  value
    ? new Date(value).toLocaleTimeString("ja-JP", {
        timeZone: "Asia/Tokyo",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
const list = (items, render, empty, alwaysInclude) => {
  const { shown, total, hidden } = summaryPreview(items, alwaysInclude);
  return total
    ? `<p class="dashboard-muted widget-count">全${total}件${hidden ? ` · ${shown.length}件表示` : ""}</p><ul>${shown.map((item) => `<li>${render(item)}</li>`).join("")}</ul>${hidden ? `<p class="dashboard-muted">残り${hidden}件は右上の「開く」から確認できます。</p>` : ""}`
    : `<p class="dashboard-muted">${empty}</p>`;
};

export function createDashboard({
  getSessionToken,
  getGoogleAccessToken,
  onExpired = () => {},
}) {
  let lessonCards = null, cardImport = null, cardFactory = null, capturedSession = "", lessonNotice = "";
  let lessonEditGeneration = 0;
  let layoutReady = false,
    midnightTimer;
  let user = null,
    epoch = 0,
    layout = defaults(),
    draft = null,
    key = "",
    reader,
    date = dayJst(),
    sort,
    pagePaused = false;
  const cache = new Map(),
    pending = new Map();
  const current = () => draft || layout;
  function message(text) {
    $("dashboard-message").textContent = text;
  }
  function lessonMessage(text){lessonNotice=text;message(text);}
  function clearLessonMessage(){if(lessonNotice&&!lessonCards?.hasEdits()&&$("dashboard-message").textContent===lessonNotice){message("");lessonNotice="";}}
  function invalidate({ keepCards = false } = {}) {
    if (!keepCards) { lessonCards?.destroy(); lessonCards = null; }
    epoch++;
    for (const p of pending.values()) p.controller.abort();
    pending.clear();
    cache.clear();
  }
  function changed() {
    return draft && JSON.stringify(draft) !== JSON.stringify(layout);
  }
  function dismiss() {
    if (lessonCards && !lessonCards.canLeave()) return false;
    if (changed() && !confirm("表示設定の変更を破棄して移動しますか？"))
      return false;
    if (lessonCards?.hasEdits()) { lessonCards.destroy(); lessonCards = null; cache.delete("lessons"); }
    if (draft) {
      draft = null;
      draw();
    }
    return true;
  }
  function updateDate() {
    clearTimeout(midnightTimer);
    date = dayJst();
    midnightTimer = setTimeout(
      rollover,
      Date.parse(date + "T00:00:00+09:00") + 86400000 - Date.now() + 50,
    );
    $("dashboard-date").textContent =
      new Date(`${date}T00:00:00+09:00`).toLocaleDateString("ja-JP", {
        timeZone: "Asia/Tokyo",
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "long",
      }) + " · 日本時間";
  }
  function protectLessonState(generation = lessonEditGeneration) {
    return lessonCards && (lessonCards.hasEdits() || lessonCards.element.contains(document.activeElement) || generation !== lessonEditGeneration);
  }
  function rollover() {
    if (protectLessonState()) { message('日付が変わりました。授業記録の入力を保持しています。保存・確認後に更新してください。'); midnightTimer=setTimeout(rollover,60000); return; }
    invalidate(); updateDate(); if(!pagePaused)draw();
  }
  function placeLessonCards(host){
    const updated=document.createElement('p');updated.className='widget-updated';updated.textContent='取得 '+time(lessonCards.readAt);
    host.setAttribute("aria-busy", "false");
    host.replaceChildren(lessonCards.element,updated);lessonCards.setEditing(!!draft);lessonCards.refreshLayout();
  }
  async function mountLessons() {
    const host=document.querySelector('[data-content="lessons"]'),model=cache.get('lessons')?.data,request=epoch;
    if(!host||!user)return;
    if(lessonCards){placeLessonCards(host);return;}
    if(!model?.rows?.length)return;
    host.setAttribute('aria-busy', 'true');
    cardImport ||= import('./lesson-cards.mjs?v=12-lesson-memo');
    try {
      // Reuse the loaded factory synchronously: a cached refresh must not paint
      // a preparation skeleton between the old cards and their replacement.
      const createHomeLessonCards = cardFactory || (await cardImport).createHomeLessonCards;
      cardFactory = createHomeLessonCards;
      if(request!==epoch||pagePaused||!user||cache.get('lessons')?.data!==model||!current().widgets.includes('lessons'))return;
      if(!lessonCards)lessonCards=createHomeLessonCards(model,{session:capturedSession,getSessionToken,onExpired:expire,reload:()=>load('lessons',true),onNotice:lessonMessage,onStateChange:clearLessonMessage,readAt:cache.get("lessons")?.at});
      const target=document.querySelector('[data-content="lessons"]');
      if(target)placeLessonCards(target);
    } catch(e) { if(request===epoch){host.setAttribute('aria-busy', 'false');host.textContent='授業カードを表示できませんでした。再読み込みしてください。';} }
  }
  function shortcutBody() {
    const paths = current().shortcuts.filter(isListedServicePath);
    return `<div class="dashboard-shortcut-links">${paths.map((path) => {
        const m = MODULES.find((m) => m[0] === path);
        return `<a href="${path}">${icon(m[2])}${m[1]}</a>`;
      })
      .join(
        "",
      )}</div>${paths.length ? "" : '<p class="dashboard-muted">設定からリンクを追加できます。</p>'}`;
  }
  // Small coloured chips for urgency (overdue / today / tomorrow / later).
  function dayAfter(day) {
    const d = new Date(day + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }
  function chip(text, tone = "") {
    return `<span class="status-chip${tone ? " status-chip-" + tone : ""}">${text}</span>`;
  }
  function deadlineChip(deadline) {
    const tone = deadline < date ? "danger" : deadline === date ? "info" : deadline === dayAfter(date) ? "success" : "";
    return (deadline < date ? chip("期限超過", "danger") : "") + chip("締切 " + esc(deadline), tone);
  }
  function body(id, data) {
    if (id === "lessons") return data.unconfigured ? '<p class="dashboard-muted">授業管理の設定でカレンダーを選択してください。</p>' : !data.rows.length ? '<p class="dashboard-muted">今日の予定はありません。</p>' : cardLoading('授業カードを準備中…');
    if (id === "todo") {
      const { planned, due } = todoSummary(data, date);
      return (
        "<h4>今日・持ち越しの予定</h4>" +
        list(
          planned,
          (t) =>
            `<strong>${esc(t.name)}</strong><small class="status-chips">${t.plannedDay < date ? chip("持ち越し", "warning") : ""}${chip("予定 " + esc(t.plannedDay), t.plannedDay === date ? "info" : "")}${t.deadline ? deadlineChip(t.deadline) : ""}</small>`,
          "今日までの未完了予定はありません。",
        ) +
        `<h4>締切の確認（7日以内・期限超過）</h4>${due.some((t) => t.deadline < date) ? `<p class="overdue deadline-alert" role="note">期限超過 ${due.filter((t) => t.deadline < date).length}件（すべて表示）</p>` : ""}` +
        list(
          due,
          (t) =>
            `<strong>${esc(t.name)}</strong><small class="status-chips${t.deadline < date ? " overdue" : ""}">${deadlineChip(t.deadline)}</small>`,
          "対象の締切はありません。",
          (t) => t.deadline <= date,
        )
      );
    }
    if (id === "memo")
      return list(
        data,
        (m) =>
          `<strong>${esc(m.title || "(無題)")}</strong><small>更新 ${esc(metadataDateJst(m.updatedAt))}</small>`,
        "メモはありません。",
      );
    if (id === "materials")
      return list(
        data,
        (m) =>
          `<strong>${esc(m.name)}</strong><small>追加 ${esc(metadataDateJst(m.created_at, { sqliteUtc: true }))}</small>`,
        "教材はありません。",
      );
    return list(
      data,
      (p) =>
        `<strong>${esc(p.name)}</strong><small class="status-chips${p.deadline < date ? " overdue" : ""}">${deadlineChip(p.deadline)}${chip(esc(p.status))}</small>`,
      "未完了の案件はありません。",
      (p) => p.deadline <= date,
    );
  }
  function content(id) {
    if (id === "shortcuts") return shortcutBody();
    if (!user)
      return '<p class="dashboard-muted">ログインすると表示できます。</p>';
    const v = cache.get(id);
    if (v?.error)
      return `<p class="alert" role="alert">${esc(v.error)}</p><button class="btn btn-outline" type="button" data-retry="${id}">再試行</button>`;
    if (!v) return cardLoading();
    return (
      body(id, v.data) + `<p class="widget-updated">更新 ${esc(time(v.at))}</p>`
    );
  }
  function draw(focus) {
    const retainedCards=lessonCards,cardScroll=lessonCards?.scrollPosition()||0;
    if(lessonCards&&!current().widgets.includes("lessons")){lessonCards.destroy();lessonCards=null;}
    sort?.destroy();
    sort = null;
    $("dashboard-editor").hidden = !draft;
    $("dashboard-edit").hidden = !!draft;
    $("dashboard-edit").disabled = !user || !layoutReady;
    $("dashboard-refresh").disabled = !user;
    $("dashboard-catalog").innerHTML =
      Object.entries(WIDGETS)
        .filter(([id]) => !current().widgets.includes(id))
        .map(
          ([id, w]) =>
            `<button class="btn btn-outline" type="button" data-add="${id}">${esc(w.title)}を追加</button>`,
        )
        .join("") || '<p class="dashboard-muted">すべて追加済みです。</p>';
    $("dashboard-shortcuts").innerHTML =
      "<legend>よく使う機能に表示するリンク</legend>" +
      listedModules.map(
        (m) =>
          `<label><input class="check" type="checkbox" value="${m[0]}" ${current().shortcuts.includes(m[0]) ? "checked" : ""}>${m[1]}</label>`,
      ).join("");
    $("dashboard-widgets").innerHTML =
      current()
        .widgets.map((id, index) => {
          const w = WIDGETS[id];
          return `<section class="dashboard-widget card" data-id="${id}" aria-labelledby="widget-title-${id}">${draft ? `<div class="widget-tools"><button type="button" class="btn btn-outline drag-handle" aria-label="${w.title}をドラッグして移動">${icon("bx-move")}移動</button><button class="btn btn-outline" type="button" data-move="${id}" data-step="-1" ${index === 0 ? "disabled" : ""} aria-label="${w.title}を前へ">前へ</button><button class="btn btn-outline" type="button" data-move="${id}" data-step="1" ${index === current().widgets.length - 1 ? "disabled" : ""} aria-label="${w.title}を後へ">後へ</button><button class="btn btn-outline" type="button" data-hide="${id}" aria-label="${w.title}をホームから非表示">非表示</button></div>` : ""}<header><h3 id="widget-title-${id}">${icon(w.icon)}${w.title}</h3>${w.path ? `<a class="widget-link" href="${w.path}" aria-label="${esc(w.title)}の画面を開く">開く ${icon("bx-right-arrow-alt")}</a>` : ""}</header><p class="dashboard-muted widget-description">${w.description}</p><div data-content="${id}" aria-busy="${user && id !== "shortcuts" && !cache.has(id)}">${content(id)}</div></section>`;
        })
        .join("") ||
      '<p class="dashboard-muted">ウィジェットは非表示になっています。設定から追加できます。全機能はメニューから開けます。</p>';
    mountLessons().then(()=>{if(lessonCards&&lessonCards===retainedCards)lessonCards.restoreScroll(cardScroll);});
    if (focus) document.querySelector(focus)?.focus();
    if (draft) enableDrag();
    loadVisible();
  }
  let sortablePromise,
    printing = false;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  reducedMotion.addEventListener("change", () =>
    sort?.option("animation", reducedMotion.matches ? 0 : 150),
  );
  window.addEventListener("beforeprint", () => {
    printing = true;
    sort?.destroy();
    sort = null;
  });
  window.addEventListener("afterprint", () => {
    printing = false;
    if (draft && !pagePaused) enableDrag();
  });
  async function enableDrag() {
    const request = epoch;
    try {
      sortablePromise ||= import("./vendor/Sortable-1.15.6.min.js");
      await sortablePromise;
      if (!draft || pagePaused || printing || request !== epoch || sort) return;
      sort = new window.Sortable($("dashboard-widgets"), {
        forceFallback: true,
        fallbackOnBody: true,
        fallbackTolerance: 4,
        handle: ".drag-handle",
        draggable: ".dashboard-widget",
        animation: reducedMotion.matches ? 0 : 150,
        delay: 150,
        delayOnTouchOnly: true,
        onEnd() {
          if (!draft) return;
          draft.widgets = [
            ...$("dashboard-widgets").querySelectorAll("[data-id]"),
          ].map((n) => n.dataset.id);
          message("順序を変更しました。配置を保存すると確定します。");
          draw(`[data-id="${draft.widgets[0]}"] .drag-handle`);
        },
      });
    } catch {
      message("ドラッグを利用できません。「前へ」「後へ」で並べ替えできます。");
    }
  }
  function patchContent(id) {
    const el = document.querySelector(`[data-content="${id}"]`);
    if (el) {
      if (id === 'lessons' && cardFactory && cache.get(id)?.data?.rows?.length) {
        mountLessons();
        return;
      }
      el.innerHTML = content(id);
      el.setAttribute("aria-busy", "false");
      if(id==="lessons")mountLessons();
    }
  }
  async function load(id, force = false) {
    if(id==="lessons"&&lessonCards){
      if(lessonCards.hasEdits()||lessonCards.element.contains(document.activeElement)){if(force)lessonMessage("授業記録の入力を保持しています。保存・確認後に更新してください。");return;}
    }
    if (
      !user ||
      !layoutReady ||
      pagePaused ||
      id === "shortcuts" ||
      pending.has(id)
    )
      return;
    if (!force && cache.has(id)) return;
    const controller = new AbortController(),
      request = epoch,
      requestedDay = date,
      requestedLessonGeneration = lessonEditGeneration;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, id === "lessons" ? 60000 : 20000);
    pending.set(id, { controller });
    const el = document.querySelector(`[data-content="${id}"]`);
    if (el) {
      el.setAttribute("aria-busy", "true");
      if (!cache.get(id)?.data) el.innerHTML = cardLoading();
      else if (!el.querySelector('[data-refresh-status]')) el.insertAdjacentHTML('beforeend', '<p data-refresh-status role="status">更新中…</p>');
    }
    let abortHandler;
    const aborted = new Promise((_, reject) => {
      abortHandler = () => reject(new DOMException("aborted", "AbortError"));
      controller.signal.addEventListener("abort", abortHandler, { once: true });
    });
    try {
      const data = await Promise.race([
        reader(id, date, controller.signal),
        aborted,
      ]);
      if (
        request !== epoch ||
        controller.signal.aborted ||
        !current().widgets.includes(id)
      )
        return;
      if (requestedDay !== dayJst()) {
        // Every widget can finish across midnight. Keep the old-day lesson
        // controller if the user edited it while ANY of these reads was pending.
        if (protectLessonState(requestedLessonGeneration)) {
          el?.querySelector('[data-refresh-status]')?.remove();
          el?.setAttribute('aria-busy', 'false');
          lessonMessage('日付が変わりました。授業記録の入力を保持しています。保存・確認後に更新してください。');
          clearTimeout(midnightTimer);
          midnightTimer = setTimeout(rollover, 60000);
          return;
        }
        invalidate();
        updateDate();
        draw();
        return;
      }
      if(id === "lessons" && protectLessonState(requestedLessonGeneration)) {
        el?.querySelector('[data-refresh-status]')?.remove();
        el?.setAttribute('aria-busy', 'false');
        lessonMessage('授業記録の入力を保持しています。保存・確認後に更新してください。');
        return;
      }
      if(id === "lessons"){lessonCards?.destroy();lessonCards=null;}
      cache.set(id, { data, at: Date.now() });
      patchContent(id);
    } catch (e) {
      if (request === epoch && (!controller.signal.aborted || timedOut)) {
        if(e.status !== 401 && id === 'lessons' && protectLessonState(requestedLessonGeneration)) {
          el?.querySelector('[data-refresh-status]')?.remove();
          el?.setAttribute('aria-busy', 'false');
          lessonMessage('更新できませんでした。授業記録の入力を保持しています。保存・確認後に更新してください。');
          return;
        }
        if(id === "lessons"){lessonCards?.destroy();lessonCards=null;}
        cache.set(id, {
          error: timedOut
            ? "取得に時間がかかっています。再試行できます。"
            : e.message,
        });
        patchContent(id);
        if (e.status === 401) expire();
      }
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener("abort", abortHandler);
      if (pending.get(id)?.controller === controller) pending.delete(id);
    }
  }
  function loadVisible() {
    for (const id of cache.keys())
      if (!current().widgets.includes(id)) cache.delete(id);
    for (const [id, p] of pending)
      if (!current().widgets.includes(id)) {
        p.controller.abort();
        pending.delete(id);
        cache.delete(id);
      }
    for (const id of current().widgets) load(id);
  }
  function expire() {
    invalidate();
    user = null;
    draft = null;
    key = "";
    onExpired();
    message("ログイン状態が変わりました。再読み込みしてログインしてください。");
    draw();
  }
  async function signedIn(info) {
    if(user?.email===info.email&&capturedSession===getSessionToken())return;
    invalidate();
    const request = epoch;
    layoutReady = false;
    user = info;
    draft = null;
    key = "";
    layout = defaults();
    updateDate();
    capturedSession=getSessionToken();
    const session=capturedSession,readSummary=createReader({session,googleToken:getGoogleAccessToken});
    reader=async(id,day,signal)=>{
      const data=await readSummary(id,day,signal);
      if(id!=="lessons")return data;
      const api=lessonApi({session,isCurrent:()=>session===getSessionToken()&&user?.email===info.email,signal,onUnauthorized:()=>{if(session===getSessionToken()&&user?.email===info.email)expire();}});
      return homeLessonModel(data,day,{api,googleToken:getGoogleAccessToken,signal});
    };
    draw();
    try {
      const hash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(info.email),
          ),
        ),
      )
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      if (request !== epoch) return;
      key = "works-home-dashboard-v1:" + hash;
      const loaded = readLayout(localStorage, key);
      layout = loaded.layout;
      layoutReady = true;
      message(loaded.error);
      draw();
    } catch {
      if (request === epoch) {
        layoutReady = true;
        message("配置の保存を利用できません。この画面内では編集できます。");
        draw();
      }
    }
  }
  function signedOut() {
    invalidate();
    user = null;
    key = "";
    draft = null;
    layout = defaults();
    message("");
    draw();
  }
  $("dashboard-edit").onclick = () => {
    if (!user || draft) return;
    $("home-settings-modal").close();
    if(lessonCards?.hasEdits()){lessonMessage("先に授業記録を保存・確認してください。入力は保持しています。");return;}
    draft = structuredClone(layout);
    draw("#dashboard-save");
    message("編集中です。変更は配置を保存するまで確定しません。");
  };
  $("dashboard-cancel").onclick = () => {
    draft = null;
    draw("#open-home-settings");
    message("配置の変更を取り消しました。");
  };
  $("dashboard-save").onclick = () => {
    if (!draft || !user || !layoutReady) return;
    try {
      if (!key) throw new Error();
      const next = validateLayout(draft);
      localStorage.setItem(key, JSON.stringify(next));
      layout = next;
      draft = null;
      draw("#open-home-settings");
      message("このユーザー・ブラウザの配置を保存しました。");
    } catch {
      message(
        "配置を保存できませんでした。変更は編集中のままです。再試行するかキャンセルできます。",
      );
    }
  };
  $("dashboard-reset").onclick = () => {
    if (
      draft &&
      confirm(
        "初期のウィジェット配置とショートカットに戻しますか？業務データは変更されません。「配置を保存」で確定します。",
      )
    ) {
      draft = defaults();
      draw("#dashboard-save");
      message("初期配置を編集中です。保存すると確定します。");
    }
  };
  $("dashboard-refresh").onclick = () => {
    if (!user) return;
    $("home-settings-modal").close();
    if(lessonCards?.hasEdits()){lessonMessage("授業記録の入力を保持しています。保存・確認後に更新してください。");for(const id of current().widgets)if(id!=="lessons")load(id,true);return;}
    if (date !== dayJst()) {
      if(lessonCards?.hasEdits()){message("日付が変わりました。授業記録の入力を保持しています。");return;}
      invalidate();
      updateDate();
      draw();
    } else for (const id of current().widgets) load(id, true);
  };
  $("dashboard-catalog").onclick = (e) => {
    const id = e.target.closest("[data-add]")?.dataset.add;
    if (draft && WIDGETS[id] && !draft.widgets.includes(id)) {
      draft.widgets.push(id);
      draw(`[data-id="${id}"] .drag-handle`);
      message(`${WIDGETS[id].title}を追加しました。保存すると確定します。`);
    }
  };
  $("dashboard-shortcuts").onchange = (e) => {
    if (draft && listedModules.some(([path]) => path === e.target.value)) {
      // Keep temporarily hidden choices so restoring the menu restores them too.
      draft.shortcuts = MODULES.filter(([path]) =>
        isListedServicePath(path)
          ? $("dashboard-shortcuts").querySelector(`input[value="${path}"]`).checked
          : draft.shortcuts.includes(path),
      ).map(([path]) => path);
      const el = document.querySelector('[data-content="shortcuts"]');
      if (el) el.innerHTML = shortcutBody();
    }
  };
  $("dashboard-widgets").onclick = (e) => {
    const retry = e.target.closest("[data-retry]");
    if (retry) {
      load(retry.dataset.retry, true);
      return;
    }
    if (!draft) return;
    const hide = e.target.closest("[data-hide]");
    if (hide) {
      draft.widgets = draft.widgets.filter((id) => id !== hide.dataset.hide);
      draw("#dashboard-save");
      message("ホームから非表示にしました。元のデータは変更されません。");
      return;
    }
    const move = e.target.closest("[data-move]");
    if (move) {
      const i = draft.widgets.indexOf(move.dataset.move),
        j = i + Number(move.dataset.step);
      if (i < 0 || j < 0 || j >= draft.widgets.length) return;
      [draft.widgets[i], draft.widgets[j]] = [
        draft.widgets[j],
        draft.widgets[i],
      ];
      draw(`[data-id="${move.dataset.move}"] .drag-handle`);
      message(`${WIDGETS[move.dataset.move].title}の順序を変更しました。`);
    }
  };
  document.addEventListener(
    "click",
    (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target.closest("a[href]");
      if (
        link && !link.hasAttribute("download") &&
        (!link.target || ["_self","_parent","_top"].includes(link.target.toLowerCase())) &&
        link.origin === location.origin &&
        link.pathname !== "/" &&
        !dismiss()
      )
        e.preventDefault();
    },
    true,
  );
  // Keep a monotonic edit fence even after blur/autosave clears dirty and
  // pending state. Programmatic render assignments do not emit input/change.
  for (const type of ['input', 'change']) $("dashboard-widgets").addEventListener(type, event => {
    if (event.target.matches('input, textarea, select') && event.target.closest('.home-lesson-cards')) lessonEditGeneration++;
  }, true);
  $("dashboard-widgets").addEventListener('home-lesson-discard-reload',()=>{
    lessonCards?.destroy();lessonCards=null;cache.delete('lessons');load('lessons',true);
  });
  $("dashboard-widgets").addEventListener("home-lesson-navigate", (event) => {
    const {calendarId, eventId, day} = event.detail || {};
    if (!calendarId || !eventId || !day || !dismiss()) return;
    const link = document.createElement("a");
    link.href = "/tutor/?" + new URLSearchParams({record_date:day, student_calendar:calendarId, student_event:eventId});
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
  });
  window.addEventListener("beforeunload", (e) => {
    if (changed() || lessonCards?.hasEdits()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  window.addEventListener("pagehide", () => {
    pagePaused = true;
    clearTimeout(midnightTimer);
    invalidate({keepCards:!!lessonCards?.hasEdits()});
    lessonCards?.pause();
    sort?.destroy();
    sort = null;
    $("dashboard-widgets").replaceChildren();
  });
  window.addEventListener("pageshow", () => {
    if (pagePaused) {
      pagePaused = false;
      if(lessonCards?.session!==getSessionToken()){lessonCards?.destroy();lessonCards=null;}
      lessonCards?.resume();
      if(!lessonCards?.hasEdits())updateDate();
      draw();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !user) return;
    if (date !== dayJst()) {
      if(lessonCards?.hasEdits()){message("日付が変わりました。授業記録の入力を保持しています。");return;}
      invalidate();
      updateDate();
      draw();
    } else
      for (const id of current().widgets) {
        const v = cache.get(id);
        if (v?.at && Date.now() - v.at > 60000) load(id, true);
      }
  });
  window.addEventListener("storage", (e) => {
    if (e.key === "works_session_token" || e.key === null) {
      expire();
    } else if (key && e.key === key) {
      message(
        "別タブで配置が変わりました。再読み込みすると反映されます。現在の編集中設定は保持しています。",
      );
    }
  });
  $("home-settings-modal").addEventListener("close", () => {
    if (!draft) $("open-home-settings").focus();
  });
  updateDate();
  draw();
  return {
    signedIn,
    signedOut,
    canLeave: dismiss,
    clear: () => {
      invalidate();
      user = null;
      draft = null;
      draw();
    },
  };
}

