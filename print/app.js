import { decodeWorksPrintQR, encodeWorksPrintQR, landscapePaper, layoutPaper, paperLabels, paperSides, previewLink, sideLabels, targetWord1Book } from "./qr/codec.mjs?v=5";
import { worksQRImage } from "./qr/qrcode-view.mjs?v=1";
import { GRAMMAR3_BOOKS, GRAMMAR3_FOLDER, GRAMMAR3_LIMIT, GRAMMAR3_TOTAL, validateGrammar3, grammar3Body } from "./grammar3.mjs?v=4";
import { READING_SERIES, READING_FOLDER, READING_MAX_BYTES, selectReadingFile, readingBlocks, validateReadingPacket, attachReadingTitles, READING_TITLES_FILE, READING_TITLES_MAX_BYTES, INTERPRETATION_SERIES, INTERPRETATION_ROUNDS } from "./reading1.mjs?v=english-basic-10";
import { normalizePrintOutput, printOutputPlan, printOutputLabel } from "./output-plan.mjs?v=1";
import { buildSampledSets, grammarUnitBatches, grammarUnitLabel } from "./sampled-sets.mjs?v=2";
import { J_GRAMMAR_SERIES, GRAMMAR_1000_KEY, GRAMMAR_1000_TITLE, MEDICAL_GRAMMAR_1000_KEY, MEDICAL_GRAMMAR_1000_TITLE, usesGrammar1000Format, fixedGrammarUnitLabels } from "../shared/print-grammar-j.mjs?v=medical-unit-series-1";
import { medicalGrammarSource } from "./medical-grammar-sources.mjs?v=1";
import { combineJGrammarBChoices } from "./j-combination.mjs?v=1";
import { renderPrintMarkup, renderWordBank, renderAnswerMarkup } from "./markup.mjs?v=source-style-2";
import { jOrderParts, jInlineChoices, jChoiceColumns, jInlineChoiceParts, jRoleResponseLabels, jPrintedNo, jSharedMatchingResponse, jDefaultOptionLabels, jPatternTranslation, jComplementResponse, jBankSlotPrompt, jCorrectionResponse, jCompactBExplanation } from "./j-source-layout.mjs?v=7";
import { WORD2_BOOKS, WORD2_QUESTION_COUNT, expandWord2Spacing, fillWord2Sheet, word2MaxScore, word2Ranges } from "./word2.mjs?v=word2-test-names-1";
import { WORD2_SCOPE_BOOK, WORD2_SCOPE_FOLDER, WORD2_SCOPE_FILE, WORD2_SCOPE_MAX_BYTES, validateWord2Scope, word2ScopeLayout, mountWord2Scope } from "./word2-scope.mjs?v=4";
import { connectResidentPrint, printCurrentSheets } from "./host-print.mjs?v=resident-print-1";
import { setUserAvatar } from "../shared/avatar.mjs";
import {
  watchAuth,
  signIn,
  signOutUser,
  getSessionToken,
  isStandaloneHomeScreenApp,
} from "../shared/auth.js?v=print-auth-retry-1";

const API_BASE = "/api";
const url = new URL(location.href);
const qrEngine = url.searchParams.get("qr") === "engine" && window !== window.top;
const qrMode = qrEngine || url.searchParams.get("qr") === "1";
const qrFragment = qrMode ? new URLSearchParams(url.hash.slice(1)) : new URLSearchParams();
const qrImport = qrFragment.has("job");
const requestedJob = qrImport ? decodeWorksPrintQR(qrFragment.get("job")) : null;
const requestedPart = qrImport ? (qrFragment.get("part") ?? (requestedJob?.answerOnly ? "A" : null)) : null;
if (qrMode && !qrEngine && !qrImport) location.replace("/print/qr/");
const STATE_KEY = qrMode ? "works_print_qr_state_v1" : "works_print_state";
const SHEET_TEXT_KEY = "works_print_sheet_text";
const ROWS_PER_COLUMN = 25;
const WORD_MAX = 100;
const GRAMMAR_MAX = 100;
const SHOWA_GRAMMAR_KEY = "showa-grammar-prediction";
const showaRoundLabel = value => `第${Number(value)}回`;
const FIXED_GRAMMAR_SERIES = new Map([
  ["random-review-basic", ["ランダム総点検", "基礎編"]],
  ["random-review-advanced", ["ランダム総点検", "難関大編"]],
  ["grammar-final-standard", ["英文法ファイナル", "標準編"]],
  ["grammar-final-advanced", ["英文法ファイナル", "難関大編"]],
  [SHOWA_GRAMMAR_KEY, ["昭和医科文法予想問題演習"]],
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
  grammar3Form: document.querySelector('[data-mode-panel="grammar3"]'),
  readingForm: document.querySelector('[data-mode-panel="reading1"]'),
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
    qrAnswerPaper: "same",
    word1: { seed: newSeed(), book: "", scopes: {}, scopePaper: "A4", scopeHead: true, scopeDerived: true, scope: "range", sections: null, from: "", to: "", count: 50, setLayout: "combined", direction: "spell", order: "seq", outputOrder: "grouped", withAnswer: true },
    word2: { book: "target-head", selections: {}, outputOrder: "grouped", withAnswer: true, withQuestion: true, scopePaper: "A4", scopeBold: true },
    grammar1: { seed: newSeed(), book: "", units: null, count: 20, setLayout: "combined", order: "seq", paper: "A4", outputOrder: "grouped", withAnswer: true },
    grammar2: { series: DEFAULT_GRAMMAR_SERIES, selections: {}, paper: "A4", outputOrder: "grouped", withAnswer: true, withQuestion: true, jBLayout: "combined" },
    grammar3: { series: "rapid", selections: {}, outputOrder: "grouped", withAnswer: true, withQuestion: true },
    reading1: { series: "high-cloze", selections: {}, paper: "A4", outputOrder: "grouped", withAnswer: true, withQuestion: true, showTitle: true },
  };
  if (qrMode) for (const key of ["word1","word2","grammar1","grammar2","grammar3","reading1"]) defaults[key].withAnswer=false;
  try {
    const saved = (qrImport || qrEngine) ? null : JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    if (!saved) return defaults;
    const word1 = { ...defaults.word1, seed: saved.seed ?? defaults.word1.seed, ...saved.word1 };
    delete word1.target; // 旧バージョンで保存された派生語の選択は引き継がない。
    return {
      ...defaults,
      qrAnswerPaper: ["same","A4","A3"].includes(saved.qrAnswerPaper) ? saved.qrAnswerPaper : "same",
      mode: saved.mode ?? defaults.mode,
      word1,
      word2: { ...defaults.word2, ...saved.word2 },
      grammar1: { ...defaults.grammar1, seed: saved.seed ?? defaults.grammar1.seed, ...saved.grammar1 },
      grammar2: { ...defaults.grammar2, ...saved.grammar2 },
      grammar3: { ...defaults.grammar3, ...saved.grammar3 },
      reading1: { ...defaults.reading1, ...saved.reading1 },
    };
  } catch {
    return defaults;
  }
}

function saveState() {
  if (qrImport || qrEngine) return;
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // 保存できなくても動作には影響しない
  }
}

function newSeed() {
  return Math.floor(Math.random() * 2 ** 31);
}

// --- API ---

const apiCache = new Map();

async function apiGet(path, { cache = true, missing = false } = {}) {
  if (cache && apiCache.has(path)) return apiCache.get(path);
  const token = getSessionToken();
  if (!token) throw new Error("not signed in");
  const res = await fetch(API_BASE + path, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    await signOutUser();
    window.location.reload();
    throw new Error("セッションが切れました。再度ログインしてください。");
  }
  if (missing && res.status === 404) return null;
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "テストのデータを取得できませんでした。");
  }
  const data = await res.json();
  if (cache && token === getSessionToken()) apiCache.set(path, data);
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

// モードと教材を共有キーにする。従来の回・範囲別キーは未編集の項目だけに引き継ぐ。
let sheetTextAccount = "";
const sheetTextFallback = new Map();
const activeSheetTexts = new Map();
let sheetTextEdit = null;

function getSheetText(identity, title) {
  if (qrMode) return null; // Never transfer a saved student name or custom title into a QR job.
  const key = JSON.stringify(identity);
  const scopeKey = JSON.stringify(identity.slice(0, 2));
  let entries;
  if (sheetTextAccount) {
    try {
      entries = JSON.parse(localStorage.getItem(sheetTextAccount) || "{}");
    } catch { /* localStorage unavailable */ }
  }
  const legacy = entries?.[key];
  const shared = sheetTextFallback.get(scopeKey) ?? entries?.[scopeKey];
  const field = (name, limit) => normalizeSheetText(
    shared && Object.hasOwn(shared, name) ? shared[name] : legacy?.[name], limit,
  );
  return { key, scopeKey, title, shared,
    values: { title: field("title", 48), name: field("name", 28) },
  };
}

function normalizeSheetText(value, limit) {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim()).slice(0, limit).join("");
}

