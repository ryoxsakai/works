import { J_GRAMMAR_SERIES, GRAMMAR_1000_KEY, GRAMMAR_1000_TITLE, fixedGrammarUnitLabels } from "../shared/print-grammar-j.mjs";
import { combineJGrammarBChoices } from "./j-combination.mjs?v=1";
import { WORD2_BOOKS, WORD2_QUESTION_COUNT, fillWord2Sheet, word2MaxScore, word2Ranges } from "./word2.mjs?v=blank-2";
import { connectResidentPrint, printCurrentSheets } from "./host-print.mjs?v=resident-print-1";
import { setUserAvatar } from "../shared/avatar.mjs";
import {
  watchAuth,
  signIn,
  signOutUser,
  getSessionToken,
  isStandaloneHomeScreenApp,
} from "../shared/auth.js?v=15";

const API_BASE = "/api";
const STATE_KEY = "works_print_state";
const SHEET_TEXT_KEY = "works_print_sheet_text";
const ROWS_PER_COLUMN = 25;
const WORD_MAX = 100;
const GRAMMAR_MAX = 100;
const FIXED_GRAMMAR_SERIES = new Map([
  ["random-review-basic", ["ランダム総点検", "基礎編"]],
  ["random-review-advanced", ["ランダム総点検", "難関大編"]],
  ["grammar-final-standard", ["英文法ファイナル", "標準編"]],
  ["grammar-final-advanced", ["英文法ファイナル", "難関大編"]],
  ...Array.from(J_GRAMMAR_SERIES, ([key, label]) => [key, label.split(" ")]),
  [GRAMMAR_1000_KEY, [GRAMMAR_1000_TITLE]],
]);
const DEFAULT_GRAMMAR_SERIES = FIXED_GRAMMAR_SERIES.keys().next().value;
const FIXED_TESTS = Array.from({ length: 10 }, (_, i) => String(i + 1).padStart(2, "0"));
const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];

const els = {
  signedOut: document.querySelector("#signed-out"),
  signedIn: document.querySelector("#signed-in"),
  userBar: document.querySelector(".user-bar"),
  signInBtn: document.querySelector("#sign-in"),
  signOutBtn: document.querySelector("#sign-out"),
  userAvatar: document.querySelector("#user-avatar"),
  userAvatarFallback: document.querySelector("#user-avatar-fallback"),
  authError: document.querySelector("#auth-error"),
  actionError: document.querySelector("#action-error"),
  modeTabs: document.querySelectorAll("[data-mode]"),
  wordForm: document.querySelector('[data-mode-panel="word1"]'),
  word2Form: document.querySelector('[data-mode-panel="word2"]'),
  grammarForm: document.querySelector('[data-mode-panel="grammar1"]'),
  grammar2Form: document.querySelector('[data-mode-panel="grammar2"]'),
  preview: document.querySelector("#preview"),
  previewMeta: document.querySelector("#preview-meta"),
  editSheetText: document.querySelector("#edit-sheet-text"),
  sheetTextDialog: document.querySelector("#sheet-text-dialog"),
  sheetTextTitle: document.querySelector("#sheet-text-title"),
  sheetTextName: document.querySelector("#sheet-text-name"),
  printBtn: document.querySelector("#print-btn"),
  pageSizeStyle: document.querySelector("#page-size-style"),
};

// --- 状態(フォームの選択内容はブラウザに覚えておき、次回も同じ条件から始める) ---

const state = loadState();

function loadState() {
  const defaults = {
    mode: "word1",
    word1: { seed: newSeed(), book: "", scopes: {}, scope: "range", sections: null, from: "", to: "", count: 50, direction: "spell", order: "seq", withAnswer: true },
    word2: { book: "target-head", range: "01", withAnswer: true },
    grammar1: { seed: newSeed(), book: "", units: null, count: 20, order: "seq", paper: "A4", withAnswer: true },
    grammar2: { series: DEFAULT_GRAMMAR_SERIES, test: "01", paper: "A4", withAnswer: true },
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    if (!saved) return defaults;
    const word1 = { ...defaults.word1, seed: saved.seed ?? defaults.word1.seed, ...saved.word1 };
    delete word1.target; // 旧バージョンで保存された派生語の選択は引き継がない。
    return {
      ...defaults,
      mode: saved.mode ?? defaults.mode,
      word1,
      word2: { ...defaults.word2, ...saved.word2 },
      grammar1: { ...defaults.grammar1, seed: saved.seed ?? defaults.grammar1.seed, ...saved.grammar1 },
      grammar2: { ...defaults.grammar2, ...saved.grammar2 },
    };
  } catch {
    return defaults;
  }
}

function saveState() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // 保存できなくても動作には影響しない
  }
}

function newSeed() {
  return Math.floor(Math.random() * 2 ** 31);
}

// --- シード付き乱数。同じシードなら、プレビュー・印刷・問題と解答で同じ並びになる ---

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(items, seed) {
  const rng = mulberry32(seed);
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 母集団からn問を選ぶ。全件より少ないときは無作為に抜き出し、
// 「出題順」ならそれを元の順番(No順)に並べ直す。
function pickQuestions(pool, n, order, seed) {
  const count = Math.min(n, pool.length);
  if (order === "seq" && count === pool.length) return pool.slice();
  const indexed = pool.map((item, index) => ({ item, index }));
  const picked = shuffled(indexed, seed).slice(0, count);
  if (order === "seq") picked.sort((a, b) => a.index - b.index);
  return picked.map((p) => p.item);
}

// --- API ---

const apiCache = new Map();

async function apiGet(path, { cache = true } = {}) {
  if (cache && apiCache.has(path)) return apiCache.get(path);
  const token = getSessionToken();
  if (!token) throw new Error("not signed in");
  const res = await fetch(API_BASE + path, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    await signOutUser();
    window.location.reload();
    throw new Error("セッションが切れました。再度ログインしてください。");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "テストのデータを取得できませんでした。");
  }
  const data = await res.json();
  if (cache) apiCache.set(path, data);
  return data;
}

// --- ユーティリティ ---

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function h(tag, className, html) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (html != null) el.innerHTML = html;
  return el;
}

function showError(err) {
  els.actionError.classList.remove("info");
  els.actionError.textContent = err ? err.message || String(err) : "";
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// --- 紙面の共通部品 ---

function setPageOrientation(orientation, size = "A4") {
  els.pageSizeStyle.textContent = `@page { size: ${size} ${orientation}; margin: 0; }`;
}

// 出題条件だけを識別子にする。用紙・解答の有無・シャッフルでは編集内容を失わない。
let sheetTextAccount = "";
const sheetTextFallback = new Map();
let activeSheetText = null;
let sheetTextEdit = null;

function getSheetText(identity, title) {
  const key = JSON.stringify(identity);
  let saved = sheetTextFallback.get(key);
  if (!saved && sheetTextAccount) {
    try {
      const entries = JSON.parse(localStorage.getItem(sheetTextAccount) || "{}");
      saved = entries?.[key];
    } catch { /* localStorage unavailable */ }
  }
  return {
    key, title,
    values: { title: normalizeSheetText(saved?.title, 48), name: normalizeSheetText(saved?.name, 28) },
  };
}

function normalizeSheetText(value, limit) {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim()).slice(0, limit).join("");
}

function rememberSheetText(key, values) {
  sheetTextFallback.delete(key);
  sheetTextFallback.set(key, values);
  if (sheetTextFallback.size > 100) sheetTextFallback.delete(sheetTextFallback.keys().next().value);
  if (!sheetTextAccount) return;
  try {
    const parsed = JSON.parse(localStorage.getItem(sheetTextAccount) || "{}");
    const entries = new Map(Object.entries(parsed ?? {}));
    entries.delete(key);
    if (values.title || values.name) entries.set(key, values);
    while (entries.size > 100) entries.delete(entries.keys().next().value);
    if (entries.size) localStorage.setItem(sheetTextAccount, JSON.stringify(Object.fromEntries(entries)));
    else localStorage.removeItem(sheetTextAccount);
  } catch { /* keep the value for this visit if storage is unavailable */ }
}

function sheetEditable(node, field, label) {
  node.dataset.sheetEdit = field;
  node.tabIndex = 0;
  node.setAttribute("role", "button");
  node.setAttribute("aria-label", label);
  node.title = "ダブルクリックで編集";
  return node;
}

function fitSheetText() {
  for (const value of els.preview.querySelectorAll(".sheet-edit-fit")) {
    const text = value.firstElementChild;
    if (!text) continue;
    text.style.removeProperty("font-size");
    text.style.removeProperty("transform");
    const style = getComputedStyle(value);
    const available = value.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
    const length = text.offsetWidth;
    if (!available || length <= available) continue;
    const minimum = value.dataset.sheetEdit === "title" ? 12 : 9;
    text.style.fontSize = `${Math.max(minimum, parseFloat(getComputedStyle(text).fontSize) * available / length)}px`;
    if (text.offsetWidth > available) text.style.transform = `scaleX(${available / text.offsetWidth})`;
  }
}

function openSheetText(field, trigger) {
  if (!activeSheetText || els.printBtn.disabled || els.sheetTextDialog.open) return;
  sheetTextEdit = { key: activeSheetText.key, trigger };
  els.sheetTextTitle.placeholder = activeSheetText.title;
  els.sheetTextTitle.value = activeSheetText.values.title;
  els.sheetTextName.value = activeSheetText.values.name;
  els.sheetTextDialog.showModal();
  const input = field === "name" ? els.sheetTextName : els.sheetTextTitle;
  input.focus();
  input.select();
}

els.editSheetText.addEventListener("click", () => openSheetText("title", els.editSheetText));
els.preview.addEventListener("dblclick", (event) => {
  const node = event.target.closest("[data-sheet-edit]");
  if (!node) return;
  event.preventDefault();
  window.getSelection()?.removeAllRanges();
  openSheetText(node.dataset.sheetEdit, node);
});
els.preview.addEventListener("keydown", (event) => {
  const node = event.target.closest("[data-sheet-edit]");
  if (!node || !["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  openSheetText(node.dataset.sheetEdit, node);
});
els.sheetTextDialog.querySelector("#sheet-text-reset").addEventListener("click", () => {
  els.sheetTextTitle.value = "";
  els.sheetTextName.value = "";
  els.sheetTextDialog.querySelector("form").requestSubmit();
});
els.sheetTextDialog.querySelector("#sheet-text-cancel").addEventListener("click", () => els.sheetTextDialog.close());
els.sheetTextDialog.addEventListener("close", () => {
  if (sheetTextEdit?.trigger.isConnected) sheetTextEdit.trigger.focus();
  sheetTextEdit = null;
});
els.sheetTextDialog.querySelector("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!sheetTextEdit || activeSheetText?.key !== sheetTextEdit.key || els.printBtn.disabled) {
    els.sheetTextDialog.close();
    return;
  }
  const key = sheetTextEdit.key;
  const field = sheetTextEdit.trigger.dataset.sheetEdit;
  const title = normalizeSheetText(els.sheetTextTitle.value, 48);
  const name = normalizeSheetText(els.sheetTextName.value, 28);
  rememberSheetText(key, { title: title === activeSheetText.title ? "" : title, name });
  els.sheetTextDialog.close();
  await render();
  if (activeSheetText?.key === key && !els.printBtn.disabled) {
    (field ? els.preview.querySelector(`[data-sheet-edit="${field}"]`) : els.editSheetText)?.focus();
  }
});

// 1枚目のヘッダー: 左上に教材名、右上に実施日・クラス・氏名・得点の記入欄
function sheetHeader({ title, subtitle, total, isAnswer, continued, sheetText }) {
  const head = h("header", "sheet-head");
  const titleBox = h("div", "sheet-title");
  const heading = h("h1");
  const customTitle = sheetText?.values.title;
  const titleText = sheetEditable(h("span", "sheet-edit-title"), "title", `テスト名を編集：${customTitle || title}`);
  if (customTitle) {
    heading.classList.add("has-custom-title");
    titleText.classList.add("sheet-edit-fit");
    const text = h("span");
    text.textContent = customTitle;
    titleText.append(text);
  } else {
    titleText.textContent = title;
  }
  heading.append(titleText);
  if (isAnswer) heading.append(" ", h("span", "answer-badge", "解答"));
  titleBox.append(heading);
  if (subtitle) titleBox.append(h("p", null, escapeHtml(subtitle)));
  head.append(titleBox);

  if (continued) {
    head.classList.add("is-continued");
    return head;
  }
  if (!isAnswer) {
    head.append(
      h(
        "div",
        "sheet-fields",
        `<div class="sf sf-date"><span>実施日</span><b>　　月　　日</b></div>
         <div class="sf sf-class"><span>クラス</span><b></b></div>
         <div class="sf sf-name"><span>氏名</span><b></b></div>
         <div class="sf sf-score"><span>得点</span><b><i></i>/ ${total}</b></div>`
      )
    );
    const field = sheetEditable(head.querySelector(".sf-name > b"), "name", "生徒名を編集");
    const name = sheetText?.values.name;
    if (name) {
      field.classList.add("sheet-edit-fit");
      field.setAttribute("aria-label", `生徒名を編集：${name}`);
      const text = h("span");
      text.textContent = name;
      field.append(text);
    }
  }
  return head;
}