function rememberSheetText(scopeKey, values) {
  sheetTextFallback.delete(scopeKey);
  sheetTextFallback.set(scopeKey, values);
  while (sheetTextFallback.size > 100) sheetTextFallback.delete(sheetTextFallback.keys().next().value);
  if (!sheetTextAccount) return;
  try {
    const parsed = JSON.parse(localStorage.getItem(sheetTextAccount) || "{}");
    const entries = new Map(Object.entries(parsed ?? {}));
    entries.delete(scopeKey);
    // 空欄への変更も記録し、以前の回別設定に戻らないようにする。
    entries.set(scopeKey, values);
    while (entries.size > 100) entries.delete(entries.keys().next().value);
    localStorage.setItem(sheetTextAccount, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* keep the value for this visit if storage is unavailable */ }
}

function sheetEditable(node, field, label, sheetText) {
  if (!sheetText) return node;
  activeSheetTexts.set(sheetText.key, sheetText);
  node.dataset.sheetEdit = field;
  node.dataset.sheetKey = sheetText.key;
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
  const sheetText = trigger.dataset.sheetKey
    ? activeSheetTexts.get(trigger.dataset.sheetKey)
    : activeSheetTexts.values().next().value;
  if (!sheetText || els.printBtn.disabled || els.sheetTextDialog.open) return;
  const group = [...activeSheetTexts.values()].filter(other => other.scopeKey === sheetText.scopeKey);
  sheetTextEdit = { key: sheetText.key, trigger, group, sheetText, changed: new Set() };
  els.sheetTextDialog.querySelector("#sheet-text-scope").textContent =
    "この教材の全ての回・単元・範囲に適用します。";
  for (const [key, input] of [["title", els.sheetTextTitle], ["name", els.sheetTextName]]) {
    const value = sheetText.values[key];
    const mixed = group.some(other => other.values[key] !== value);
    input.value = mixed ? "" : value;
    input.placeholder = mixed ? "以前の設定が回ごとに異なります" : key === "title" ? sheetText.title : "";
  }
  els.sheetTextDialog.showModal();
  const input = field === "name" ? els.sheetTextName : els.sheetTextTitle;
  input.focus();
  input.select();
}

els.editSheetText.addEventListener("click", () => openSheetText("title", els.editSheetText));
els.preview.addEventListener("click", (event) => {
  if (event.pointerType !== "touch") return;
  const node = event.target.closest("[data-sheet-edit]");
  if (node) openSheetText(node.dataset.sheetEdit, node);
});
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
els.sheetTextTitle.addEventListener("input", () => sheetTextEdit?.changed.add("title"));
els.sheetTextName.addEventListener("input", () => sheetTextEdit?.changed.add("name"));
els.sheetTextDialog.querySelector("#sheet-text-reset").addEventListener("click", () => {
  sheetTextEdit?.changed.add("title");
  sheetTextEdit?.changed.add("name");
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
  const edit = sheetTextEdit;
  if (!edit || els.printBtn.disabled || edit.group.some(sheet => activeSheetTexts.get(sheet.key) !== sheet)) {
    els.sheetTextDialog.close();
    return;
  }
  const { key, trigger, sheetText, changed } = edit;
  const field = trigger.dataset.sheetEdit;
  const title = normalizeSheetText(els.sheetTextTitle.value, 48);
  const name = normalizeSheetText(els.sheetTextName.value, 28);
  els.sheetTextDialog.close();
  if (!changed.size) return;
  const values = { ...sheetText.shared };
  if (changed.has("title")) values.title = title === sheetText.title ? "" : title;
  if (changed.has("name")) values.name = name;
  rememberSheetText(sheetText.scopeKey, values);
  await render();
  if (activeSheetTexts.has(key) && !els.printBtn.disabled) {
    const target = field
      ? [...els.preview.querySelectorAll(`[data-sheet-edit="${field}"]`)].find(node => node.dataset.sheetKey === key)
      : els.editSheetText;
    target?.focus();
  }
});

// 1枚目のヘッダー: 左上に教材名、右上に実施日・クラス・氏名・得点の記入欄
function sheetHeader({ title, subtitle, total, isAnswer, continued, sheetText }) {
  const head = h("header", "sheet-head");
  const titleBox = h("div", "sheet-title");
  const heading = h("h1");
  const customTitle = sheetText?.values.title;
  const titleText = sheetEditable(h("span", "sheet-edit-title"), "title", `テスト名を編集：${customTitle || title}`, sheetText);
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

  const name = sheetText?.values.name;
  if ((isAnswer || continued) && name) {
    const nameField = sheetEditable(h("div", "sheet-compact-name sheet-edit-fit"), "name", `生徒名を編集：${name}`, sheetText);
    const text = h("span");
    text.textContent = `氏名：${name}`;
    nameField.append(text);
    head.append(nameField);
  }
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
    const field = sheetEditable(head.querySelector(".sf-name > b"), "name", "生徒名を編集", sheetText);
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
  if (qrMode) frame.dataset.qrPart=sheet.querySelector(".answer-badge")?"A":"Q";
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
    const output = document.body.dataset.worksQrOutputPaper;
    const printScale = !output ? 1 : .96 * (output==="A4L" ? 210/297 : output==="B5P" ? 257/297 : 1);
    const scale = Math.min(printScale, available / sheet.offsetWidth);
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
const GRAMMAR_POINTS_BOOK = "文法ポイント集";
const GRAMMAR_POINTS_LESSONS = new Map([
  [2, "第2講 決まった前置詞を伴う他動詞"],
  [15, "第15講 使い分けに注意すべき名詞"],
  [16, "第16講 派生語が紛らわしい形容詞"],
  [20, "第20講 イディオム1"],
  [21, "第21講 イディオム2"],
]);
const isGrammarPointsBook = book => book?.name === GRAMMAR_POINTS_BOOK;
const BOOT_CAMP_BOOK = "Vocabulary Boot Camp";
const isBootCampBook = book => book?.name === BOOT_CAMP_BOOK;
let showingBootCampScope = false;
const bootCampScopeToggle = els.wordForm.querySelector("[data-boot-camp-scope-toggle]");

function updateBootCampScopeControls(book) {
  const available = !qrMode && isBootCampBook(book);
  if (!available) showingBootCampScope = false;
  bootCampScopeToggle.hidden = !available;
  bootCampScopeToggle.textContent = showingBootCampScope ? "テストに戻る" : "出題範囲表";
  bootCampScopeToggle.setAttribute("aria-pressed", String(showingBootCampScope));
  els.wordForm.querySelector("[data-boot-camp-scope-controls]").hidden = !showingBootCampScope;
  els.wordForm.querySelector("[data-word1-test-controls]").hidden = showingBootCampScope;
  els.wordForm.querySelector(".form-summary").hidden = showingBootCampScope;
  wordRange.button.hidden = showingBootCampScope;
}

bootCampScopeToggle.addEventListener("click", () => {
  clearTimeout(renderTimer);
  showingBootCampScope = !showingBootCampScope;
  updateBootCampScopeControls(wordBooks.find(b => String(b.id) === String(state.word1.book)));
  void render();
});
const BOOT_CAMP_UNITS = ["第壱訓練", "第弐訓練", "第参訓練", "第四訓練", "第五訓練", "第六訓練", "特殊訓練1", "特殊訓練2", "特殊訓練3"];
function bootCampUnitName(section) {
  if (!Number.isInteger(section) || section < 1 || section > BOOT_CAMP_UNITS.length * 2) return "";
  return `${BOOT_CAMP_UNITS[Math.floor((section - 1) / 2)]} ${section % 2 ? "見出し語" : "派生語"}`;
}
function wordUnitName(book, number) {
  return (isGrammarPointsBook(book) && GRAMMAR_POINTS_LESSONS.get(number))
    || (isBootCampBook(book) && bootCampUnitName(number))
    || `${book.units?.length ? "Unit" : "Section"} ${formatSection(number)}`;
}

function wordLayout(n) {
  const cols = Math.max(1, Math.ceil(n / ROWS_PER_COLUMN));
  return { cols, orientation: n > 50 ? "landscape" : "portrait" };
}

function entryLabel(e) {
  return e.sub_no > 0 ? `${e.no}-${e.sub_no}` : String(e.no);
}

function wordSheetSubtitle(book, rangeLabel, sections, direction, questionCount) {
  if (isGrammarPointsBook(book)) {
    if (sections.length > 1) {
      return [...sections].sort((a, b) => a - b).map(n => `第${n}章`).join("・");
    }
    return rangeLabel;
  }
  return `${rangeLabel}　${direction === "spell" ? "スペル出題" : "意味出題"}　${questionCount}問`;
}

function buildWordSheet({ book, questions, s, isAnswer, rangeLabel, subtitleSections = [], orientation, paper = "A4", sheetText }) {
  const { cols } = wordLayout(questions.length);
  const { sheet, body } = makeSheet(orientation, paper);
  sheet.append(
    sheetHeader({
      title: book.name,
      sheetText,
      subtitle: wordSheetSubtitle(book, rangeLabel, subtitleSections, s.direction, questions.length),
      total: questions.length,
      isAnswer,
    })
  );
  body.classList.add("word-grid");
  body.style.setProperty("--cols", cols);
  const perColumn = Math.floor(questions.length / cols);
  const extra = questions.length % cols;
  const rows = cols > 1 ? perColumn + (extra > 0 ? 1 : 0) : ROWS_PER_COLUMN;
  let next = 0;
  if (cols > 1) body.classList.add("word-grid-balanced");
  for (let c = 0; c < cols; c++) {
    const col = h("div", "word-col");
    const count = perColumn + (c < extra ? 1 : 0);
    col.style.setProperty("--rows", rows);
    for (let r = 0; r < rows; r++) {
      const i = next + r;
      const q = r < count ? questions[i] : undefined;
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
    next += count;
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
  if (s.setLayout !== "split") s.setLayout = "combined";
  if (!wordBooks.some((b) => String(b.id) === String(s.book))) {
    s.book = wordBooks[0] ? String(wordBooks[0].id) : "";
    s.from = "";
    s.to = "";
    s.sections = null;
  }
  if (qrMode && s.sections === null) {
    const first = wordBooks.find(b => String(b.id) === String(s.book));
    s.sections = wordSections(first).slice(0,1);
    if (s.sections.length) s.scope = "sections";
  }
  applyWordScope(wordBooks.find((b) => String(b.id) === String(s.book)));
}

const formatSection = (number) => String(number).padStart(2, "0");

function wordSections(book) {
  if (!book?.min_no || !book.max_no) return [];
  if (book.units?.length) return book.units.map(unit => unit.section_no);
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
  const label = isBootCampBook(book) ? "訓練・出題区分" : isGrammarPointsBook(book) ? "講" : book?.units?.length ? "Unit" : "セクション";
  els.wordForm.querySelector("[data-section-scope-label]").textContent = `${label}選択`;
  els.wordForm.querySelector("[data-section-legend-label]").textContent = label;
  els.wordForm.querySelector("[data-section-split-label]").textContent = `${label}ごとに1セット`;
}

function applyWordScope(book, { reset = false } = {}) {
  const s = state.word1;
  if (reset) {
    const saved = s.scopes?.[s.book];
    const namedSections = isGrammarPointsBook(book) || isBootCampBook(book);
    s.scope = saved?.scope ?? (namedSections ? "sections" : s.scope);
    if (isBootCampBook(book) && !saved) s.setLayout = "split";
    s.from = saved?.from ?? book?.min_no ?? "";
    s.to = saved?.to ?? book?.max_no ?? "";
    s.sections = saved?.sections ?? (namedSections ? wordSections(book).slice(0, 1) : null);
  }
  if (s.from === "") s.from = book?.min_no ?? "";
  if (s.to === "") s.to = book?.max_no ?? "";
  const sections = wordSections(book);
  if (s.scope !== "sections" || sections.length === 0) s.scope = "range";
  s.sections = Array.isArray(s.sections)
    ? sections.filter((no) => s.sections.includes(no))
    : sections.slice(0, qrMode ? 1 : sections.length);
  els.wordForm.querySelector(".section-checklist").innerHTML = sections.map((no) => {
    const unit = book.units?.find(unit => unit.section_no === no);
    const from = unit?.first_no ?? Math.max(book.min_no, (no - 1) * 100 + 1);
    const to = unit?.last_no ?? Math.min(book.max_no, no * 100);
    return `<label><input type="checkbox" name="sections" value="${no}" ${s.sections.includes(no) ? "checked" : ""} />
      ${escapeHtml(wordUnitName(book, no))} <small>No.${from}–${to}</small></label>`;
  }).join("");
  const points = isGrammarPointsBook(book);
  els.wordForm.elements.count.max = points ? "50" : "100";
  if (points && reset) s.count = 50;
  els.wordForm.querySelector("[data-word-direction]").hidden = points;
  if (points && Number(s.count) > 50) s.count = 50;
  writeForm(els.wordForm, points ? { ...s, direction: "meaning" } : s);
  showWordScope(book);
  updateBootCampScopeControls(book);
}

function saveWordScope() {
  const s = state.word1;
  if (!s.book) return;
  s.scopes = { ...s.scopes, [s.book]: { scope: s.scope, sections: s.sections, from: s.from, to: s.to } };
}

function sectionLabel(sections, book) {
  if (isGrammarPointsBook(book) || isBootCampBook(book)) return sections.map(no => wordUnitName(book, no)).join(" / ");
  const groups = [];
  for (const no of sections) {
    const group = groups.at(-1);
    if (group && no === group[1] + 1) group[1] = no;
    else groups.push([no, no]);
  }
  return `${book.units?.length ? "Unit" : "Section"} ${groups.map(([first, last]) =>
    first === last ? formatSection(first) : `${formatSection(first)}–${formatSection(last)}`).join(", ")}`;
}

const wordRange = {
  button: document.querySelector("#word-range-open"),
  dialog: document.querySelector("#word-range-dialog"),
  close: document.querySelector("#word-range-close"),
  csv: document.querySelector("#word-range-csv"),
  summary: document.querySelector("#word-range-summary"),
  scroll: document.querySelector(".word-range-scroll"),
  rows: document.querySelector(".word-range-table tbody"),
  current: null,
};

function resetWordRange() {
  wordRange.current = null;
  wordRange.button.disabled = true;
  if (wordRange.dialog.open) wordRange.dialog.close();
  wordRange.rows.replaceChildren();
  wordRange.summary.textContent = "";
}

wordRange.button.addEventListener("click", () => {
  if (!wordRange.current || wordRange.dialog.open) return;
  const { rows, description } = wordRange.current;
  const tableRows = document.createDocumentFragment();
  for (const entry of [...rows].sort((a, b) => a.no - b.no || a.sub_no - b.sub_no)) {
    const row = document.createElement("tr");
    const number = h("th", "word-range-number", String(entry.no));
    number.scope = "row";
    row.append(number, h("td", "word-range-head", escapeHtml(entry.headword)), h("td", "", escapeHtml(entry.meaning)));
    tableRows.append(row);
  }
  wordRange.rows.replaceChildren(tableRows);
  wordRange.summary.textContent = description;
  wordRange.dialog.showModal();
  wordRange.scroll.scrollTop = 0;
});

function wordRangeCsv(entries) {
  const quote = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';
  const sorted = [...entries].sort((a, b) => a.no - b.no || a.sub_no - b.sub_no);
  return "no,word,meaning\r\n" + sorted.map(e => [e.no, e.headword, e.meaning].map(quote).join(",")).join("\r\n") + "\r\n";
}

wordRange.csv?.addEventListener("click", () => {
  if (!wordRange.current || !wordRange.dialog.open) return;
  const csv = wordRangeCsv(wordRange.current.rows);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "works-word-range.csv";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
wordRange.close.addEventListener("click", () => wordRange.dialog.close());
wordRange.dialog.addEventListener("close", () => {
  if (!wordRange.dialog.open) wordRange.rows.replaceChildren();
  if (wordRange.current) wordRange.button.focus();
});

async function renderWord(isCurrent) {
  const book = wordBooks.find((b) => String(b.id) === String(state.word1.book));
  const s = isGrammarPointsBook(book) ? { ...state.word1, direction: "meaning" } : state.word1;
  if (!book) return renderEmpty("単語帳が登録されていません。");
  if (showingBootCampScope && isBootCampBook(book)) return renderBootCampScope(book, isCurrent);

  const from = clampInt(s.from, 1, 999999, book.min_no ?? 1);
  const to = clampInt(s.to, 1, 999999, book.max_no ?? from);
  const bySections = s.scope === "sections";
  const summary = els.wordForm.querySelector(".form-summary");
  if (bySections && s.sections.length === 0) {
    summary.textContent = "";
    return renderEmpty(`${book.units?.length ? "Unit" : "セクション"}を1つ以上選んでください。`);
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
  const split = bySections && s.setLayout === "split";
  const rangeLabel = bySections ? sectionLabel(s.sections, book) : `No.${from}〜${to}`;
  // The list shows the entire selection, not the sampled question sets.
  wordRange.current = pool.length ? {
    rows: pool,
    description: `${book.name} · ${rangeLabel} · ${pool.length.toLocaleString("ja-JP")}語`,
  } : null;
  wordRange.button.disabled = !wordRange.current;
  const groups = bySections ? s.sections.map(id => ({ id, label: sectionLabel([id], book) })) : [];
  const sets = buildSampledSets(pool, {
    groups,
    groupOf: row => book.units?.length
      ? book.units.find(unit => row.no >= unit.first_no && row.no <= unit.last_no)?.section_no
      : Math.ceil(row.no / 100),
    split,
    label: rangeLabel, count: n, order: s.order, seed: s.seed,
  });
  const nonempty = split
    ? showSeparateSummary(summary, sets, n, "問")
    : showCombinedSummary(summary, sets[0], n, "問");
  if (!nonempty.length) return renderEmpty("指定の範囲に該当する単語がありません。");

  // The print path has a single @page rule. Use one orientation even when a
  // short section has fewer questions than the others.
  const paper = qrMode && n === 100 && targetWord1Book(book.name) ? "A3" : "A4";
  const { orientation } = paper === "A3" ? {orientation:"landscape"} : wordLayout(Math.max(...nonempty.map(set => set.questions.length)));
  setPageOrientation(orientation, paper);
  els.preview.replaceChildren();
  const setsWithText = nonempty.map(set => {
    const scope = split ? [Number(set.groupId)] : bySections ? [...s.sections].sort((a,b) => a-b) : [from, to];
    return { ...set, sheetText: getSheetText(["word1", String(book.id), scope, bySections, s.direction, n], book.name) };
  });
  for (const { set: { questions, label, sheetText }, isAnswer } of printOutputPlan(setsWithText, s, { qr: qrMode })) {
    mountSheet(buildWordSheet({ book, questions, s, isAnswer, rangeLabel: label,
      subtitleSections: bySections && !split ? s.sections : [], orientation, paper, sheetText }));
  }
  fitWordSheets();
  if (document.fonts?.status === "loading") {
    void document.fonts.ready.then(() => {
      if (isCurrent()) fitWordSheets();
    });
  }
  fitSheetText();
  fitPreview();
  els.previewMeta.textContent = `${paper}${orientation === "portrait" ? "縦" : "横"}・${setCountLabel(nonempty, split, "問")}（${printOutputLabel(s, false, nonempty.length, { qr: qrMode })}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

function setCountLabel(sets, split, unit) {
  const total = sets.reduce((sum, { questions }) => sum + questions.length, 0);
  return `${split ? `${sets.length}セット・計` : ""}${total}${unit}`;
}

function showSeparateSummary(summary, sets, count, unit) {
  summary.textContent = `各セット最大${count}${unit}：` + sets.map(({ label, questions }) => {
    const size = questions.length;
    return `${label} ${size}${unit}${size < count ? (size ? "（全件）" : "（対象なし・印刷なし）") : ""}`;
  }).join(" / ");
  return sets.filter(set => set.questions.length);
}

function showCombinedSummary(summary, set, count, unit) {
  const size = set.questions.length;
  summary.textContent = `範囲内の該当 ${set.available} 件から ${size} ${unit}を出題します。` +
    (size < count ? "（出題数に満たないため、全件を出題）" : "");
  return size ? [set] : [];
}

// --- 文法Ⅰ ---

let grammarBooks = [];

// 問題文の記法: 改行はそのまま改行、[u]…[/u] は下線。 ( ) は手書き用の空欄。
// 正誤問題では下線部に①②③…の番号を自動で振る。
// Redrawn Kanizsa figure for Medical Grammar 1000, Unit 20. Keep it local
// so preview, print and PDF do not depend on an image request or credentials.
function kanizsaFigure() {
  const figure = h("figure", "fixed-exercise-figure");
  figure.append(h("div", null, `<svg width="108" height="98" viewBox="0 0 108 98" role="img" aria-label="カニッツァの三角形。3つの黒い円と3つの角から、重なった三角形が見える。">
    <rect width="108" height="98" fill="white"/>
    <path d="M43 24 54 6 65 24 M30 44 19 63 41 63 M76 44 87 63 65 63"
      fill="none" stroke="#202020" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M19 25 H30 A11 11 0 1 0 24.5 34.53 Z M88 25 H77 A11 11 0 1 1 82.5 34.53 Z
      M54 82 48.5 72.47 A11 11 0 1 0 59.5 72.47 Z" fill="#202020"/>
  </svg>`), h("figcaption", null, "Figure 1"));
  return figure;
}

function formatQuestionText(text, numberUnderlines, grammar1000 = false, writingBlanks = false, jSource = false) {
  text = String(text ?? "");
  const initials = grammar1000 || jSource ? /[（(](?:[ \t\u3000]+([a-zA-Z])[ \t\u3000]*|([a-zA-Z])[ \t\u3000]+)[)）]/g : /$^/g;
  let k = 0;
  const writing = /([（(])([ \t\u3000]*|[ \t\u3000]+[A-Za-z][ \t\u3000]*|[A-Za-z][ \t\u3000]+)([）)])/g;
  const single = writingBlanks && Array.from(text.matchAll(writing)).length === 1;
  const blankSize = single ? writingBlanks === "sentence" ? " is-sentence" : " is-wide" : "";
  return renderPrintMarkup(text, {plain: part => {
    if (grammar1000) {
      // Legacy single-line underline markup in this series.
      part = part.replace(/(?<!_)__([^_\n]+)__(?!_)/g, (_, body) => '[[u:' + body + ']]');
    }
    const safe = escapeHtml(part)
      .replace(/\[u\]([\s\S]*?)\[\/u\]|\[\[u(10|[1-9a-j])?:([\s\S]*?)\]\]/g, (_, original, number, marked) => {
        const alpha = number && /^[a-j]$/.test(number);
        const idx = number && !alpha ? Number(number) - 1 : k;
        const label = (number || (original !== undefined && numberUnderlines))
          ? `<span class="u-no">${alpha ? `(${number})` : choiceLabel(idx)}</span>` : "";
        k++;
        return `<span class="u-seg">${label}<u>${original ?? marked}</u></span>`;
      });
    const blanks = writingBlanks ? safe.replace(writing, (_, open, content, close) =>
      `<span class="g-blank j-a-inline-blank${blankSize}">${open}<span class="j-a-writing-space">${content.trim() || "&nbsp;"}</span>${close}</span>`)
      : safe.replace(/\([ \t]*\)/g, '<span class="g-blank">(　　)</span>')
        .replace(initials, (_, leading, trailing) => '<span class="g-blank g-initial-blank">( ' + (leading ?? trailing) + '\u3000)</span>');
    return blanks.replace(/\n/g, "<br>");
  }});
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
    q.choices.forEach((c, i) => list.append(h("span", null, `${choiceLabel(i)} ${renderPrintMarkup(c)}`)));
    content.append(list);
  }
  if (q.type === "order" && Array.isArray(q.choices)) {
    content.append(h("div", "g-words", `［ ${q.choices.map(c => renderPrintMarkup(c)).join(" ／ ")} ］`));
  }
  if (q.type !== "choice" && !content.querySelector(".works-markup-blank.mode-underline.size-full:not(.is-ref)") &&
      !(q.type === "fill" && content.querySelector(".works-markup-blank:not(.is-ref)"))) {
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
  content.append(h("div", "g-answer", renderAnswerMarkup(grammarAnswerText(q))));
  if (q.explanation) content.append(h("div", "g-expl", renderAnswerMarkup(q.explanation)));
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
  grammarBooks = (await apiGet("/print/grammar-books")).map(book =>
    book.name === BOOT_CAMP_BOOK + " 実地演習" ? { ...book, name: BOOT_CAMP_BOOK } : book);
  const select = els.grammarForm.elements.book;
  select.innerHTML = grammarBooks.map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join("");
  const s = state.grammar1;
  if (s.paper !== "A3") s.paper = "A4";
  if (s.setLayout !== "split") s.setLayout = "combined";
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
  s.units = Array.isArray(s.units) ? s.units.map(String).filter((id) => valid.has(id)) : units.map((u) => String(u.id)).slice(0, qrMode ? 1 : units.length);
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

  const units = book.units.filter(u => s.units.includes(String(u.id)));
  const pool = [];
  for (const batch of grammarUnitBatches(units)) {
    const entries = await apiGet(`/print/grammar-questions?unit_ids=${batch.join(",")}`);
    if (!isCurrent()) return;
    pool.push(...entries);
  }
  const n = clampInt(s.count, 1, GRAMMAR_MAX, 20);
  const split = s.setLayout === "split";
  const sets = buildSampledSets(pool, {
    groups: units.map(u => ({ id: u.id, label: u.name })), groupOf: row => row.unit_id, split,
    label: grammarUnitLabel(units), count: n, order: s.order, seed: s.seed,
  });
  const summary = els.grammarForm.querySelector(".form-summary");
  const nonempty = split
    ? showSeparateSummary(summary, sets, n, "題")
    : showCombinedSummary(summary, sets[0], n, "題");
  if (!nonempty.length) return renderEmpty("選択した単元に問題がありません。");

  const { paper } = s;
  const orientation = paper === "A3" ? "landscape" : "portrait";
  const layout = { paper, orientation };
  setPageOrientation(orientation, paper);
  els.preview.replaceChildren();
  const setsWithText = nonempty.map(set => {
    const scope = split ? [set.groupId] : [...s.units].map(String).sort();
    return { ...set, sheetText: getSheetText(["grammar1", String(book.id), scope, n], book.name) };
  });
  for (const { set: { questions, label, sheetText }, isAnswer } of printOutputPlan(setsWithText, s, { qr: qrMode })) {
    if (!isAnswer) {
      paginate(
        questions.map((q, i) => buildGrammarItem(q, i + 1)),
        { title: book.name, sheetText, subtitle: `${label}　${questions.length}題`, total: questions.length, isAnswer: false },
        layout,
      );
      continue;
    }
    const answerPaper=paperForAnswer("grammar1",paper);
    const answerOrientation=answerPaper==="A3"?"landscape":"portrait";
    const answerLayout={paper:answerPaper,orientation:answerOrientation};
    const answerItems = questions.map((q, i) => buildGrammarAnswerItem(q, i + 1));
    const answerHeader = { title: book.name, sheetText, subtitle: `${label}　${questions.length}題`, total: questions.length, isAnswer: true };
    let answers = paginate(answerItems, answerHeader, answerLayout);
    // 通常は標準間隔。20問以下で少しはみ出すときだけ余白を詰める。
    // それでも1枚に入らない長い解説は、読みやすい標準間隔で改ページする。
    if (answerOrientation === "portrait" && answerItems.length <= 20 && answers.length === 2
      && answers[1].querySelector(".sheet-body").childElementCount <= 2) {
      const remove = (pages) => pages.forEach((sheet) => sheet.parentElement.remove());
      remove(answers);
      answers = paginate(answerItems, answerHeader, { ...answerLayout, compactAnswers: true });
      if (answers.length > 1) {
        remove(answers);
        answers = paginate(answerItems, answerHeader, answerLayout);
      }
    }
  }
  fitSheetText();
  fitPreview();
  els.previewMeta.textContent = `${paper}${orientation === "landscape" ? "横" : "縦"}・${setCountLabel(nonempty, split, "題")}（${printOutputLabel(s, false, nonempty.length, { qr: qrMode })}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

// --- 文法Ⅱ: DBから固定された大問構成・問題・解答・解説を印刷 ---
const fixedGrammarCache = new Map();
let medicalReady = new Set();
function initGrammar2Form() {
  const s = state.grammar2;
  if (!FIXED_GRAMMAR_SERIES.has(s.series)) s.series = DEFAULT_GRAMMAR_SERIES;
  if (s.paper !== "A3") s.paper = "A4";
  if (typeof s.withAnswer !== "boolean") s.withAnswer = true;
  if (qrMode || s.jBLayout !== "original") s.jBLayout = "combined";
  els.grammar2Form.elements.series.replaceChildren(
    ...Array.from(FIXED_GRAMMAR_SERIES, ([id, parts]) => new Option(parts.join(" "), id)),
  );
  refreshFixedTestPicker();
  writeForm(els.grammar2Form, s);
}

function fixedGrammarChoices(series) {
  const units=fixedGrammarUnitLabels(series);
  if (series===MEDICAL_GRAMMAR_1000_KEY) return new Map([...units].filter(([no])=>medicalReady.has(no)));
  return units || new Map(FIXED_TESTS.map(no => [no, series === SHOWA_GRAMMAR_KEY ? showaRoundLabel(no) : `Test ${no}`]));
}

function refreshFixedTestPicker() {
  const s = state.grammar2;
  els.grammar2Form.querySelector("[data-j-b-layout]").hidden = qrMode || s.series !== "j-grammar-b";
  els.grammar2Form.querySelector("#grammar2-test-label").textContent = fixedGrammarUnitLabels(s.series) ? "単元" : "テスト";
  renderFixedChecklist(els.grammar2Form, s, s.series, fixedGrammarChoices(s.series), "test");
}

function word2ChoiceMap(book) {
  return new Map(word2Ranges(book).map(({ value, label }) => [value, label]));
}

function selectedFixedIds(s, catalog, choices) {
  const stored = s.selections?.[catalog];
  if (!Array.isArray(stored)) return [...choices.keys()].slice(0, 1);
  return [...choices.keys()].filter(id => stored.includes(id));
}

function renderFixedChecklist(form, s, catalog, choices, legacyKey) {
  if (!s.selections || typeof s.selections !== "object" || Array.isArray(s.selections)) s.selections = {};
  if (!Array.isArray(s.selections[catalog]) && choices.has(s[legacyKey])) s.selections[catalog] = [s[legacyKey]];
  delete s[legacyKey];
  const picked = new Set(selectedFixedIds(s, catalog, choices));
  const checklist = form.querySelector("[data-fixed-choices]");
  checklist.replaceChildren(...[...choices].map(([id, label]) => {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "fixedSelections";
    checkbox.value = id;
    checkbox.checked = picked.has(id);
    const row = document.createElement("label");
    row.append(checkbox, label);
    return row;
  }));
}

function saveFixedChecklist(form, s, catalog) {
  s.selections[catalog] = [...form.querySelectorAll('input[name="fixedSelections"]:checked')].map(input => input.value);
}

function fixedSetCountLabel(ids, count, unit) {
  return ids.length > 1 ? `${ids.length}セット・計${count}${unit}` : `${count}${unit}`;
}

// Small concurrent batches preserve catalogue order and don't start more
// requests once a newer selection has superseded this preview.
async function loadFixedBatch(ids, choices, isCurrent, load) {
  const bundles = [];
  for (let i = 0; i < ids.length && isCurrent(); i += 4) {
    const part = await Promise.all(ids.slice(i, i + 4).map(async id => {
      try { return await load(id); }
      catch (error) { throw new Error(`${choices.get(id)}：${error?.message || error}`); }
    }));
    bundles.push(...part);
  }
  return bundles;
}

function fixedOptionLabel(index, labels) {
  const explicit = labels?.[index];
  return explicit ? /^[a-z]$/i.test(explicit) ? `(${explicit})` : explicit : choiceLabel(index);
}

function fixedChoices(options, labels, showDefaultLabels = true, grammar1000 = false, jSource = false, shared = false, series = "") {
  const choices = h("div", "g-choices");
  if (jSource) {
    choices.classList.add("j-source-choices", "j-cols-" + jChoiceColumns(options, shared, series));
  } else if (options.some(choice => choice.length > (series === SHOWA_GRAMMAR_KEY ? 22 : 14))) choices.classList.add("is-long");
  else if (options.length >= 5) choices.classList.add("has-many");
  options.forEach((choice, i) => {
    let raw = showDefaultLabels || labels ? fixedOptionLabel(i, labels) : "";
    // J-series uses a., b., c. for labelled choices; keep other explicit symbols.
    if (jSource && /^[（(][a-z][）)]$/i.test(raw)) raw = raw[1] + ".";
    const label = raw ? escapeHtml(raw) + " " : "";
    choices.append(h("span", null, label + formatQuestionText(choice, false, grammar1000)));
  });
  return choices;
}
function fixedPrintedNo(q, series) {
  const raw = q.sourceLabel;
  const printed = raw != null && J_GRAMMAR_SERIES.has(series) ? jPrintedNo(raw) : raw;
  const node = h("div", raw ? "g-no fixed-source-no" + (/^\d+(?:-[a-z])?$/.test(raw) ? " source-no-period" : "") : "g-no",
    escapeHtml(printed ?? (series === SHOWA_GRAMMAR_KEY ? String(q.no) : String(q.no).padStart(3, "0"))));
  if (raw != null) node.dataset.sourceLabel=raw;
  return node;
}

function jOrderLine(parts, aSeries) {
  const line = h("div", "g-line j-order-line" + (aSeries ? " j-a-order-line" : ""));
  line.setAttribute("role", "img");
  line.setAttribute("aria-label", "整序の解答欄");
  if (parts.prefix) line.append(h("span", "j-order-fixed", escapeHtml(parts.prefix)));
  line.append(h("span", "j-order-rule"));
  if (parts.suffix) line.append(h("span", "j-order-fixed", escapeHtml(parts.suffix)));
  return line;
}

function fixedQuestion(q, grammar1000, jWriting = false, directions = "", source = "", series = "", sharedOptions = null, unit = "") {
  const jSource = J_GRAMMAR_SERIES.has(series);
  const plainKind = q.kind === "order" ? "order" : q.kind === "choice" ? "choice" : "fill";
  const item = h("div", `g-item g-${plainKind} fixed-question`);
  const no = fixedPrintedNo(q,series);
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
  const jFill = jWriting && q.kind === "fill";
  const jOrder = jSource && q.kind === "order";
  const writing = jFill && (/関係代名詞を用いて.{0,8}文にしなさい|強調する文をつくりなさい/.test(directions) ? "sentence" : "word");
  const order = jOrder ? jOrderParts(q.stem, q.options) : null;
  const bankSlotPrompt = jBankSlotPrompt(q,series);
  const restoredInlineChoices = jInlineChoiceParts(q,directions,series,{unit,sharedOptions});
  const format = text => formatQuestionText(text, q.kind.startsWith("error_"), grammar1000, writing, jSource);
  if (q.stem) {
    if (order?.replace) {
      const {before, after} = order.replace;
      col.append(h("div", "g-question", format(before) +
        renderWordBank(order.replace.items, {layout:"inline",separator:"slash",frame:"brackets"}) + format(after)));
    } else if (restoredInlineChoices) {
      col.append(h("div", "g-question", format(restoredInlineChoices.before) +
        renderWordBank(q.options,{layout:"inline",separator:"slash",frame:"parentheses"}) + format(restoredInlineChoices.after)));
    } else col.append(h("div", "g-question", format(q.stem)));
  }
  const inlineWriting = Boolean(q.kind === "fill" && (col.querySelector(".works-markup-blank:not(.is-ref)") ||
    jSource && col.querySelector(".j-a-inline-blank,.g-blank:not(.is-ref)")));
  const explicitLine = Boolean(col.querySelector(".works-markup-blank.mode-underline.size-full:not(.is-ref)"));
  const sourceWriting = jWriting && q.kind === "fill" && !inlineWriting && !explicitLine;
  const correction = !explicitLine && !col.querySelector(".works-markup-blank:not(.is-ref),.g-blank") &&
    jCorrectionResponse(q,directions,series,unit,[...col.querySelectorAll(".u-no,.works-markup-underlined-label")].map(label=>label.textContent));
  if (correction) {
    col.classList.add("j-correction-content");
    const response=h("div","j-correction-response"+(correction.labels.length ? " is-multiple" : ""));
    for(const label of correction.labels.length ? correction.labels : [""]) {
      response.append(h("span","j-correction-response-item", escapeHtml(label) + renderPrintMarkup('[blank mode="parenthesis" size="wide" /]')));
    }
    col.append(response);
  }
  const roleLabels = sourceWriting
    ? jRoleResponseLabels(directions, [...col.querySelectorAll(".u-no,.works-markup-underlined-label")].map(label=>label.textContent))
    : null;
  if (roleLabels) {
    const responses = h("div", "j-role-responses");
    for (const label of roleLabels) responses.append(h("span","j-role-response",
      escapeHtml(label) + renderPrintMarkup('[blank mode="parenthesis" /]')));
    col.append(responses);
  }
  const patternTranslation = sourceWriting && !roleLabels && jPatternTranslation(directions);
  if (patternTranslation) {
    col.classList.add("j-pattern-translation-content");
    const response = h("div","j-pattern-translation-response");
    response.append(h("span","j-pattern-response","第 " + renderPrintMarkup('[blank mode="parenthesis" /]') + " 文型"),
      h("span","j-translation-response",'「<span class="j-translation-space">&nbsp;</span>」'));
    col.append(response);
  }
  const complementResponse = sourceWriting && !roleLabels && !patternTranslation &&
    jComplementResponse(directions,col.querySelectorAll(".u-seg u,.works-markup-underlined u").length);
  const inlineChoices = jSource && ["fill","choice"].includes(q.kind) && !q.options.length &&
    !q.answerLabel && !q.answerLabels?.length && jInlineChoices(q.stem);
  const sharedResponse = !inlineWriting && !explicitLine && !inlineChoices &&
    !col.querySelector(".g-blank:not(.is-ref)") && jSharedMatchingResponse(q,directions,series,sharedOptions);
  if (inlineWriting || jOrder || explicitLine || jSource) item.classList.add("j-a-writing-row");
  if (q.kind === "choice" && q.options.length && !restoredInlineChoices) {
    const labels = q.optionLabels || jDefaultOptionLabels(q,series);
    const choices = fixedChoices(q.options, labels, true, grammar1000, jSource, false, series);
    if (q.combination) {
      choices.classList.add("is-combination");
      col.append(h("div", "fixed-combination-guide", "組み合わせを1つ選択（前の空所 / 後の空所）"));
    }
    col.append(choices);
  } else if (q.kind === "order" && q.options.length && !order?.bankMatches) {
    if (jSource) col.append(h("div", "g-words", renderWordBank(q.options, {layout:"inline",separator:"slash",frame:"brackets"})));
    else col.append(h("div", "g-words", `［ ${q.options.map(c => renderPrintMarkup(c)).join(" ／ ")} ］`));
  }
  if (jOrder && !explicitLine && !bankSlotPrompt) {
    col.append(jOrderLine(order,jWriting));
  } else if (!explicitLine && !correction && !roleLabels && !sharedResponse && !patternTranslation && !complementResponse && ((q.kind === "fill" && !inlineWriting && !inlineChoices) || q.kind === "error_correction" || (!jOrder && q.kind === "order" && !q.options.length))) {
    col.append(h("div", "g-line", q.kind === "error_correction" ? "記号（　　）　訂正" : ""));
  }
  if (source) col.append(h("div", "fixed-question-source", "[" + escapeHtml(source) + "]"));
  item.append(col);
  // J source sheets have no detached answer box beside ordinary multiple-choice
  // questions. Shared matching items retain a dedicated parenthesized response.
  if (q.combination) {
    item.classList.remove("j-a-writing-row");
    item.append(h("div","g-box"));
  } else if (sharedResponse || complementResponse || jSource && q.kind === "choice" && !q.options.length && q.answerLabel && !col.querySelector(".g-blank:not(.is-ref)")) {
    item.classList.remove("j-a-writing-row");
    item.append(h("span", "j-source-response", "(　　)"));
  } else if (!jSource && !inlineWriting && !jOrder && !explicitLine) {
    item.append(h("div", ["choice", "error_choice"].includes(q.kind) ? "g-box" : "g-spacer"));
  }
  return item;
}

function jGrammarAAnswer(answer) {
  return answer
    .replace(/^(第[1-5１-５一二三四五]文型)[。．][ \t]*(?=\S)/u, "$1 / ")
    .replace(/[、，,][ \t]*(?=[①-⑳]|[（(][a-z][）)])/gi, " / ");
}

function fixedAnswer(q, section, jWriting = false, series = "", unit = "") {
  const item = h("div", "g-item g-answer-item");
  item.append(fixedPrintedNo(q,series));
  const col = h("div", "g-content");
  const inlineMarks = Array.from(q.stem.matchAll(/\[\[u([a-j]):|\[underlined\s+[^\]\n]*?label=(?:"|“)(?:\()?([a-j])(?:\))?(?:"|”)/g), m => m[1] || m[2]);
  const labels = q.optionLabels || jDefaultOptionLabels(q,series) || (q.options.length ? null : section.sharedOptionLabels) || (inlineMarks.length ? inlineMarks : null);
  const indices = q.answerLabels || (Number.isInteger(q.answerLabel) && q.answerLabel > 0 ? [q.answerLabel] : []);
  const markers = indices.map(i => fixedOptionLabel(i - 1, labels));
  const prefix = !jInlineChoiceParts(q,section.directions,series,{unit,sharedOptions:section.sharedOptions}) && markers.length && !q.answer.startsWith(markers[0]) ? markers.join("・") + " " : "";
  col.append(h("div", "g-answer", renderAnswerMarkup(prefix + (jWriting ? jGrammarAAnswer(q.answer) : q.answer),{grammar1000:usesGrammar1000Format(series)})));
  const explanation = series === SHOWA_GRAMMAR_KEY ? q.explanation.replace(/\s*\n\s*/g, " ") : jCompactBExplanation(q.explanation, series);
  col.append(h("div", "g-expl fixed-explanation", renderAnswerMarkup(explanation,{grammar1000:usesGrammar1000Format(series)})));
  item.append(col);
  return item;
}

function paginateFixed(bundle, { paper, orientation, series, sheetText, jBLayout }, isAnswer) {
  const [title, edition] = FIXED_GRAMMAR_SERIES.get(series);
  const subtitle = [edition, bundle.unitTitle || (series === SHOWA_GRAMMAR_KEY ? showaRoundLabel(bundle.test) : `Test ${bundle.test}`)].filter(Boolean).join(" ");
  const columnCount = orientation === "landscape" ? 2 : 1;
  const grammar1000 = usesGrammar1000Format(series);
  const jWriting = series === "j-grammar-a";
  const jSource = J_GRAMMAR_SERIES.has(series);
  let count = 0;
  let col = null;
  let cols = [];
  let idx = 0;
  const nextColumn = () => {
    if (idx >= cols.length) {
      const {sheet, body} = makeSheet(orientation, paper);
      if (jWriting) sheet.classList.add("sheet-j-grammar-a");
      if (jSource) sheet.classList.add("sheet-j-source");
      if (series === SHOWA_GRAMMAR_KEY) sheet.classList.add("sheet-showa-prediction");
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
  const showMedicalSources = !isAnswer && series === MEDICAL_GRAMMAR_1000_KEY;
  const sectionHeading = (section, source) => {
    const heading = h("div", "fixed-section-title");
    const storedLabel = section.label || `大問 ${section.position}`;
    const printedLabel = ["j-grammar-a","j-grammar-b"].includes(series) ? storedLabel.replace(/^大問\s+(\d{1,2})$/u,"$1") : storedLabel;
    const sourceNo = jSource && /^(\d{1,2})(?=$|[.．\s\[（(])/.exec(printedLabel);
    if (sourceNo && !isAnswer) heading.classList.add("j-source-numbered-heading");
    heading.append(h("strong", null, sourceNo ? '<span class="j-source-section-number">' + sourceNo[1] + '</span>' +
      escapeHtml(printedLabel.slice(sourceNo[1].length)) : escapeHtml(printedLabel)));
    if (source) heading.append(h("span", "fixed-section-source", "[" + escapeHtml(source) + "]"));
    if (!isAnswer) heading.append(h("p", null, renderPrintMarkup(section.directions)));
    if (!isAnswer && section.context)
      heading.append(h("div", "fixed-section-context", formatQuestionText(section.context, false, grammar1000)
        .replace(/\[(\d{3,4})\]/g, '<span class="fixed-numbered-blank">[$1]</span>')));
    if (!isAnswer && series === MEDICAL_GRAMMAR_1000_KEY && bundle.test === "20" &&
        section.position === 3 && section.label === "Exercise") {
      heading.append(kanizsaFigure());
    }
    if (!isAnswer && section.sharedOptions?.length && section.sharedOptionsPlacement !== "after")
      heading.append(sharedBank(section));
    return heading;
  };
  const sharedBank = (section) => {
    const choices = fixedChoices(section.sharedOptions, section.sharedOptionLabels, !bundle.unitTitle, grammar1000, jSource, true, series);
    choices.classList.add("fixed-shared-options");
    return choices;
  };
  for (const sec of bundle.sections) {
    const sources = showMedicalSources
      ? sec.questions.map(q => medicalGrammarSource(bundle.test, q.sourceLabel, q.no)) : [];
    // Move attribution to the Exercise heading only when every item is known to share it.
    const sectionSource = /^Exercise(?: [12])?$/.test(sec.label) && sources[0] &&
      sources.every(source => source === sources[0]) ? sources[0] : "";
    for (const [i, sourceQuestion] of sec.questions.entries()) {
      const question = jBLayout === "original" ? sourceQuestion : combineJGrammarBChoices(series, sourceQuestion);
      const source = sectionSource ? "" : sources[i] ?? "";
      const row = isAnswer ? fixedAnswer(question, sec, jWriting, series, bundle.test)
        : fixedQuestion(question, grammar1000, jWriting, sec.directions, source, series, sec.sharedOptions, bundle.test);
      const bankAfter = !isAnswer && i === sec.questions.length - 1 &&
        sec.sharedOptionsPlacement === "after" && sec.sharedOptions?.length ? sharedBank(sec) : null;
      if (!col) nextColumn();
      const hadContent = col.childElementCount > 0;
      const heading = i === 0 ? sectionHeading(sec, sectionSource) : null;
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
  const s = state.grammar2;
  const { series, paper } = s;
  const choices = fixedGrammarChoices(series);
  const tests = selectedFixedIds(s, series, choices);
  if (!tests.length) return renderEmpty("印刷するテスト・単元を1つ以上選んでください。");
  renderEmpty(`${tests.length}セットを読み込んでいます…`);
  const bundles = await loadFixedBatch(tests, choices, isCurrent, async test => {
    const unit = fixedGrammarUnitLabels(series)?.get(test);
    const path = `/print/grammar2/${series}/text/${test}`;
    const bundle = fixedGrammarCache.get(path) ?? await apiGet(path, { cache: false });
    if (bundle?.version !== 2 || bundle.test !== test || typeof bundle.title !== "string" ||
        (unit && bundle.unitTitle !== unit) ||
        !Array.isArray(bundle.sections) || !bundle.sections.length ||
        !bundle.sections.every(section => Array.isArray(section.questions) && section.questions.length &&
          section.questions.every(q => typeof q.stem === "string" && Array.isArray(q.options))) ||
        bundle.sections.reduce((sum, section) => sum + section.questions.length, 0) !== bundle.count) {
      throw new Error("テストデータが不完全です。");
    }
    fixedGrammarCache.set(path, bundle);
    if (fixedGrammarCache.size > 40) fixedGrammarCache.delete(fixedGrammarCache.keys().next().value);
    return bundle;
  });
  if (!isCurrent()) return;
  const orientation = paper === "A3" ? "landscape" : "portrait";
  const title = FIXED_GRAMMAR_SERIES.get(series)[0];
  const sets = bundles.map(bundle => ({
    bundle, layout: { paper, orientation, series, jBLayout:qrMode ? "combined" : s.jBLayout, sheetText: getSheetText(["grammar2", series, bundle.test], title) }
  }));
  setPageOrientation(orientation, paper);
  els.preview.replaceChildren();
  for (const { set: { bundle, layout }, isAnswer } of printOutputPlan(sets, s, { qr: qrMode })) {
    const size=isAnswer ? paperForAnswer("grammar2",paper) : paper;
    paginateFixed(bundle,{...layout,paper:size,orientation:size==="A3"?"landscape":"portrait"},isAnswer);
  }
  fitSheetText();
  fitPreview();
  const total = bundles.reduce((sum, b) => sum + b.count, 0);
  els.previewMeta.textContent = `${paper}${orientation === "landscape" ? "横" : "縦"}・${fixedSetCountLabel(tests, total, "題")}（${printOutputLabel(s, true, tests.length, { qr: qrMode })}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

// Workbook contents live in the authenticated Works materials library, not Pages.
const READING_ROUNDS = new Map(FIXED_TESTS.map(id => [id, `第${Number(id)}回`]));
const readingRoundChoices = series => series === INTERPRETATION_SERIES ? INTERPRETATION_ROUNDS : READING_ROUNDS;

function initReadingForm() {
  const s = state.reading1;
  if (!READING_SERIES.has(s.series)) s.series = "high-cloze";
  if (s.paper !== "A3") s.paper = "A4";
  els.readingForm.elements.series.replaceChildren(...Array.from(READING_SERIES, ([key, v]) =>
    new Option(v.label, key)));
  writeForm(els.readingForm, s);
  refreshReadingChecklist();
}

function refreshReadingChecklist() {
  const s = state.reading1;
  renderFixedChecklist(els.readingForm, s, s.series, readingRoundChoices(s.series));
}

async function loadReadingPacket(series, needsAnswerTitle) {
  const endpoint = "/material-library";
  const filesInFolder = async ({optional = false} = {}) => {
    const folders = await apiGet(endpoint + "/folders", {cache:false});
    const matches = folders.filter(folder => folder.parent_id == null && folder.name === READING_FOLDER);
    if (matches.length > 1 && !optional) throw new Error("長文Ⅰデータのフォルダが重複しています。");
    return matches.length === 1 ? apiGet(endpoint + "/files?folder_id=" + encodeURIComponent(matches[0].id), {cache:false}) : [];
  };
  const loadLegacyTitles = async files => {
    const titleFiles = files.filter(entry => entry.name === READING_TITLES_FILE);
    if (titleFiles.length !== 1 || !(titleFiles[0].size > 0 && titleFiles[0].size <= READING_TITLES_MAX_BYTES)) return null;
    return apiGet(endpoint + "/files/" + encodeURIComponent(titleFiles[0].id) + "/download", {cache:false}).catch(() => null);
  };

  const isInterpretation = READING_SERIES.get(series)?.interpretation === true;
  const primary = await apiGet("/print/private-packets/reading1/" + encodeURIComponent(series), {cache:false, missing:true});
  if (primary) {
    const packet = validateReadingPacket(series, primary.packet, {requireEdition:primary.edition});
    if (primary.edition || !needsAnswerTitle) return packet;
    const titles = await apiGet("/print/private-packets/reading1-titles", {cache:false, missing:true});
    if (titles) return attachReadingTitles(packet, titles.packet);
    // Only the optional title needs a legacy lookup. Never replace the validated private packet.
    const files = await filesInFolder({optional:true}).catch(() => []);
    return attachReadingTitles(packet, await loadLegacyTitles(files));
  }

  const files = await filesInFolder();
  const {file, edition} = selectReadingFile(files, series);
  if (!file) return null;
  if (file.size < 1 || file.size > READING_MAX_BYTES) throw new Error("教材データのサイズが不正です。");
  const packet = await apiGet(endpoint + "/files/" + encodeURIComponent(file.id) + "/download", {cache:false});
  const validated = validateReadingPacket(series, packet, {requireEdition:edition});
  if (edition || !needsAnswerTitle || isInterpretation) return validated;
  return attachReadingTitles(validated, await loadLegacyTitles(files));
}

function paginateReading(round, { series, paper, orientation, showTitle }, isAnswer) {
  const rule = READING_SERIES.get(series);
  const title = rule.label;
  const subtitle = `第${round.round}回`;
  const sheetText = getSheetText(["reading1", series, round.round], title);
  let columns = [];
  let columnIndex = 0;
  let pages = 0;
  const problemColumns = [];
  function newColumn() {
    if (columnIndex >= columns.length) {
      const { sheet, body } = makeSheet(orientation, paper);
      sheet.classList.add("sheet-reading");
      if (rule.interpretation) sheet.classList.add("sheet-reading-interpretation");
      sheet.dataset.readingRound = round.round;
      sheet.dataset.readingAnswer = String(isAnswer);
      body.classList.add("fixed-columns");
      columns = Array.from({ length: paper === "A3" ? 2 : 1 }, () => h("div", "fixed-column reading-column"));
      if (rule.interpretation && !isAnswer) {
        body.classList.add("reading-interpretation-problem-body");
        body.append(h("p", "reading-instructions reading-interpretation-instructions", "次の英文を日本語に訳しなさい。"));
        problemColumns.push(columns);
      }
      body.append(...columns);
      sheet.append(sheetHeader({ title, subtitle, total: round.questions.length, isAnswer, continued: pages > 0, sheetText }), body);
      mountSheet(sheet);
      pages++;
      columnIndex = 0;
    }
    return columns[columnIndex++];
  }
  let col = newColumn();
  for (const [index, block] of readingBlocks(round, rule, { showTitle, isAnswer }).entries()) {
    if (rule.interpretation && paper === "A3" && index === 2 && columnIndex === 1) col = newColumn();
    const hadContent = col.childElementCount > 0;
    col.append(block);
    // Measure against the final paper column, not the scaled preview viewport.
    const grid = block.querySelector('.reading-options-across[lang="en"]');
    if (grid) {
      const wraps = [...grid.children].some(option => {
        const text = option.lastElementChild;
        const range = document.createRange();
        range.selectNodeContents(text);
        const lines = [...range.getClientRects()];
        return lines.length > 1 || text.scrollWidth > text.clientWidth + 1;
      });
      grid.classList.toggle("reading-options-paired", wraps);
    }
    if (col.scrollHeight > col.clientHeight + 1 && hadContent) {
      block.remove();
      col = newColumn();
      col.append(block);
    }
    if (col.scrollHeight > col.clientHeight + 1) throw new Error(`第${round.round}回の内容が用紙に収まりません。`);
  }
  // Give every problem an equal-height slot where the natural question blocks fit.
  // Reserve a little space below the last slot; never compress a longer question.
  const entriesPerColumn = paper === "A3" ? 2 : 4;
  for (const pageColumns of problemColumns) {
    if (!pageColumns.every(column => column.childElementCount === entriesPerColumn)) continue;
    const available = Math.min(...pageColumns.map(column => column.clientHeight));
    const slot = Math.floor(available * .94 / entriesPerColumn);
    if (!pageColumns.every(column => [...column.children].every(block => block.offsetHeight <= slot))) continue;
    for (const column of pageColumns) column.style.setProperty("--interpretation-row", slot + "px");
  }
}

async function renderReading(isCurrent) {
  const s = state.reading1;
  const { series, paper, withAnswer, showTitle } = s;
  const ids = selectedFixedIds(s, series, readingRoundChoices(series));
  if (!ids.length) return renderEmpty("印刷する回を1つ以上選んでください。");
  renderEmpty("教材を読み込んでいます…");
  const packet = await loadReadingPacket(series, withAnswer && showTitle);
  if (!isCurrent()) return;
  if (!packet) return renderEmpty("この教材は準備中です。");
  const orientation = paper === "A3" ? "landscape" : "portrait";
  // Wait for the printable web font before measuring. Token prevents stale pagination.
  await document.fonts?.ready;
  if (!isCurrent()) return;
  setPageOrientation(orientation, paper);
  els.preview.replaceChildren();
  for (const { set: id, isAnswer } of printOutputPlan(ids, s, { qr: qrMode })) {
    const size=isAnswer ? paperForAnswer("reading1",paper) : paper;
    paginateReading(packet.rounds[Number(id) - 1], {
      series,paper:size,orientation:size==="A3"?"landscape":"portrait",showTitle
    },isAnswer);
  }
  fitSheetText();
  fitPreview();
  const count = READING_SERIES.get(series).count * ids.length;
  els.previewMeta.textContent = `${paper}${paper === "A3" ? "横" : "縦"}・${fixedSetCountLabel(ids, count, "問")}（${printOutputLabel(s, true, ids.length, { qr: qrMode })}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

// 文法Ⅲ: A4固定・教材は認証済みの教材管理から取得する。
let currentGrammar3Choices = new Map();
let currentGrammar3Series = null;

function initGrammar3Form() {
  const s = state.grammar3;
  if (!GRAMMAR3_BOOKS.has(s.series)) s.series = "rapid";
  els.grammar3Form.elements.series.replaceChildren(...[...GRAMMAR3_BOOKS].map(([id,[title]]) => new Option(title,id)));
  writeForm(els.grammar3Form, s);
}

function refreshGrammar3Checklist() {
  currentGrammar3Choices = new Map();
  currentGrammar3Series = null;
  renderFixedChecklist(els.grammar3Form, state.grammar3, state.grammar3.series, currentGrammar3Choices);
}

async function loadGrammar3Units(series, {cache = false} = {}) {
  const primary = await apiGet("/print/private-packets/grammar3/" + encodeURIComponent(series), {cache, missing:true});
  if (primary) return validateGrammar3(primary.packet);
  const [, filename] = GRAMMAR3_BOOKS.get(series);
  const base = "/material-library";
  const folders = await apiGet(base + "/folders", {cache});
  const exact = folders.filter(f => f.parent_id == null && f.name === GRAMMAR3_FOLDER);
  if (exact.length > 1) throw new Error("文法Ⅲの教材フォルダが重複しています。");
  if (!exact.length) return [];
  const files = await apiGet(base + "/files?folder_id=" + encodeURIComponent(exact[0].id), {cache});
  const matches = files.filter(f => f.name === filename);
  if (!matches.length) return [];
  if (matches.length !== 1 || !(matches[0].size > 0 && matches[0].size <= GRAMMAR3_LIMIT))
    throw new Error("文法Ⅲの教材ファイルを特定できません。");
  return validateGrammar3(await apiGet(base + "/files/" + encodeURIComponent(matches[0].id) + "/download", {cache}));
}

async function renderGrammar3(isCurrent) {
  const s = state.grammar3;
  const {series} = s;
  const [title] = GRAMMAR3_BOOKS.get(series);
  renderEmpty("教材を読み込んでいます…");
  const units = await loadGrammar3Units(series);
  if (!isCurrent()) return;
  if (!units.length) return renderEmpty("この教材は準備中です。");
  await document.fonts?.ready;
  if (!isCurrent()) return;
  currentGrammar3Choices = new Map(units.map(unit => [unit.id, unit.title]));
  currentGrammar3Series = series;
  renderFixedChecklist(els.grammar3Form, s, series, currentGrammar3Choices);
  const picked = new Set(selectedFixedIds(s, series, currentGrammar3Choices));
  if (!picked.size) return renderEmpty("印刷する単元を1つ以上選んでください。");
  setPageOrientation("portrait", "A4");
  els.preview.replaceChildren();
  for (const { set: unit, isAnswer } of printOutputPlan(units.filter(unit => picked.has(unit.id)), s, { qr: qrMode })) {
    const {sheet,body} = makeSheet("portrait", "A4");
    sheet.classList.add("sheet-grammar3");
    sheet.dataset.grammar3Unit = unit.id;
    sheet.dataset.grammar3Answer = String(isAnswer);
    body.append(grammar3Body(unit,isAnswer));
    const sheetText = getSheetText(["grammar3",series,unit.id],title);
    sheet.append(sheetHeader({title,subtitle:`Review Test　${unit.title}`,total:GRAMMAR3_TOTAL,isAnswer,sheetText}),body);
    mountSheet(sheet);
    if (body.scrollHeight > body.clientHeight + 1) sheet.classList.add("g3-dense");
    if (body.scrollHeight > body.clientHeight + 1) throw new Error(`${unit.title}がA4に収まりません。`);
  }
  fitPreview();
  els.previewMeta.textContent = `A4縦・${picked.size}単元（1単元50点・${printOutputLabel(s, false, picked.size, { qr: qrMode })}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

// --- フォームと状態の同期 ---

function updatePrintOutputControls(form, s, changed = "") {
  const questionField = form.querySelector("[data-print-question-toggle]");
  const orderField = form.querySelector("[data-print-output-order]");
  normalizePrintOutput(s, { fixed: Boolean(questionField), qr: qrMode, changed });
  if (questionField) {
    questionField.hidden = qrMode;
    form.elements.withQuestion.checked = s.withQuestion;
  }
  form.elements.withAnswer.checked = s.withAnswer;
  // A combined sampled test has one set; range selection in Word I is also one.
  const split = s.setLayout === "split" && (form !== els.wordForm || s.scope === "sections");
  orderField.hidden = qrMode || s.withQuestion === false || !s.withAnswer || (!questionField && !split);
  form.elements.outputOrder.value = s.outputOrder;
}

function writeForm(form, s) {
  for (const el of form.elements) {
    if (!el.name || ["units", "sections", "fixedSelections"].includes(el.name) || !(el.name in s)) continue;
    if (el.type === "radio") el.checked = String(s[el.name]) === el.value;
    else if (el.type === "checkbox") el.checked = Boolean(s[el.name]);
    else el.value = s[el.name] ?? "";
  }
  updatePrintOutputControls(form, s);
}

function readForm(form, s, changed = "") {
  for (const el of form.elements) {
    if (!el.name || ["units", "sections", "fixedSelections"].includes(el.name)) continue;
    if (el.type === "radio") {
      if (el.checked) s[el.name] = el.value;
    } else if (el.type === "checkbox") {
      s[el.name] = el.checked;
    } else if (el.tagName !== "BUTTON") {
      s[el.name] = el.value;
    }
  }
  updatePrintOutputControls(form, s, changed);
}

let showingWord2Scope = false;
const word2ScopeToggle = els.word2Form.querySelector("[data-word2-scope-toggle]");

function updateWord2ScopeControls() {
  const supported = state.word2.book === WORD2_SCOPE_BOOK;
  if (!supported) showingWord2Scope = false;
  word2ScopeToggle.hidden = !supported;
  word2ScopeToggle.textContent = showingWord2Scope ? "テストに戻る" : "出題範囲表";
  for (const key of ["paper", "answers", "ranges", "hint"])
    els.word2Form.querySelector(`[data-word2-test-${key}]`).hidden = showingWord2Scope;
  for (const key of ["paper", "bold", "hint"])
    els.word2Form.querySelector(`[data-word2-scope-${key}]`).hidden = !showingWord2Scope;
}

word2ScopeToggle.addEventListener("click", () => {
  showingWord2Scope = !showingWord2Scope;
  updateWord2ScopeControls();
  void render();
});

async function loadWord2Scope() {
  const primary = await apiGet("/print/private-packets/medical-vocab-scope", {cache:false, missing:true});
  if (primary) return validateWord2Scope(primary.packet);
  const library = "/material-library";
  const folders = await apiGet(library + "/folders", {cache:false});
  const matches = folders.filter(folder => folder.parent_id == null && folder.name === WORD2_SCOPE_FOLDER);
  if (matches.length !== 1) throw new Error("出題範囲の教材フォルダを特定できません。");
  const files = await apiGet(library + "/files?folder_id=" + encodeURIComponent(matches[0].id), {cache:false});
  const found = files.filter(file => file.name === WORD2_SCOPE_FILE);
  if (found.length !== 1 || !(found[0].size > 0 && found[0].size <= WORD2_SCOPE_MAX_BYTES))
    throw new Error("出題範囲の教材ファイルがありません。");
  return validateWord2Scope(await apiGet(library + "/files/" + encodeURIComponent(found[0].id) + "/download", {cache:false}));
}

async function renderBootCampScope(book, isCurrent) {
  const {scopeHead, scopeDerived, scopePaper} = state.word1;
  const units = [...(book.units ?? [])].filter(unit => bootCampUnitName(unit.section_no) &&
    (unit.section_no % 2 ? scopeHead : scopeDerived))
    .sort((a, b) => a.section_no - b.section_no);
  if (!scopeHead && !scopeDerived) return renderEmpty("見出し語・派生語のいずれかを選んでください。");
  if (!units.length) return renderEmpty("指定の範囲に該当する単語がありません。");
  renderEmpty("出題範囲表を読み込んでいます…");
  const sections = units.map(unit => unit.section_no).join(",");
  const pool = await apiGet(`/print/word-books/${book.id}/entries?` + new URLSearchParams({target:"head", sections}));
  await document.fonts?.ready;
  if (!isCurrent()) return;
  const groups = units.map(({section_no, first_no, last_no}) => ({
    id:"boot-camp-" + section_no,
    label:bootCampUnitName(section_no),
    entries:pool.filter(entry => entry.no >= first_no && entry.no <= last_no)
      .map(entry => ({term:entry.headword, meanings:[entry.meaning], tested:false})),
  })).filter(group => group.entries.length);
  if (!groups.length) return renderEmpty("指定の範囲に該当する単語がありません。");
  renderScopeSheets(book.name, scopePaper, groups, false);
}

async function renderWord2Scope(isCurrent) {
  renderEmpty("出題範囲表を読み込んでいます…");
  const groups = await loadWord2Scope();
  await document.fonts?.ready;
  if (!isCurrent()) return;
  renderScopeSheets(WORD2_BOOKS[WORD2_SCOPE_BOOK].title, state.word2.scopePaper, groups, state.word2.scopeBold !== false);
}

function renderScopeSheets(bookName, selectedPaper, groups, boldTested) {
  const {orientation, paper, columns} = word2ScopeLayout(selectedPaper);
  setPageOrientation(orientation, paper);
  els.preview.replaceChildren();
  const pages = mountWord2Scope(groups, {columns, boldTested, createPage: () => {
    const {sheet, body} = makeSheet(orientation, paper);
    const header = h("header", "sheet-head is-continued");
    const title = h("div", "sheet-title");
    const name = h("h1");
    name.textContent = bookName;
    const subtitle = h("p");
    subtitle.textContent = "出題範囲表";
    title.append(name, subtitle);
    header.append(title);
    body.classList.add("w2-scope-columns");
    body.style.setProperty("--scope-cols", columns);
    for (let n = 0; n < columns; n++) body.append(h("div", "w2-scope-column"));
    sheet.append(header, body);
    mountSheet(sheet);
    return body;
  }});
  fitPreview();
  const count = groups.reduce((sum, group) => sum + group.entries.length, 0);
  els.previewMeta.textContent = `${paper}${orientation === "landscape" ? "横" : "縦"}・${columns}列・${count}項目・${pages}ページ`;
  els.printBtn.disabled = false;
}

function initWord2Form() {
  const s = state.word2;
  const form = els.word2Form;
  if (!Object.hasOwn(WORD2_BOOKS, s.book)) s.book = "target-head";
  form.elements.book.replaceChildren(...Object.entries(WORD2_BOOKS).map(([value, { title, edition }]) => new Option([title, edition].filter(Boolean).join(" "), value)));
  renderFixedChecklist(form, s, s.book, word2ChoiceMap(s.book), "range");
  if (s.scopePaper !== "A3") s.scopePaper = "A4";
  writeForm(form, s);
  updateWord2ScopeControls();
}

async function renderWord2(isCurrent) {
  if (showingWord2Scope) return renderWord2Scope(isCurrent);
  const s = state.word2;
  const { book } = s;
  const choices = word2ChoiceMap(book);
  const ranges = selectedFixedIds(s, book, choices);
  if (!ranges.length) return renderEmpty("印刷する範囲を1つ以上選んでください。");
  renderEmpty(`${ranges.length}セットを読み込んでいます…`);
  const bundles = await loadFixedBatch(ranges, choices, isCurrent, async range => {
    const data = await apiGet(`/print/word2/${book}/${range}`);
    if (data?.book !== book || data.range !== range) throw new Error("指定の範囲とデータが一致しません。");
    return data;
  });
  if (!isCurrent()) return;
  setPageOrientation("portrait", "A4");
  els.preview.replaceChildren();
  const { title, edition } = WORD2_BOOKS[book];
  const sets = bundles.map(data => ({
    data,
    subtitle: [edition, choices.get(data.range)].filter(Boolean).join(" "),
    sheetText: getSheetText(["word2", book, data.range], title),
  }));
  const bodies = [];
  for (const { set: { data, subtitle, sheetText }, isAnswer } of printOutputPlan(sets, s, { qr: qrMode })) {
    const page = makeSheet("portrait");
    page.sheet.append(sheetHeader({ title, subtitle, sheetText, total: word2MaxScore(data), isAnswer }));
    mountSheet(fillWord2Sheet(page, data, isAnswer));
    bodies.push(page.body);
  }
  await document.fonts?.ready;
  if (!isCurrent()) return;
  expandWord2Spacing(bodies);
  fitSheetText();
  fitPreview();
  els.previewMeta.textContent = `A4縦・${fixedSetCountLabel(ranges, WORD2_QUESTION_COUNT * ranges.length, "問")}（${printOutputLabel(s, true, ranges.length, { qr: qrMode })}）`;
  els.printBtn.disabled = false;
  els.editSheetText.disabled = false;
}

// QR mode uses exactly the existing Works renderers and keeps ordinary print settings separate.
const qrUI = Object.fromEntries(["controls","heading","note","sides","show","state","matrix",
  "answer-paper","answer-paper-field","open-preview","open-answer","dialog","dialog-info"].map(id=>[id,document.getElementById(id==="controls"?"qr-controls":id==="dialog"?"works-qr-dialog":`qr-${id}`)]));
let readyQr = null;
const paperModes=new Set(["grammar1","grammar2","reading1"]);
function paperForAnswer(mode, questionPaper) {
  if (!qrMode || !paperModes.has(mode)) return questionPaper;
  return ["A4","A3"].includes(state.qrAnswerPaper) ? state.qrAnswerPaper : questionPaper;
}
function updateQrPaperField() {
  if (!qrMode) return;
  qrUI["answer-paper-field"].hidden=!paperModes.has(state.mode) || !state[state.mode]?.withAnswer;
  qrUI["answer-paper"].value=state.qrAnswerPaper;
}
function selectOnlyChecked(el) {
  if (!qrMode || !el.checked || !["sections","units","fixedSelections"].includes(el.name)) return;
  for (const input of el.form.elements) if (input !== el && input.name === el.name) input.checked=false;
}
function clearQr() {
  if (!qrMode) return;
  readyQr=null;
  qrUI.show.disabled=true;
  if (qrUI.dialog.open) qrUI.dialog.close();
  document.body.dataset.worksQrReady="false";
  delete document.body.dataset.worksQrJob;
  delete document.body.dataset.worksQrProblemPages;
  delete document.body.dataset.worksQrAnswerPages;
  delete document.body.dataset.worksQrPart;
  delete document.body.dataset.worksQrOutputPaper;
  delete document.body.dataset.worksQrProblemSides;
  delete document.body.dataset.worksQrAnswerSides;
}
function getQrConfig() {
  const mode=state.mode, s=state[mode];
  if (!s) return null;
  const set=s.selections?.[s.series ?? s.book];
  let unit;
  if (mode==="word1") {
    if (s.scope==="sections") unit=s.sections?.length===1 ? "U"+s.sections[0] : null;
    else unit="R"+Number(s.from)+"-"+Number(s.to);
  } else if (mode==="grammar1") unit=s.units?.length===1 ? String(s.units[0]) : null;
  else {
    const choices=mode==="word2" ? word2ChoiceMap(s.book) :
      mode==="grammar2" ? fixedGrammarChoices(s.series) :
      mode==="grammar3" ? currentGrammar3Choices : readingRoundChoices(s.series);
    const picked=Array.isArray(set) ? set.filter(k=>choices.has(k)) : [...choices.keys()].slice(0,1);
    unit=picked.length===1 ? picked[0] : null;
  }
  if (!unit || (mode==="word2" && showingWord2Scope) || (mode==="word1" && showingBootCampScope)) return null;
  const frames=[...els.preview.querySelectorAll(":scope > .sheet-frame > .sheet")];
  const problems=frames.filter(f=>!f.querySelector(".answer-badge"));
  const answers=frames.filter(f=>f.querySelector(".answer-badge"));
  if (!problems.length || Boolean(answers.length)!==Boolean(s.withAnswer)) return null;
  const sizeOf = sheets => sheets.every(f=>f.classList.contains("sheet-a3") && f.classList.contains("sheet-landscape")) ? "A3L" :
    sheets.every(f=>!f.classList.contains("sheet-a3") && f.classList.contains("sheet-portrait")) ? "A4P" : null;
  const qLayout=sizeOf(problems),aLayout=answers.length ? sizeOf(answers) : null;
  if (!qLayout || (answers.length && !aLayout)) return null;
  const output=(layout,paper)=>layout==="A3L" && paper==="A4L" ? "A4L" :
    layout==="A4P" && paper==="B5P" ? "B5P" : layout;
  return {mode,book:s.series ?? s.book,unit,paper:output(qLayout,state.qrOutputPaper),answerPaper:output(aLayout,state.qrOutputAnswerPaper),sides:qrUI.sides.value,
    withAnswer:s.withAnswer,answerOnly:state.qrAnswerOnly===true,count:Number(s.count),order:s.order,direction:mode==="word1" && isGrammarPointsBook(wordBooks.find(b=>String(b.id)===String(s.book))) ? "meaning" : s.direction,
    seed:s.seed,showTitle:s.showTitle,problems:problems.length,answers:answers.length};
}
function syncQr() {
  if (!qrMode) return;
  clearQr();
  updateQrPaperField();
  if (qrImport && !requestedJob) {
    qrUI.state.textContent="テスト印刷QRの形式が正しくありません。";
    return;
  }
  if (state.mode==="word1" && Number(state.word1.count)>50 &&
      !(Number(state.word1.count)===100 && targetWord1Book(wordBooks.find(b=>String(b.id)===String(state.word1.book))?.name))) {
    qrUI.state.textContent="この教材の単語ⅠQRはA4縦・50問までです。";
    return;
  }
  const config=getQrConfig();
  if (!config) {
    qrUI.state.textContent="QRを表示するには、印刷できる単元・範囲を1つ選んでください。";
    return;
  }
  const payload=encodeWorksPrintQR(config);
  if (!payload || (qrImport && payload!==requestedJob.raw)) {
    qrUI.state.textContent="指定の教材または用紙設定を確認できません。";
    return;
  }
  const paperText = config.answerOnly ? `解答のみ ${paperLabels[config.answerPaper]}` : config.withAnswer ? `問題 ${paperLabels[config.paper]} ／ 解答 ${paperLabels[config.answerPaper]}（別紙）` : `問題のみ ${paperLabels[config.paper]}`;
  const qSides=paperSides(config.paper,config.sides);
  const aSides=config.withAnswer ? paperSides(config.answerPaper,config.sides) : null;
  const binding=aSides && aSides!==qSides ? `問題 ${sideLabels[qSides]}・解答 ${sideLabels[aSides]}` : sideLabels[qSides];
  const sheets = (pages, sides) => `${pages}ページ（用紙${Math.ceil(pages / (sides === "S" ? 1 : 2))}枚）`;
  const pageText=config.answerOnly ? `解答 ${sheets(config.answers,aSides)}` :
    `問題 ${sheets(config.problems,qSides)}` + (config.withAnswer ? ` ／ 解答 ${sheets(config.answers,aSides)}` : "");
  const details=`${paperText} ／ ${binding} ／ 白黒 ／ ${pageText}`;
  if (qrImport && (requestedPart==="Q" || requestedPart==="A")) {
    const actualPaper=requestedPart==="Q" ? config.paper : config.answerPaper;
    if (!actualPaper) return;
    // CSS B5 is ISO; the RICOH queue uses JIS B5 (182 × 257 mm).
    if(actualPaper==="B5P") els.pageSizeStyle.textContent="@page { size: 182mm 257mm; margin: 0; }";
    else setPageOrientation(landscapePaper(actualPaper)?"landscape":"portrait",actualPaper.slice(0,2));
    document.body.dataset.worksQrPart=requestedPart;
    document.body.dataset.worksQrOutputPaper=actualPaper;
    if(config.answerOnly) for(const frame of els.preview.querySelectorAll(':scope > .sheet-frame[data-qr-part="Q"]')) frame.remove();
    fitPreview();
  }
  document.body.dataset.worksQrReady="true";
  document.body.dataset.worksQrJob=payload;
  document.body.dataset.worksQrProblemPages=String(config.answerOnly ? 0 : config.problems);
  document.body.dataset.worksQrAnswerPages=String(config.answers);
  document.body.dataset.worksQrProblemSides=qSides;
  if (aSides) document.body.dataset.worksQrAnswerSides=aSides;
  readyQr={payload,details,title:els.preview.querySelector(".sheet-title h1")?.textContent ?? ""};
  qrUI.state.textContent=details;
  qrUI.show.disabled=qrImport;
}
function adoptQrJob(job) {
  if (!job) return false;
  const {mode,book,unit}=job, s=state[mode];
  if (mode==="word1") {
    const b=wordBooks.find(b=>String(b.id)===book);
    if (!b || (landscapePaper(job.paper) && !targetWord1Book(b.name)) || (isGrammarPointsBook(b) && job.direction!=="meaning")) return false;
    if (unit.startsWith("U")) {
      const section=Number(unit.slice(1));
      if (!wordSections(b).includes(section)) return false;
      Object.assign(s,{scope:"sections",sections:[section]});
    } else {
      const [from,to]=unit.slice(1).split("-").map(Number);
      if (from<b.min_no||to>b.max_no) return false;
      Object.assign(s,{scope:"range",from,to,sections:[]});
    }
    Object.assign(s,{book,count:job.count,order:job.order,seed:job.seed,direction:job.direction,withAnswer:job.withAnswer,setLayout:"combined"});
    applyWordScope(b);
  } else if (mode==="grammar1") {
    const b=grammarBooks.find(b=>String(b.id)===book);
    if (!b?.units.some(u=>String(u.id)===unit)) return false;
    Object.assign(s,{book,units:[unit],count:job.count,order:job.order,seed:job.seed,withAnswer:job.withAnswer,paper:layoutPaper(job.paper),setLayout:"combined"});
    writeForm(els.grammarForm,s);renderUnitChecklist();
  } else {
    const choices=mode==="word2" ? word2ChoiceMap(book) :
      mode==="grammar2" && FIXED_GRAMMAR_SERIES.has(book) ? fixedGrammarChoices(book) :
      mode==="grammar3" && GRAMMAR3_BOOKS.has(book) ? new Map([[unit,true]]) :
      mode==="reading1" && READING_SERIES.has(book) ? readingRoundChoices(book) : new Map();
    if (!choices.has(unit)) return false;
    Object.assign(s,{[mode==="word2"?"book":"series"]:book,selections:{[book]:[unit]},paper:layoutPaper(job.paper),withAnswer:job.withAnswer});
    if (mode==="reading1") s.showTitle=job.showTitle;
    if (mode==="word2") initWord2Form();
    if (mode==="grammar2") initGrammar2Form();
    if (mode==="grammar3") initGrammar3Form();
    if (mode==="reading1") initReadingForm();
  }
  state.qrAnswerOnly=job.answerOnly;
  qrUI.sides.value=job.sides;
  state.qrAnswerPaper=job.answerPaper ? layoutPaper(job.answerPaper) : "same";
  state.qrOutputPaper=job.paper;
  state.qrOutputAnswerPaper=job.answerPaper;
  state.mode=mode;
  return true;
}
if (qrMode) {
  window.addEventListener("hashchange",()=>location.reload());
  document.body.classList.add("works-qr-page");
  if (qrImport) document.body.classList.add("works-qr-import");
  document.title="テスト印刷QR | Works";
  document.querySelector("#print-page-title").textContent="テスト印刷QR";
  qrUI.controls.hidden=false;
  if (qrImport) qrUI.note.textContent="QR指定の印刷プレビューです。プリンターには送信しません。";
  qrUI.sides.addEventListener("change",syncQr);
  qrUI["answer-paper"].addEventListener("change",()=>{
    state.qrAnswerPaper=qrUI["answer-paper"].value;
    saveState();
    scheduleRender();
  });
  qrUI.show.addEventListener("click",async()=>{
    const job=readyQr;
    if (!job||qrUI.dialog.open) return;
    try {
      const svg=await worksQRImage(job.payload);
      if (readyQr!==job) return;
      qrUI["dialog-info"].textContent=[job.title,job.details].filter(Boolean).join("　");
      qrUI.matrix.replaceChildren(svg);
      qrUI["open-preview"].href=previewLink(job.payload,"Q");
      const decoded=decodeWorksPrintQR(job.payload);
      qrUI["open-answer"].hidden=!decoded.withAnswer;
      qrUI["open-answer"].href=decoded.withAnswer?previewLink(job.payload,"A"):previewLink(job.payload,"Q");
      qrUI.dialog.showModal();
    } catch (err) {qrUI.state.textContent=err.message;}
  });
  qrUI.dialog.addEventListener("close",()=>qrUI.matrix.replaceChildren());
}

const initErrors = { word1: null, grammar1: null };
let renderToken = 0;
async function render() {
  const token = ++renderToken;
  clearQr();
  resetWordRange();
  activeSheetTexts.clear();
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
    else if (state.mode === "grammar3") await renderGrammar3(isCurrent);
    else if (state.mode === "reading1") await renderReading(isCurrent);
  } catch (err) {
    if (token === renderToken) {
      showError(err);
      renderEmpty("プレビューを作成できませんでした。");
    }
  } finally {
    if (isCurrent()) syncQr();
  }
}

let renderTimer = null;
function scheduleRender() {
  clearQr();
  clearTimeout(renderTimer);
  ++renderToken;
  resetWordRange();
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
  selectOnlyChecked(e.target);
  const s = state.word1;
  if (e.target.name === "book") {
    saveWordScope();
    s.book = e.target.value;
    applyWordScope(wordBooks.find((b) => String(b.id) === s.book), { reset: true });
  } else {
    const previousDirection = s.direction;
    readForm(els.wordForm, s, e.target.name);
    if (isGrammarPointsBook(wordBooks.find(b => String(b.id) === s.book))) {
      s.direction = previousDirection;
      if (Number(s.count) > 50) s.count = els.wordForm.elements.count.value = 50;
    }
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
  selectOnlyChecked(e.target);
  const s = state.grammar1;
  if (e.target.name === "book") {
    s.book = e.target.value;
    s.units = null;
    renderUnitChecklist();
  }
  if (e.target.name === "units") {
    s.units = [...els.grammarForm.querySelectorAll('input[name="units"]:checked')].map((el) => el.value);
  }
  readForm(els.grammarForm, s, e.target.name);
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

for (const [form, settings, key, refresh] of [
  [els.word2Form, state.word2, "book", initWord2Form],
  [els.grammar2Form, state.grammar2, "series", refreshFixedTestPicker],
  [els.grammar3Form, state.grammar3, "series", refreshGrammar3Checklist],
  [els.readingForm, state.reading1, "series", refreshReadingChecklist],
]) {
  form.addEventListener("input", (event) => {
    selectOnlyChecked(event.target);
    readForm(form, settings, event.target.name);
    if (event.target.name === key) refresh();
    if (event.target.name === "fixedSelections") saveFixedChecklist(form, settings, settings[key]);
    saveState();
    scheduleRender();
  });
  form.querySelector("[data-fixed-toggle]").addEventListener("click", () => {
    if (form === els.grammar3Form && currentGrammar3Series !== settings.series) return;
    const boxes = [...form.querySelectorAll('input[name="fixedSelections"]')];
    const checked = !boxes.every(box => box.checked);
    boxes.forEach(box => { box.checked = checked; });
    saveFixedChecklist(form, settings, settings[key]);
    saveState();
    render();
  });
}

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
    if (qrMode) try { sessionStorage.setItem("works_print_qr_after_login_v1",requestedJob ? requestedJob.raw+"|"+(requestedPart??"") : ""); } catch {}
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

// Same-origin dedicated QR station: use the live catalog and the normal Works
// paginator. The frame never prints and never writes the regular print settings.
let engineAuthDone;
let engineAuthStatus = "pending";
let engineRequest = 0;
if (qrEngine) {
  const authenticated = new Promise(resolve => { engineAuthDone = resolve; });
  const toUnits = choices => [...choices].map(([id,label]) => ({id:String(id),label:String(label)}));
  const make = (id,name,units=null) => ({id:String(id),name:String(name),units});
  window.worksQrEngine = Object.freeze({
    async authStatus() { await authenticated; return engineAuthStatus; },
    async catalog() {
      if (!await authenticated) return null;
      return {
        word1: wordBooks.map(b => {
          const numbers=wordSections(b);
          const limits = isGrammarPointsBook(b) ? new Map((b.units || []).map(unit =>
            [unit.section_no, unit.last_no - unit.first_no + 1])) : null;
          const units=numbers.map(n=>({id:"U"+n,label:wordUnitName(b,n),
            ...(limits?.has(n) ? {count:limits.get(n)} : {})}));
          return make(b.id,b.name,units);
        }),
        word2: Object.entries(WORD2_BOOKS).map(([id,b])=>make(id,[b.title,b.edition].filter(Boolean).join(" "),toUnits(word2ChoiceMap(id)))),
        grammar1: grammarBooks.map(b=>make(b.id,b.name,b.units.map(u=>({id:String(u.id),label:String(u.name),count:Number(u.question_count)||null})))),
        grammar2: [...FIXED_GRAMMAR_SERIES].map(([id,parts])=>make(id,parts.join(" "),toUnits(fixedGrammarChoices(id)))),
        grammar3: [...GRAMMAR3_BOOKS].map(([id,[title]])=>make(id,title)),
        reading1: [...READING_SERIES].map(([id,v])=>make(id,v.label,toUnits(readingRoundChoices(id)))),
      };
    },
    async reviewUnits(series) {
      if (!await authenticated || !GRAMMAR3_BOOKS.has(series)) return [];
      return (await loadGrammar3Units(series,{cache:true})).map(u=>({id:u.id,label:u.title}));
    },
    async check(raw) {
      const request=++engineRequest;
      if (!await authenticated || request!==engineRequest) return null;
      const job=decodeWorksPrintQR(raw);
      if (!job || !adoptQrJob(job)) return {error:"指定した教材・単元を確認できません。"};
      await setMode(job.mode);
      if (request!==engineRequest) return null;
      if (readyQr?.payload===job.raw) return {raw:job.raw, details:readyQr.details};
      return {error:els.actionError.textContent || qrUI.state.textContent || "プレビューを作れませんでした。"};
    },
  });
  window.dispatchEvent(new Event("works-qr-engine-ready"));
}

watchAuth({
  preserveOnTransient: true,
  onSignedIn: async (user) => {
    const account = user.email?.trim().toLowerCase();
    const key = account ? `${SHEET_TEXT_KEY}:${account}` : "";
    if (sheetTextAccount !== key) {
      ++renderToken;
      resetWordRange();
      apiCache.clear();
      if (els.sheetTextDialog.open) els.sheetTextDialog.close();
      sheetTextFallback.clear();
      activeSheetTexts.clear();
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
    FIXED_GRAMMAR_SERIES.delete(MEDICAL_GRAMMAR_1000_KEY);
    const medical=await apiGet("/print/grammar2/medical-availability", {cache:false}).catch(() => null);
    medicalReady=new Set(Array.isArray(medical?.units)?medical.units:(medical?.unit01===true?["01"]:[]));
    if (medicalReady.size)
      FIXED_GRAMMAR_SERIES.set(MEDICAL_GRAMMAR_1000_KEY, [MEDICAL_GRAMMAR_1000_TITLE]);
    initGrammar2Form();
    initReadingForm();
    initGrammar3Form();
    if (qrImport && ((!requestedJob || (requestedPart!==null && !["Q","A"].includes(requestedPart)) || (requestedPart==="A" && !requestedJob?.withAnswer) || (requestedPart==="Q" && requestedJob?.answerOnly)) || !adoptQrJob(requestedJob))) {
      clearQr();
      renderEmpty("QRに対応する教材・単元を確認できませんでした。");
      qrUI.state.textContent="元のページでQRを作り直してください。";
    } else if (!qrEngine) await setMode(["word2", "grammar1", "grammar2", "grammar3", "reading1"].includes(state.mode) ? state.mode : "word1");
    engineAuthStatus = "ready";
    engineAuthDone?.(true);
    document.body.dataset.serviceReady = "true";
  },
  onSignedOut: (message, status = "reauth") => {
    engineAuthStatus = status;
    engineAuthDone?.(false);
    clearQr();
    resetWordRange();
    apiCache.clear();
    if (els.sheetTextDialog.open) els.sheetTextDialog.close();
    sheetTextAccount = "";
    sheetTextFallback.clear();
    activeSheetTexts.clear();
    fixedGrammarCache.clear();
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