function makeSheet(orientation, paper = "A4") {
  const sheet = h("section", `sheet sheet-${orientation}${paper === "A3" ? " sheet-a3" : ""}`);
  const body = h("div", "sheet-body");
  return { sheet, body };
}

// プレビューでは用紙を実寸で組んだうえで、画面幅に合わせて縮小表示する。
// transformはレイアウト(高さの計測)に影響しないので、ページ送りの判定は実寸で行える。
function mountSheet(sheet) {
  sheet.append(h("footer", "sheet-footer", "担当：酒井"));
  const frame = h("div", "sheet-frame");
  frame.append(sheet);
  els.preview.append(frame);
  return frame;
}

function fitPreview() {
  fitSheetText();
  const frames = els.preview.querySelectorAll(".sheet-frame");
  const style = getComputedStyle(els.preview);
  const available = Math.max(1, els.preview.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
  frames.forEach((frame) => {
    const sheet = frame.firstElementChild;
    const scale = Math.min(1, available / sheet.offsetWidth);
    sheet.style.transform = `scale(${scale})`;
    frame.style.width = `${sheet.offsetWidth * scale}px`;
    frame.style.height = `${sheet.offsetHeight * scale}px`;
  });
}

// Measure the unscaled text block, not the scroll area of the centered cell.
function fitWordSheets() {
  let pending = Array.from(els.preview.querySelectorAll(".word-cell-text"))
    .filter((text) => text.textContent)
    .map((text) => ({ text, cell: text.parentElement }));
  // Restore the defaults before remeasuring (font load or print-media change).
  for (const { cell } of pending) cell.style.removeProperty("font-size");
  for (const item of pending) item.size = parseFloat(getComputedStyle(item.cell).fontSize);
  // Batch reads and writes so a long sheet does not force layout for every cell.
  for (;;) {
    pending = pending.filter(({ text, cell, size }) =>
      size > 5 && (text.offsetHeight > cell.clientHeight || text.scrollWidth > text.clientWidth));
    if (!pending.length) break;
    for (const item of pending) {
      item.size = Math.max(5, item.size - 0.25);
      item.cell.style.fontSize = `${item.size}px`;
    }
  }
}

function wordCell(className, value) {
  const cell = h("div", className);
  const text = h("span", "word-cell-text");
  text.textContent = value ?? "";
  cell.append(text);
  return cell;
}

function renderEmpty(message) {
  els.preview.innerHTML = "";
  els.preview.append(h("p", "preview-empty", escapeHtml(message)));
  els.previewMeta.textContent = "";
  els.printBtn.disabled = true;
  els.editSheetText.disabled = true;
}

// --- 単語Ⅰ ---

let wordBooks = [];

function wordLayout(n) {
  const cols = Math.max(1, Math.ceil(n / ROWS_PER_COLUMN));
  return { cols, orientation: n > 50 ? "landscape" : "portrait" };
}

function entryLabel(e) {
  return e.sub_no > 0 ? `${e.no}-${e.sub_no}` : String(e.no);
}

function buildWordSheet({ book, questions, s, isAnswer, rangeLabel, sheetText }) {
  const { cols, orientation } = wordLayout(questions.length);
  const { sheet, body } = makeSheet(orientation);
  const directionLabel = s.direction === "spell" ? "スペル出題" : "意味出題";
  sheet.append(
    sheetHeader({
      title: book.name,
      sheetText,
      subtitle: `${rangeLabel}　${directionLabel}　${questions.length}問`,
      total: questions.length,
      isAnswer,
    })
  );
  body.classList.add("word-grid");
  body.style.setProperty("--cols", cols);
  for (let c = 0; c < cols; c++) {
    const col = h("div", "word-col");
    col.style.setProperty("--rows", ROWS_PER_COLUMN);
    for (let r = 0; r < ROWS_PER_COLUMN; r++) {
      const i = c * ROWS_PER_COLUMN + r;
      const q = questions[i];
      if (!q) {
        col.append(h("div", "word-row is-empty"));
        continue;
      }
      const prompt = s.direction === "spell" ? q.meaning : q.headword;
      const answer = s.direction === "spell" ? q.headword : q.meaning;
      const row = h("div", "word-row");
      row.append(h("div", "wr-no", String(i + 1)));
      row.append(wordCell("wr-q", prompt));
      row.append(wordCell("wr-a", isAnswer ? answer : ""));
      col.append(row);
    }
    body.append(col);
  }
  sheet.append(body);
  return sheet;
}

async function initWordForm() {
  wordBooks = await apiGet("/print/word-books");
  const select = els.wordForm.elements.book;
  select.innerHTML = wordBooks
    .map((b) => `<option value="${b.id}">${escapeHtml(b.name)}（No.${b.min_no ?? "-"}〜${b.max_no ?? "-"}）</option>`)
    .join("");
  const s = state.word1;
  if (!wordBooks.some((b) => String(b.id) === String(s.book))) {
    s.book = wordBooks[0] ? String(wordBooks[0].id) : "";
    s.from = "";
    s.to = "";
    s.sections = null;
  }
  applyWordScope(wordBooks.find((b) => String(b.id) === String(s.book)));
}

const formatSection = (number) => String(number).padStart(2, "0");

function wordSections(book) {
  if (!book?.min_no || !book.max_no) return [];
  const first = Math.ceil(book.min_no / 100);
  const last = Math.ceil(book.max_no / 100);
  // 範囲のパラメーターはD1のクエリ上限まで。大きな教材は番号指定で扱う。
  if (first < 1 || last - first >= 48 || last > 9999) return [];
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

function showWordScope(book) {
  els.wordForm.querySelectorAll("[data-word-scope]").forEach((el) => {
    el.hidden = el.dataset.wordScope !== state.word1.scope;
  });
  els.wordForm.querySelector('[value="sections"]').disabled = wordSections(book).length === 0;
}

function applyWordScope(book, { reset = false } = {}) {
  const s = state.word1;
  if (reset) {
    const saved = s.scopes?.[s.book];
    s.scope = saved?.scope ?? s.scope;
    s.from = saved?.from ?? book?.min_no ?? "";
    s.to = saved?.to ?? book?.max_no ?? "";
    s.sections = saved?.sections ?? null;
  }
  if (s.from === "") s.from = book?.min_no ?? "";
  if (s.to === "") s.to = book?.max_no ?? "";
  const sections = wordSections(book);
  if (s.scope !== "sections" || sections.length === 0) s.scope = "range";
  s.sections = Array.isArray(s.sections)
    ? sections.filter((no) => s.sections.includes(no))
    : sections;
  els.wordForm.querySelector(".section-checklist").innerHTML = sections.map((no) => {
    const from = Math.max(book.min_no, (no - 1) * 100 + 1);
    const to = Math.min(book.max_no, no * 100);
    return `<label><input type="checkbox" name="sections" value="${no}" ${s.sections.includes(no) ? "checked" : ""} />
      Section ${formatSection(no)} <small>No.${from}–${to}</small></label>`;
  }).join("");
  writeForm(els.wordForm, s);
  showWordScope(book);
}

function saveWordScope() {
  const s = state.word1;
  if (!s.book) return;
  s.scopes = { ...s.scopes, [s.book]: { scope: s.scope, sections: s.sections, from: s.from, to: s.to } };
}

function sectionLabel(sections) {
  const groups = [];
  for (const no of sections) {
    const group = groups.at(-1);
    if (group && no === group[1] + 1) group[1] = no;
    else groups.push([no, no]);
  }
  return `Section ${groups.map(([first, last]) =>
    first === last ? formatSection(first) : `${formatSection(first)}–${formatSection(last)}`).join(", ")}`;
}

async function renderWord(isCurrent) {
  const s = state.word1;
  const book = wordBooks.find((b) => String(b.id) === String(s.book));
  if (!book) return renderEmpty("単語帳が登録されていません。");

  const from = clampInt(s.from, 1, 999999, book.min_no ?? 1);
  const to = clampInt(s.to, 1, 999999, book.max_no ?? from);
  const bySections = s.scope === "sections";
  const summary = els.wordForm.querySelector(".form-summary");
  if (bySections && s.sections.length === 0) {
    summary.textContent = "";
    return renderEmpty("セクションを1つ以上選んでください。");
  }
  if (!bySections && from > to) {
    summary.textContent = "";
    return renderEmpty("終了Noには開始No以上の番号を指定してください。");
  }
  const params = new URLSearchParams({ target: "head" });
  if (bySections) params.set("sections", s.sections.join(","));
  else {
    params.set("from", from);
    params.set("to", to);
  }
  const pool = await apiGet(`/print/word-books/${book.id}/entries?${params}`);
  if (!isCurrent()) return;
  const n = clampInt(s.count, 1, WORD_MAX, 50);
  const questions = pickQuestions(pool, n, s.order, s.seed);

  summary.textContent =
    `範囲内の該当 ${pool.length} 件から ${questions.length} 問を出題します。` +
    (questions.length < n ? "（範囲内の件数が出題数より少ないため、全件を出題）" : "");
  if (questions.length === 0) return renderEmpty("指定の範囲に該当する単語がありません。");

  const sheetText = activeSheetText = getSheetText(["word1", String(book.id), bySections ? [...s.sections].sort((a, b) => a - b) : [from, to], bySections, s.direction, n], book.name);
  const rangeLabel = bySections ? sectionLabel(s.sections) : `No.${from}〜${to}`;
  const { orientation } = wordLayout(questions.length);
  setPageOrientation(orientation);
  els.preview.innerHTML = "";
  const sheets = [buildWordSheet({ book, questions, s, isAnswer: false, rangeLabel, sheetText })];
  if (s.withAnswer) sheets.push(buildWordSheet({ book, questions, s, isAnswer: true, rangeLabel, sheetText }));
  sheets.forEach(mountSheet);
  fitWordSheets();
  if (document.fonts?.status === "loading") {
    void document.fonts.ready.then(() => {
      if (isCurrent()) fitWordSheets();
    });
  }
  fitPreview();
  els.previewMeta.textContent = `A4${orientation === "portrait" ? "縦" : "横"}・${questions.length}問（${s.withAnswer ? "問題＋解答" : "問題のみ"}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

// --- 文法Ⅰ ---

let grammarBooks = [];

// 問題文の記法: 改行はそのまま改行、[u]…[/u] は下線。 ( ) は手書き用の空欄。
// 正誤問題では下線部に①②③…の番号を自動で振る。
function formatQuestionText(text, numberUnderlines, grammar1000 = false) {
  if (grammar1000) {
    // Legacy single-line underline markup from this series. The common
    // formatter escapes the text before introducing any markup.
    text = text.replace(/(?<!_)__([^_\n]+)__(?!_)/g, (_, body) => '[[u:' + body + ']]');
  }
  const initials = grammar1000 ? /[（(](?:[ \t\u3000]+([a-zA-Z])[ \t\u3000]*|([a-zA-Z])[ \t\u3000]+)[)）]/g : /$^/g;
  let k = 0;
  return escapeHtml(text)
    .replace(/\[u\]([\s\S]*?)\[\/u\]|\[\[u(10|[1-9a-j])?:([\s\S]*?)\]\]/g, (_, original, number, marked) => {
      const alpha = number && /^[a-j]$/.test(number);
      const idx = number && !alpha ? Number(number) - 1 : k;
      const label = (number || (original !== undefined && numberUnderlines))
        ? `<span class="u-no">${alpha ? `(${number})` : choiceLabel(idx)}</span>` : "";
      k++;
      return `<span class="u-seg">${label}<u>${original ?? marked}</u></span>`;
    })
    .replace(/\([ \t]*\)/g, '<span class="g-blank">(　　)</span>')
    .replace(initials, (_, leading, trailing) => '<span class="g-blank g-initial-blank">( ' + (leading ?? trailing) + '\u3000)</span>')
    .replace(/\n/g, "<br>");
}

function choiceLabel(index) {
  return CIRCLED[index] || `(${index + 1})`;
}

function grammarAnswerText(q) {
  if (q.type === "choice" && Array.isArray(q.choices)) {
    const idx = Number.parseInt(q.answer, 10) - 1;
    if (q.choices[idx] != null) return `${choiceLabel(idx)} ${q.choices[idx]}`;
  }
  return q.answer;
}

function buildGrammarItem(q, number) {
  const item = h("div", `g-item g-${q.type}`);
  item.append(h("div", "g-no", String(number)));
  const content = h("div", "g-content");
  content.append(h("div", "g-question", formatQuestionText(q.question, q.type === "error")));
  if (q.type === "choice" && Array.isArray(q.choices)) {
    const longest = Math.max(...q.choices.map((c) => String(c).length));
    const list = h("div", `g-choices ${longest > 16 ? "is-long" : ""}`);
    q.choices.forEach((c, i) => list.append(h("span", null, `${choiceLabel(i)} ${escapeHtml(c)}`)));
    content.append(list);
  }
  if (q.type === "order" && Array.isArray(q.choices)) {
    content.append(h("div", "g-words", `［ ${q.choices.map(escapeHtml).join(" ／ ")} ］`));
  }
  if (q.type !== "choice") {
    content.append(h("div", "g-line", q.type === "error" ? "記号（　　）　訂正" : ""));
  }
  item.append(content);
  // 4択は右端の解答枠に記号を書く。それ以外は問題の下の解答線に書く
  item.append(h("div", q.type === "choice" ? "g-box" : "g-spacer", ""));
  return item;
}

function buildGrammarAnswerItem(q, number) {
  const item = h("div", "g-item g-answer-item");
  item.append(h("div", "g-no", String(number)));
  const content = h("div", "g-content");
  content.append(h("div", "g-answer", escapeHtml(grammarAnswerText(q))));
  if (q.explanation) content.append(h("div", "g-expl", escapeHtml(q.explanation)));
  item.append(content);
  return item;
}

// A3横は左段から右段へ流し、A4縦は従来どおり1段。
function paginate(items, headerOptions, { paper, orientation, compactAnswers = false }) {
  const sheets = [];
  let columns = [];
  let columnIndex = 0;
  let current;
  const nextColumn = () => {
    if (columnIndex === columns.length) {
      const { sheet, body } = makeSheet(orientation, paper);
      columns = [body];
      if (orientation === "landscape") {
        body.classList.add("sampled-grammar-columns");
        columns = [h("div", "sampled-grammar-column"), h("div", "sampled-grammar-column")];
        body.append(...columns);
      }
      if (compactAnswers) body.classList.add("g-answers-compact");
      sheet.append(sheetHeader({ ...headerOptions, continued: sheets.length > 0 }), body);
      mountSheet(sheet);
      sheets.push(sheet);
      columnIndex = 0;
    }
    current = columns[columnIndex++];
  };
  nextColumn();
  for (const item of items) {
    current.append(item);
    if (current.scrollHeight > current.clientHeight + 1 && current.childElementCount > 1) {
      item.remove();
      nextColumn();
      current.append(item);
    }
  }
  return sheets;
}

async function initGrammarForm() {
  grammarBooks = await apiGet("/print/grammar-books");
  const select = els.grammarForm.elements.book;
  select.innerHTML = grammarBooks.map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join("");
  const s = state.grammar1;
  if (s.paper !== "A3") s.paper = "A4";
  if (!grammarBooks.some((b) => String(b.id) === String(s.book))) {
    s.book = grammarBooks[0] ? String(grammarBooks[0].id) : "";
    s.units = null;
  }
  writeForm(els.grammarForm, s);
  renderUnitChecklist();
}

function renderUnitChecklist() {
  const s = state.grammar1;
  const book = grammarBooks.find((b) => String(b.id) === String(s.book));
  const list = els.grammarForm.querySelector(".unit-checklist");
  const units = book ? book.units : [];
  const valid = new Set(units.map((u) => String(u.id)));
  // null is the initial selection; [] is the user explicitly clearing all units.
  s.units = Array.isArray(s.units) ? s.units.map(String).filter((id) => valid.has(id)) : units.map((u) => String(u.id));
  list.innerHTML = units
    .map(
      (u) => `<label><input type="checkbox" name="units" value="${u.id}" ${s.units.includes(String(u.id)) ? "checked" : ""} />
        ${escapeHtml(u.name)} <small>(${u.question_count})</small></label>`
    )
    .join("");
}

async function renderGrammar(isCurrent) {
  const s = state.grammar1;
  const book = grammarBooks.find((b) => String(b.id) === String(s.book));
  if (!book) return renderEmpty("文法問題集が登録されていません。");
  if (s.units.length === 0) {
    els.grammarForm.querySelector(".form-summary").textContent = "";
    return renderEmpty("単元を1つ以上選んでください。");
  }

  const pool = await apiGet(`/print/grammar-questions?unit_ids=${s.units.join(",")}`);
  if (!isCurrent()) return;
  const n = clampInt(s.count, 1, GRAMMAR_MAX, 20);
  const questions = pickQuestions(pool, n, s.order, s.seed);
  els.grammarForm.querySelector(".form-summary").textContent =
    `選択した単元の ${pool.length} 題から ${questions.length} 題を出題します。` +
    (questions.length < n ? "（題数が出題数より少ないため、全題を出題）" : "");
  if (questions.length === 0) return renderEmpty("選択した単元に問題がありません。");

  const sheetText = activeSheetText = getSheetText(["grammar1", String(book.id), [...s.units].map(String).sort(), n], book.name);
  const unitNames = book.units.filter((u) => s.units.includes(String(u.id))).map((u) => u.name);
  const subtitle = `${unitNames.join("・")}　${questions.length}題`;
  const { paper } = s;
  const orientation = paper === "A3" ? "landscape" : "portrait";
  const layout = { paper, orientation };
  setPageOrientation(orientation, paper);
  els.preview.innerHTML = "";
  const header = { title: book.name, subtitle, sheetText, total: questions.length };
  paginate(
    questions.map((q, i) => buildGrammarItem(q, i + 1)),
    { ...header, isAnswer: false },
    layout,
  );
  if (s.withAnswer) {
    const answerItems = questions.map((q, i) => buildGrammarAnswerItem(q, i + 1));
    const answerHeader = { ...header, isAnswer: true };
    let answers = paginate(answerItems, answerHeader, layout);
    // 通常は標準間隔。20問以下で少しはみ出すときだけ余白を詰める。
    // それでも1枚に入らない長い解説は、読みやすい標準間隔で改ページする。
    if (orientation === "portrait" && answerItems.length <= 20 && answers.length === 2
      && answers[1].querySelector(".sheet-body").childElementCount <= 2) {
      const remove = (pages) => pages.forEach((sheet) => sheet.parentElement.remove());
      remove(answers);
      answers = paginate(answerItems, answerHeader, { ...layout, compactAnswers: true });
      if (answers.length > 1) {
        remove(answers);
        answers = paginate(answerItems, answerHeader, layout);
      }
    }
  }
  fitPreview();
  els.previewMeta.textContent = `${paper}${orientation === "landscape" ? "横" : "縦"}・${questions.length}題（${s.withAnswer ? "問題＋解答" : "問題のみ"}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

// --- 文法Ⅱ: DBから固定された大問構成・問題・解答・解説を印刷 ---
let currentFixedBundle = null;
function initGrammar2Form() {
  const s = state.grammar2;
  if (!FIXED_GRAMMAR_SERIES.has(s.series)) s.series = DEFAULT_GRAMMAR_SERIES;
  if (s.paper !== "A3") s.paper = "A4";
  if (typeof s.withAnswer !== "boolean") s.withAnswer = true;
  els.grammar2Form.elements.series.replaceChildren(
    ...Array.from(FIXED_GRAMMAR_SERIES, ([id, parts]) => new Option(parts.join(" "), id)),
  );
  refreshFixedTestPicker();
  writeForm(els.grammar2Form, s);
}

function refreshFixedTestPicker() {
  const s = state.grammar2;
  const form = els.grammar2Form;
  const units = fixedGrammarUnitLabels(s.series);
  const choices = units || new Map(FIXED_TESTS.map(no => [no, `Test ${no}`]));
  if (!choices.has(s.test)) s.test = "01";
  form.querySelector("#grammar2-test-label").textContent = units ? "単元" : "テスト";
  form.elements.test.replaceChildren(...Array.from(choices, ([no, label]) => new Option(label, no)));
  form.elements.test.value = s.test;
}

function fixedOptionLabel(index, labels) {
  const explicit = labels?.[index];
  return explicit ? /^[a-z]$/i.test(explicit) ? `(${explicit})` : explicit : choiceLabel(index);
}

function fixedChoices(options, labels, showDefaultLabels = true, grammar1000 = false) {
  const choices = h("div", "g-choices");
  if (options.some(choice => choice.length > 14)) choices.classList.add("is-long");
  else if (options.length >= 5) choices.classList.add("has-many");
  options.forEach((choice, i) => {
    const label = showDefaultLabels || labels ? escapeHtml(fixedOptionLabel(i, labels)) + " " : "";
    choices.append(h("span", null, label + formatQuestionText(choice, false, grammar1000)));
  });
  return choices;
}
function fixedPrintedNo(q) {
  return h("div", q.sourceLabel ? "g-no fixed-source-no" : "g-no",
    escapeHtml(q.sourceLabel ?? String(q.no).padStart(3, "0")));
}

function fixedQuestion(q, grammar1000) {
  const plainKind = q.kind === "order" ? "order" : q.kind === "choice" ? "choice" : "fill";
  const item = h("div", `g-item g-${plainKind} fixed-question`);
  const no = fixedPrintedNo(q);
  if (grammar1000 && /^[A-E]$/.test(q.questionType ?? "")) {
    item.classList.add("fixed-question-tagged");
    const label = h("div", "fixed-question-label");
    const badge = h("span", "fixed-question-type", q.questionType);
    badge.setAttribute("role", "img");
    badge.setAttribute("aria-label", "問題種別 " + q.questionType);
    label.append(badge, no);
    item.append(label);
  } else {
    item.append(no);
  }
  const col = h("div", "g-content");
  if (q.stem) col.append(h("div", "g-question", formatQuestionText(q.stem, q.kind.startsWith("error_"), grammar1000)));
  if (q.kind === "choice") {
    if (q.options.length) {
      const choices = fixedChoices(q.options, q.optionLabels, true, grammar1000);
      if (q.combination) {
        choices.classList.add("is-combination");
        col.append(h("div", "fixed-combination-guide", "組み合わせを1つ選択（前の空所 / 後の空所）"));
      }
      col.append(choices);
    }
  } else if (q.kind === "order") {
    if (q.options.length) col.append(h("div", "g-words", `［ ${q.options.map(escapeHtml).join(" ／ ")} ］`));
  }
  if (["fill", "error_correction"].includes(q.kind) || (q.kind === "order" && !q.options.length))
    col.append(h("div", "g-line", q.kind === "error_correction" ? "記号（　　）　訂正" : ""));
  item.append(col);
  item.append(h("div", ["choice", "error_choice"].includes(q.kind) ? "g-box" : "g-spacer"));
  return item;
}

function fixedAnswer(q, section) {
  const item = h("div", "g-item g-answer-item");
  item.append(fixedPrintedNo(q));
  const col = h("div", "g-content");
  const inlineMarks = Array.from(q.stem.matchAll(/\[\[u([a-j]):/g), m => m[1]);
  const labels = q.optionLabels || (q.options.length ? null : section.sharedOptionLabels) || (inlineMarks.length ? inlineMarks : null);
  const indices = q.answerLabels || (Number.isInteger(q.answerLabel) && q.answerLabel > 0 ? [q.answerLabel] : []);
  const markers = indices.map(i => fixedOptionLabel(i - 1, labels));
  const prefix = markers.length && !q.answer.startsWith(markers[0]) ? markers.join("・") + " " : "";
  col.append(h("div", "g-answer", escapeHtml(prefix + q.answer)));
  col.append(h("div", "g-expl fixed-explanation", escapeHtml(q.explanation)));
  item.append(col);
  return item;
}

function paginateFixed(bundle, { paper, orientation, series, sheetText }, isAnswer) {
  const [title, edition] = FIXED_GRAMMAR_SERIES.get(series);
  const subtitle = [edition, bundle.unitTitle || `Test ${bundle.test}`].filter(Boolean).join(" ");
  const columnCount = orientation === "landscape" ? 2 : 1;
  const grammar1000 = series === GRAMMAR_1000_KEY;
  let count = 0;
  let col = null;
  let cols = [];
  let idx = 0;
  const nextColumn = () => {
    if (idx >= cols.length) {
      const {sheet, body} = makeSheet(orientation, paper);
      body.classList.add("fixed-columns");
      cols = Array.from({ length: columnCount }, () => h("div", "fixed-column"));
      body.append(...cols);
      sheet.append(sheetHeader({
        title, subtitle, sheetText,
        total: bundle.count, isAnswer, continued: count > 0,
      }), body);
      mountSheet(sheet);
      idx = 0;
      count++;
    }
    col = cols[idx++];
  };
  const sectionHeading = (section) => {
    const heading = h("div", "fixed-section-title");
    heading.append(h("strong", null, escapeHtml(section.label || `大問 ${section.position}`)));
    if (!isAnswer) heading.append(h("p", null, escapeHtml(section.directions)));
    if (!isAnswer && section.context)
      heading.append(h("div", "fixed-section-context", formatQuestionText(section.context, false, grammar1000)
        .replace(/\[(\d{3,4})\]/g, '<span class="fixed-numbered-blank">[$1]</span>')));
    if (!isAnswer && section.sharedOptions?.length && section.sharedOptionsPlacement !== "after")
      heading.append(sharedBank(section));
    return heading;
  };
  const sharedBank = (section) => {
    const choices = fixedChoices(section.sharedOptions, section.sharedOptionLabels, !bundle.unitTitle, grammar1000);
    choices.classList.add("fixed-shared-options");
    return choices;
  };
  for (const sec of bundle.sections) {
    for (const [i, sourceQuestion] of sec.questions.entries()) {
      const question = combineJGrammarBChoices(series, sourceQuestion);
      const row = isAnswer ? fixedAnswer(question, sec) : fixedQuestion(question, grammar1000);
      const bankAfter = !isAnswer && i === sec.questions.length - 1 &&
        sec.sharedOptionsPlacement === "after" && sec.sharedOptions?.length ? sharedBank(sec) : null;
      if (!col) nextColumn();
      const hadContent = col.childElementCount > 0;
      const heading = i === 0 ? sectionHeading(sec) : null;
      if (heading) col.append(heading);
      col.append(row);
      if (bankAfter) col.append(bankAfter);
      if (col.scrollHeight > col.clientHeight + 1 && hadContent) {
        row.remove();
        bankAfter?.remove();
        heading?.remove();
        nextColumn();
        if (heading) col.append(heading);
        col.append(row);
        if (bankAfter) col.append(bankAfter);
      }
      // Never offer a print job with a silently clipped item.
      if (col.scrollHeight > col.clientHeight + 1) throw new Error(`No.${question.no} が用紙に収まりません。`);
    }
  }
}

async function renderGrammar2(isCurrent) {
  const { series, test, paper, withAnswer } = state.grammar2;
  const unit = fixedGrammarUnitLabels(series)?.get(test);
  renderEmpty(`${FIXED_GRAMMAR_SERIES.get(series).join(" ")} ${unit || "Test " + test} を読み込んでいます…`);
  const path = `/print/grammar2/${series}/text/${test}`;
  const bundle = currentFixedBundle?.path === path ? currentFixedBundle.bundle
    : await apiGet(path, { cache: false });
  if (!isCurrent()) return;
  if (bundle?.version !== 2 || bundle.test !== test || typeof bundle.title !== "string" ||
      (unit && bundle.unitTitle !== unit) ||
      !Array.isArray(bundle.sections) || !bundle.sections.length ||
      !bundle.sections.every(section => Array.isArray(section.questions) && section.questions.length &&
        section.questions.every(q => typeof q.stem === "string" && Array.isArray(q.options))) ||
      bundle.sections.reduce((sum, section) => sum + section.questions.length, 0) !== bundle.count) {
    throw new Error("テストデータが不完全です。");
  }
  currentFixedBundle = { path, bundle };
  const sheetText = activeSheetText = getSheetText(["grammar2", series, test], FIXED_GRAMMAR_SERIES.get(series)[0]);
  const orientation = paper === "A3" ? "landscape" : "portrait";
  const layout = { paper, orientation, series, sheetText };
  setPageOrientation(orientation, paper);
  els.preview.replaceChildren();
  paginateFixed(bundle, layout, false);
  if (withAnswer) paginateFixed(bundle, layout, true);
  fitPreview();
  els.previewMeta.textContent = `${paper}${orientation === "landscape" ? "横" : "縦"}・${bundle.count}題（${withAnswer ? "問題＋解答・解説" : "問題のみ"}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

// --- フォームと状態の同期 ---

function writeForm(form, s) {
  for (const el of form.elements) {
    if (!el.name || ["units", "sections"].includes(el.name) || !(el.name in s)) continue;
    if (el.type === "radio") el.checked = String(s[el.name]) === el.value;
    else if (el.type === "checkbox") el.checked = Boolean(s[el.name]);
    else el.value = s[el.name] ?? "";
  }
}

function readForm(form, s) {
  for (const el of form.elements) {
    if (!el.name || ["units", "sections"].includes(el.name)) continue;
    if (el.type === "radio") {
      if (el.checked) s[el.name] = el.value;
    } else if (el.type === "checkbox") {
      s[el.name] = el.checked;
    } else if (el.tagName !== "BUTTON") {
      s[el.name] = el.value;
    }
  }
}

function initWord2Form() {
  const s = state.word2;
  const form = els.word2Form;
  if (!Object.hasOwn(WORD2_BOOKS, s.book)) s.book = "target-head";
  form.elements.book.replaceChildren(...Object.entries(WORD2_BOOKS).map(([value, { title, edition }]) => new Option([title, edition].filter(Boolean).join(" "), value)));
  const ranges = word2Ranges(s.book);
  if (!ranges.some(({ value }) => value === s.range)) s.range = ranges[0].value;
  form.elements.range.replaceChildren(...ranges.map(({ value, label }) => new Option(label, value)));
  writeForm(form, s);
}

async function renderWord2(isCurrent) {
  const { book, range, withAnswer } = state.word2;
  const data = await apiGet(`/print/word2/${book}/${range}`);
  if (!isCurrent()) return;
  if (data.book !== book || data.range !== range) throw new Error("指定の範囲とデータが一致しません。");
  setPageOrientation("portrait", "A4");
  els.preview.replaceChildren();
  const { title, edition } = WORD2_BOOKS[book];
  const sheetText = activeSheetText = getSheetText(["word2", book, range], title);
  const rangeLabel = word2Ranges(book).find(({ value }) => value === range).label;
  const subtitle = [edition, rangeLabel].filter(Boolean).join(" ");
  for (const isAnswer of withAnswer ? [false, true] : [false]) {
    const page = makeSheet("portrait");
    page.sheet.append(sheetHeader({ title, subtitle, sheetText, total: word2MaxScore(data), isAnswer }));
    mountSheet(fillWord2Sheet(page, data, isAnswer));
  }
  fitPreview();
  els.previewMeta.textContent = `A4縦・${WORD2_QUESTION_COUNT}問（${withAnswer ? "問題＋解答・解説" : "問題のみ"}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

const initErrors = { word1: null, grammar1: null };
let renderToken = 0;
async function render() {
  const token = ++renderToken;
  activeSheetText = null;
  els.printBtn.disabled = true;
  els.editSheetText.disabled = true;
  // API応答を待つ間に条件が変わった場合、古い応答でプレビューを上書きしない
  const isCurrent = () => token === renderToken;
  try {
    showError(null);
    if (initErrors[state.mode]) throw initErrors[state.mode];
    if (state.mode === "word1") await renderWord(isCurrent);
    else if (state.mode === "word2") await renderWord2(isCurrent);
    else if (state.mode === "grammar1") await renderGrammar(isCurrent);
    else if (state.mode === "grammar2") await renderGrammar2(isCurrent);
  } catch (err) {
    if (token === renderToken) {
      showError(err);
      renderEmpty("プレビューを作成できませんでした。");
    }
  }
}

let renderTimer = null;
function scheduleRender() {
  clearTimeout(renderTimer);
  ++renderToken;
  els.printBtn.disabled = true;
  els.editSheetText.disabled = true;
  renderTimer = setTimeout(render, 250);
}

function setMode(mode) {
  state.mode = mode;
  els.modeTabs.forEach((btn) => btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode)));
  document.querySelectorAll("[data-mode-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.modePanel !== mode;
  });
  saveState();
  return render();
}

els.modeTabs.forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!btn.disabled) setMode(btn.dataset.mode);
  });
});

els.wordForm.addEventListener("input", (e) => {
  const s = state.word1;
  if (e.target.name === "book") {
    saveWordScope();
    s.book = e.target.value;
    applyWordScope(wordBooks.find((b) => String(b.id) === s.book), { reset: true });
  } else {
    readForm(els.wordForm, s);
    if (e.target.name === "sections") {
      s.sections = [...els.wordForm.querySelectorAll('input[name="sections"]:checked')].map((el) => Number(el.value));
    }
    if (e.target.name === "scope") showWordScope(wordBooks.find((b) => String(b.id) === s.book));
  }
  saveWordScope();
  saveState();
  scheduleRender();
});

els.wordForm.querySelector("[data-sections-toggle]").addEventListener("click", () => {
  const boxes = [...els.wordForm.querySelectorAll('input[name="sections"]')];
  const allChecked = boxes.every((b) => b.checked);
  boxes.forEach((b) => (b.checked = !allChecked));
  state.word1.sections = boxes.filter((b) => b.checked).map((b) => Number(b.value));
  saveWordScope();
  saveState();
  render();
});

els.grammarForm.addEventListener("input", (e) => {
  const s = state.grammar1;
  if (e.target.name === "book") {
    s.book = e.target.value;
    s.units = null;
    renderUnitChecklist();
  }
  if (e.target.name === "units") {
    s.units = [...els.grammarForm.querySelectorAll('input[name="units"]:checked')].map((el) => el.value);
  }
  readForm(els.grammarForm, s);
  saveState();
  scheduleRender();
});

els.grammarForm.querySelector("[data-units-toggle]").addEventListener("click", () => {
  const boxes = [...els.grammarForm.querySelectorAll('input[name="units"]')];
  const allChecked = boxes.every((b) => b.checked);
  boxes.forEach((b) => (b.checked = !allChecked));
  state.grammar1.units = boxes.filter((b) => b.checked).map((b) => b.value);
  saveState();
  render();
});

els.word2Form.addEventListener("input", (event) => {
  readForm(els.word2Form, state.word2);
  if (event.target.name === "book") {
    state.word2.range = "01";
    initWord2Form();
  }
  saveState();
  scheduleRender();
});

els.grammar2Form.addEventListener("input", (e) => {
  readForm(els.grammar2Form, state.grammar2);
  if (e.target === els.grammar2Form.elements.series) refreshFixedTestPicker();
  saveState();
  scheduleRender();
});

document.querySelectorAll(".print-form").forEach((form) => form.addEventListener("submit", (e) => e.preventDefault()));

document.querySelectorAll(".reshuffle-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state[btn.closest("[data-mode-panel]").dataset.modePanel].seed = newSeed();
    saveState();
    render();
  });
});

// iOS Safari等では、クリックから非同期に切り離すとwindow.print()が無反応になることがあるため、
// クリックハンドラ内で同期的に呼ぶ(tutorと同じ方針)。
els.printBtn.addEventListener("click", () => {
  try {
    printCurrentSheets(els.preview, els.pageSizeStyle, fitPrintableText);
  } catch (err) {
    showError(err);
  }
});

function fitPrintableText() {
  fitWordSheets();
  fitSheetText();
}
window.addEventListener("beforeprint", fitPrintableText);
connectResidentPrint(els.preview, els.pageSizeStyle, fitPrintableText, () => !els.printBtn.disabled);
if (document.fonts?.status === "loading") void document.fonts.ready.then(fitSheetText);

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(fitPreview, 100);
});

// --- ログイン ---

els.signInBtn.addEventListener("click", () => {
  els.authError.textContent = "";
  try {
    try { localStorage.setItem("works_pending_destination", "/print/"); } catch {}
    signIn("/tutor/");
  } catch (err) {
    els.authError.textContent = err.message;
  }
});

els.signOutBtn.addEventListener("click", async () => {
  if (!confirm("ログアウトしますか？")) return;
  await signOutUser();
  window.location.reload();
});

watchAuth({
  onSignedIn: async (user) => {
    const account = user.email?.trim().toLowerCase();
    const key = account ? `${SHEET_TEXT_KEY}:${account}` : "";
    if (sheetTextAccount !== key) {
      ++renderToken;
      if (els.sheetTextDialog.open) els.sheetTextDialog.close();
      sheetTextFallback.clear();
      activeSheetText = null;
      renderEmpty("読み込み中…");
    }
    sheetTextAccount = key;
    els.signedOut.hidden = true;
    els.signedIn.hidden = false;
    els.userBar.hidden = false;
    els.signOutBtn.title = `${user.email} (クリックでログアウト)`;
    setUserAvatar(els.userAvatar, els.userAvatarFallback, user.picture);
    const [words, grammar] = await Promise.allSettled([initWordForm(), initGrammarForm()]);
    initErrors.word1 = words.status === "rejected" ? words.reason : null;
    initErrors.grammar1 = grammar.status === "rejected" ? grammar.reason : null;
    initWord2Form();
    initGrammar2Form();
    await setMode(["word2", "grammar1", "grammar2"].includes(state.mode) ? state.mode : "word1");
    document.body.dataset.serviceReady = "true";
  },
  onSignedOut: (message) => {
    if (els.sheetTextDialog.open) els.sheetTextDialog.close();
    sheetTextAccount = "";
    sheetTextFallback.clear();
    activeSheetText = null;
    currentFixedBundle = null;
    ++renderToken;
    renderEmpty("");
    els.signedOut.hidden = false;
    els.signedIn.hidden = true;
    els.userBar.hidden = true;
    els.authError.textContent =
      message ||
      (isStandaloneHomeScreenApp()
        ? "ホーム画面のアイコンから起動しています。ログインボタンを押すとSafariが開きます。ログイン後、このアイコンに戻ってきてください。"
        : "");
  },
});
