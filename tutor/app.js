import { connectSchedulePrint, renderSchedulePrint } from "./schedule-print.mjs?v=1";
import { essayLessonName } from "../shared/student-profile-key.js?v=essay-record-split-1";
import { bindOccurrenceFields, occurrenceMarkup } from './occurrence-fields.mjs?v=2';
import { connectStudentChart } from "./student-chart-print.mjs?v=student-chart-paper-20261221";
import { placeServiceTabs } from "../shared/service-heading-tabs.mjs?v=1";
import {termLessonPositions,termPosition,termUsesNumberedPlans,termFieldSlot} from '../shared/term-lesson-plan.mjs?v=numbered-default-1';
import {createTermPlanEditors} from './term-lesson-editors.mjs?v=numbered-default-1';
import { createPeriodSettings } from "./period-settings.mjs";
import { defaultPeriodProfiles, lessonPeriodDisplay, lessonPeriodText, readPeriodProfiles } from "../shared/tutor-period-display.mjs";
import {createStudentTodos} from './student-todos.mjs?v=1';
import { cardLoading } from "../shared/card-loading.mjs?v=1";
import {sameNameLessonCount} from '../shared/lesson-counts.mjs?v=1';
import {unassignedLessonDisplay} from '../shared/unassigned-lesson.mjs?v=1';
import {recordRowSnapshot,independentRecordRows,synchronizeRecordRows} from './record-row-sync.mjs?v=1';
import {readPendingRecovery,persistPendingRecovery,clearPendingRecovery,pendingRecoveryCopies} from './pending-plan-draft.mjs?v=2';
import { createOwnerMemoEditors, ownerMemoMarkup } from '../shared/owner-memo.mjs?v=profile-shared-memo-1';
import {boundedRead,precedingLegacyEvents,precedingOwnerEvents,recordTermScope,studentNavigationEvent} from './record-read.mjs?v=3-navigation';
import {readNextLessonWithTemplate} from "../shared/next-lesson-read.mjs?v=1";
import { lessonRecordRows, renderPlanEditors, renderMemoEditors, previousOwnerRecord } from "../shared/lesson-record-view.mjs?v=lesson-memo-1";
import { installQuickLessonBinding } from "./quick-lesson-binding.mjs?v=curriculum-input-1";
import { setUserAvatar } from "../shared/avatar.mjs?v=1";
import { attachRecordCarousel } from "./record-carousel.mjs?v=4";
import { attachRecordNextLesson } from "./record-next-lesson.mjs?v=2";
import { attachRecordToasts } from "./record-toasts.mjs?v=3-name";
import { startTutorPresentation } from "../shared/ui/tutor-presentation.mjs";
startTutorPresentation();
import { attributedLessonRecord, lessonRecordNeedsReview } from "../shared/lesson-attribution.js?v=3";
import {
  watchAuth,
  signOutUser,
  getGoogleAccessToken,
  getSessionToken,
} from "../shared/auth.js?v=15";
import { getTheme, setTheme } from "../shared/theme.js?v=7";
import { tokyoDateKey, shiftRecordDate, recordDateRange } from "./record-date.js?v=1";
import { createStudentMemoStore } from "./student-memo.js?v=1";
import { profileSharedMemoSource } from "./profile-shared-memo.mjs?v=1";
import { createLessonPlanController } from "./lesson-plan.js?v=10-auto-empty-next";
import { isScheduledLesson, isWorksTodoEvent, lessonEventRef, lessonEventKey, sameLessonEvent } from "../shared/lesson-plan.js?v=2";

const PASTEL_FALLBACK_COLORS = [
  "#c8e6c9",
  "#bbdefb",
  "#ffe0b2",
  "#f8bbd0",
  "#d1c4e9",
  "#b2ebf2",
  "#fff9c4",
];

const API_BASE = "/api";
const PENDING_DESTINATION_KEY = "works_pending_destination";
const SAFE_DESTINATION_RE = /^(?:\/|\/(?:app|tutor|material|material-print|admission|ss|todo|kdp|memo|print|workflow)\/|\/wiki\/(?:\?(?:folder=[A-Za-z0-9_-]{1,100}(?:&page=[A-Za-z0-9_-]{1,100})?|page=[A-Za-z0-9_-]{1,100}(?:&folder=[A-Za-z0-9_-]{1,100})?))?)$/;

function consumePendingDestination() {
  const value = localStorage.getItem(PENDING_DESTINATION_KEY);
  localStorage.removeItem(PENDING_DESTINATION_KEY);
  return SAFE_DESTINATION_RE.test(String(value || "")) ? value : "";
}
const EVENT_VIEW_KEY = "works_event_view";
const ACTIVE_PAGE_TAB_KEY = "works_active_page_tab";
const CURRICULUM_STATE_KEY = "works_curriculum_state";
const COLLAPSED_SECTIONS_KEY = "works_collapsed_sections";
const PRINT_SECTIONS_KEY = "works_print_sections";
const SCHOOLS_GENERAL_ONLY_KEY = "works_schools_general_only";
const SCHOOLS_PERIODS_KEY = "works_schools_admission_periods";
const DEFAULT_PRINT_SECTIONS = ["goals", "schools", "progress", "materials"];
const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];
const TOKEN_DELIMITER_RE = /([\s　()（）【】\[\]・/,、:：\-])/;

// summary/descriptionを名前として区切れる単位(スペースや括弧などの区切り文字)に分解する。
// 「田」のような部分一致で別の生徒(例: 田﨑)まで拾ってしまわないよう、
// カリキュラムの名前検索はこのトークンとの完全一致で判定する。
function tokenizeText(text) {
  return text
    .split(TOKEN_DELIMITER_RE)
    .filter((part) => part !== "" && !(part.length === 1 && TOKEN_DELIMITER_RE.test(part)));
}

// 複数語の集団授業名は、区切りをまたいだフレーズとして照合する。
// 1語の名前は従来どおりトークン完全一致にし、似た名前の生徒を誤って拾わない。
function normalizeCurriculumText(text) {
  return String(text || "")
    .replace(/[！-～]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, " ")
    .trim();
}

function eventMatchesCurriculumName(event, name) {
  const essayEvent = essayLessonName(event.summary);
  const essaySelection = essayLessonName(name);
  if (essayEvent || essaySelection) return !!essayEvent && essayEvent === essaySelection;
  const query = normalizeCurriculumText(name);
  if ((event.summary || "").trim() === name.trim()) return true;
  const source = normalizeCurriculumText(`${event.summary || ""} ${event.description || ""}`);
  if (!query) return false;
  if (query.includes(" ")) {
    const parts = tokenizeText(query).map(normalizeCurriculumText);
    const tokens = tokenizeText(source).map(normalizeCurriculumText);
    return tokens.some((_, i) => parts.every((part, j) => tokens[i + j] === part));
  }
  return tokenizeText(source).some((token) => normalizeCurriculumText(token) === query);
}

// あいうえお順(私立医学部31校)。分類に迷う大学(自治医科大学・産業医科大学など)も含めているため、
// 必要に応じて調整してください。
const PRIVATE_MED_SCHOOLS = [
  "愛知医科大学",
  "岩手医科大学",
  "大阪医科薬科大学",
  "金沢医科大学",
  "川崎医科大学",
  "関西医科大学",
  "北里大学",
  "杏林大学",
  "近畿大学",
  "久留米大学",
  "慶應義塾大学",
  "国際医療福祉大学",
  "埼玉医科大学",
  "産業医科大学",
  "昭和大学",
  "自治医科大学",
  "順天堂大学",
  "聖マリアンナ医科大学",
  "帝京大学",
  "東海大学",
  "東京医科大学",
  "東京慈恵会医科大学",
  "東京女子医科大学",
  "東邦大学",
  "東北医科薬科大学",
  "獨協医科大学",
  "日本医科大学",
  "日本大学",
  "兵庫医科大学",
  "福岡大学",
  "藤田医科大学",
];

const els = {
  signedIn: document.querySelector("#signed-in"),
  userBar: document.querySelector(".user-bar"),
  signOutBtn: document.querySelector("#sign-out"),
  userAvatar: document.querySelector("#user-avatar"),
  userAvatarFallback: document.querySelector("#user-avatar-fallback"),
  actionError: document.querySelector("#action-error"),
  openSettingsBtn: document.querySelector("#open-settings"),
  settingsModal: document.querySelector("#settings-modal"),
  settingsCloseBtn: document.querySelector("#settings-close"),
  themeRadios: document.querySelectorAll('input[name="theme"]'),
  calendarChecklist: document.querySelector("#calendar-checklist"),
  yearGroups: document.querySelector("#year-groups"),
  addYearForm: document.querySelector("#add-year-form"),
  newYearLabel: document.querySelector("#new-year-label"),
  addExcludedTitleForm: document.querySelector("#add-excluded-title-form"),
  newExcludedTitleInput: document.querySelector("#new-excluded-title"),
  excludedTitleList: document.querySelector("#excluded-title-list"),
  periodList: document.querySelector("#period-list"),
  addPeriodForm: document.querySelector("#add-period-form"),
  newPeriodLabel: document.querySelector("#new-period-label"),
  newPeriodStart: document.querySelector("#new-period-start"),
  materialCategoryList: document.querySelector("#material-category-list"),
  addMaterialCategoryForm: document.querySelector("#add-material-category-form"),
  newMaterialCategoryName: document.querySelector("#new-material-category-name"),
  materialList: document.querySelector("#material-list"),
  addMaterialForm: document.querySelector("#add-material-form"),
  newMaterialCategory: document.querySelector("#new-material-category"),
  newMaterialName: document.querySelector("#new-material-name"),
  materialChaptersModal: document.querySelector("#material-chapters-modal"),
  materialChaptersCloseBtn: document.querySelector("#material-chapters-close"),
  materialChaptersTitle: document.querySelector("#material-chapters-title"),
  chapterList: document.querySelector("#chapter-list"),
  addChapterForm: document.querySelector("#add-chapter-form"),
  newChapterName: document.querySelector("#new-chapter-name"),
  addStudentMaterialSelect: document.querySelector("#add-student-material-select"),
  addStudentMaterialBtn: document.querySelector("#add-student-material-btn"),
  studentMaterialsGrid: document.querySelector("#student-materials-grid"),
  viewToggleBtns: document.querySelectorAll(".view-toggle-btn"),
  nameFilterBar: document.querySelector("#name-filter-bar"),
  nameFilterLabel: document.querySelector("#name-filter-label"),
  clearNameFilterBtn: document.querySelector("#clear-name-filter"),
  eventList: document.querySelector("#event-list"),
  calendarView: document.querySelector("#calendar-view"),
  calMonthLabel: document.querySelector("#cal-month-label"),
  calPrevBtn: document.querySelector("#cal-prev"),
  calNextBtn: document.querySelector("#cal-next"),
  calendarGrid: document.querySelector("#calendar-grid"),
  listWeekNav: document.querySelector("#list-week-nav"),
  listWeekPrevBtn: document.querySelector("#list-week-prev"),
  listWeekNextBtn: document.querySelector("#list-week-next"),
  listWeekLabel: document.querySelector("#list-week-label"),
  scheduleWeekDays: document.querySelector("#schedule-week-days"),
  pageTabBtns: document.querySelectorAll(".page-tab-btn"),
  pageTabPanels: document.querySelectorAll("[data-page-tab-panel]"),
  recordDayBtns: document.querySelectorAll(".record-day-btn"),
  recordDateLabel: document.querySelector("#record-date-label"),
  recordTbody: document.querySelector("#record-tbody"),
  curriculumFilterForm: document.querySelector("#curriculum-filter-form"),
  curriculumName: document.querySelector("#curriculum-name"),
  studentGroups: document.querySelector("#student-groups"),
  studentSelector: document.querySelector("#student-selector"),
  curriculumYearSelect: document.querySelector("#curriculum-year-select"),
  curriculumTermSelect: document.querySelector("#curriculum-term-select"),
  curriculumTbody: document.querySelector("#curriculum-tbody"),
  openCurriculumSearchModalBtn: document.querySelector("#open-curriculum-search-modal"),
  curriculumSearchModal: document.querySelector("#curriculum-search-modal"),
  curriculumSearchModalCloseBtn: document.querySelector("#curriculum-search-modal-close"),
  curriculumSearchSummary: document.querySelector("#curriculum-search-summary"),
  curriculumPrintNameInput: document.querySelector("#curriculum-print-name"),
  studentMemoInput: document.querySelector("#student-memo"),
  profileSharedMemoEditor: document.querySelector("#profile-shared-memo-editor"),
  goalLists: document.querySelectorAll(".goal-list"),
  openGoalsModalBtn: document.querySelector("#open-goals-modal"),
  goalModal: document.querySelector("#goal-modal"),
  goalModalCloseBtn: document.querySelector("#goal-modal-close"),
  goalEditLists: document.querySelectorAll(".goal-edit-list"),
  addGoalForms: document.querySelectorAll(".add-goal-form"),
  goalTemplateLists: document.querySelectorAll(".goal-template-list"),
  addGoalTemplateForms: document.querySelectorAll(".add-goal-template-form"),
  openSchoolsModalBtn: document.querySelector("#open-schools-modal"),
  schoolsModal: document.querySelector("#schools-modal"),
  schoolsModalCloseBtn: document.querySelector("#schools-modal-close"),
  schoolsSummary: document.querySelector("#schools-summary"),
  schoolsGeneralOnly: document.querySelector("#schools-general-only"),
  schoolsPeriods: document.querySelectorAll(".schools-section [data-school-period]"),
  schoolsTabPanels: document.querySelectorAll("[data-schools-tab-panel]"),
  privateSchoolChecklist: document.querySelector("#private-school-checklist"),
  addNationalSchoolForm: document.querySelector("#add-national-school-form"),
  newNationalSchoolInput: document.querySelector("#new-national-school"),
  nationalSchoolList: document.querySelector("#national-school-list"),
  rankSelects: document.querySelectorAll(".rank-select"),
  otherSchoolList: document.querySelector("#other-school-list"),
  printScheduleBtn: document.querySelector("#print-schedule"),
};

// 設定モーダル・目標モーダルはどちらも共通の.tab-btn/.modal-tab-panelクラスを使うため、
// document全体ではなく各モーダル内に絞ってクエリし、互いのタブ切り替えが干渉しないようにする。
els.tabBtns = els.settingsModal.querySelectorAll(".tab-btn");
els.tabPanels = els.settingsModal.querySelectorAll(".modal-tab-panel");
els.goalTabBtns = els.goalModal.querySelectorAll(".tab-btn");
els.goalTabPanels = els.goalModal.querySelectorAll(".modal-tab-panel");
els.schoolsTabBtns = els.schoolsModal.querySelectorAll(".tab-btn");

let selectedCalendarIds = new Set();
let studentKinds = {};
try { studentKinds = JSON.parse(localStorage.getItem("works_student_kinds") || "{}") || {}; } catch {}
let studentDirectory = [];
let studentChoices = [];
let studentGroup = "";
let preferredMemoSource = null;
let selectingStudent = false;
let navigatingStudent = false;
let loadedPrefName = "";
let prefRequest = 0;
let studentGeneration = 0;
const studentPrefSaves = new Map();
const studentMemos = createStudentMemoStore({
  readProfile: async (name) => {
    await studentPrefSaves.get(name);
    return apiFetch(`/student-prefs?name=${encodeURIComponent(name)}`, {}, null);
  },
  writeMemo: (name, memo) => saveStudentPref(name, { memo }, { reportError: false }),
  onChange: () => renderStudentMemos(),
});

// 生徒情報の「生徒メモ」(回数別の授業記録カードと共有)。授業方針(student_prefs.memo)とは別の保存先。
const lessonMemos = createStudentMemoStore({
  readProfile: (name) => apiFetch(`/student-lesson-memo?name=${encodeURIComponent(name)}`, {}, null),
  writeMemo: (name, memo) => apiFetch("/student-lesson-memo", { method: "PUT", body: JSON.stringify({ name, memo }) }, null),
  onChange: () => renderStudentMemos(),
});
const isLessonMemo = (node) => !!node.closest('[data-memo-store="lesson"]');
const memoStoreFor = (node) => isLessonMemo(node) ? lessonMemos : studentMemos;
const memoEditorsIn = (lesson) => ({ querySelectorAll: (selector) => [...document.querySelectorAll(selector)].filter((node) => isLessonMemo(node) === lesson) });
const termPlans=createTermPlanEditors(document,{request:(path,options)=>apiFetch(path,options,null),escapeHtml,resize:resizeRecordInput});
const ownerMemos=createOwnerMemoEditors({request:(path,opts)=>apiFetch(path,opts||{},null)});
const lessonPlans = createLessonPlanController({
  readCurrent:target=>apiFetch('/lesson-plan?'+new URLSearchParams({calendar_id:target.calendar_id,event_id:target.id}),{},null),
  readOperation:id=>apiFetch('/lesson-history/audit?operation_id='+encodeURIComponent(id),{},null),
  confirmBinding:body=>apiFetch('/lesson-history/next-binding',{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(15000)},null),
  carryNextPlan:body=>apiFetch('/lesson-history/next-plan-carry',{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(15000)},null),
  canAutoBind:source=>!window.frameElement?.inert&&document.visibilityState==='visible'&&!!getSessionToken()
    &&[...els.recordTbody.querySelectorAll('tr[data-event-id][data-card-key]')].some(row=>row.dataset.cardKey===lessonEventKey(source)&&!row.closest('[hidden]')),
  readNext: (source) => readNextLessonWithTemplate(source,(path,opts={})=>apiFetch(path,opts,null),(before,after,revision)=>applyCalendarTarget(before,after,revision),getSessionToken(),getSessionToken),
  write: async (body) => {
    const result = await apiFetch("/lesson-plan", { method: "PUT", body: JSON.stringify(body) }, null);
    applyCalendarTarget(body.target,result.target||body.target,result.record_revision,body.expected_owner_id||null,body.record_revision);
    return result;
  },
  onChange: () => renderLessonPlans(),
});

function applyCalendarTarget(before,after,revision,ownerId=lessonPlans.get(lessonEventKey(before))?.ownerId||null,beforeRevision=lessonPlans.get(lessonEventKey(before))?.recordRevision){
  lessonPlans.observeTarget(before,after);
  if(Number.isSafeInteger(revision))lessonPlans.observeRecord(after,revision);
  for(const event of rawEvents)if(JSON.stringify(lessonEventRef(event))===JSON.stringify(before))event.etag=after.etag;
  document.querySelectorAll('.lesson-plan-editor[data-read-target]').forEach(editor=>{const ref=JSON.parse(editor.dataset.readTarget);if(JSON.stringify(ref)===JSON.stringify(before)&&(editor.dataset.readOwner||null)===ownerId)editor.dataset.readTarget=JSON.stringify(after);});
  document.querySelectorAll('tr[data-record-ref]').forEach(row=>{const ref=JSON.parse(row.dataset.recordRef);if(JSON.stringify(ref)===JSON.stringify(before)&&(row.dataset.recordOwner||null)===ownerId){row.dataset.recordRef=JSON.stringify(after);if(Number.isSafeInteger(revision)&&Number(row.dataset.recordRevision)===beforeRevision)row.dataset.recordRevision=revision;}});
}

let calendarColors = new Map(); // calendarId -> { raw, bg, fg }
let years = [];
let terms = [];
let selectedTermIds = new Set();
let termPlanModes = {};
let excludedTitles = new Set();
let periods = [];
let periodProfiles = defaultPeriodProfiles();
let periodPrimaryCalendarId = "";
const periodEditor = createPeriodSettings({
  panel: els.settingsModal.querySelector('[data-tab-panel="periods"]'),
  request: (path, options) => apiFetch(path, options),
  getCalendars: () => new Map([...selectedCalendarIds].map(id => {
    const actual = id === "primary" ? periodPrimaryCalendarId || id : id;
    return [actual, calendarColors.get(actual)?.name || actual];
  }).filter(([id]) => calendarColors.has(id))),
  onSaved: preferences => {
    periodProfiles = preferences;
    refreshPeriodLabels();
  },
});
let editingPeriodId = null;
let materialCategories = [];
let materials = [];
let editingMaterialCategoryId = null;
let editingMaterialId = null;
let currentMaterialId = null;
let materialChapters = [];
let editingChapterId = null;
let studentMaterials = [];
let touchDragState = null;
let editingYearId = null;
let editingTermId = null;
let rawEvents = [];
let calendarEventsRequest = 0;
let eventDetails = new Map();
let nameFilter = null;
// 授業予定は日付一覧から選ぶ詳細リストを標準表示にする。
let eventViewMode = localStorage.getItem(EVENT_VIEW_KEY) === "calendar" ? "calendar" : "list";
let calendarCursor = startOfMonth(new Date());
let listWeekCursor = startOfWeek(new Date());
let selectedScheduleDate = formatDateOnly(new Date());
const recordLinkParams = new URLSearchParams(location.search);
const requestedRecordDate = recordLinkParams.get('record_date');
let linkedRecordId = recordLinkParams.get('todo_event');
const linkedCalendarId = recordLinkParams.get('todo_calendar');
let selectedRecordDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedRecordDate||'')&&Number.isFinite(Date.parse(requestedRecordDate))&&new Date(requestedRecordDate).toISOString().slice(0,10)===requestedRecordDate?requestedRecordDate:tokyoDateKey();
let recordTableRequest = 0;
let curriculumBindingContext = null;
let recordNeedsBindingRefresh = false;
let curriculumNeedsBindingRefresh = false;
let recordRequestedTermScope=null;
const recordDrafts=new Map();
function recordRecoveryContext(draft){return draft.ownerId?'owner-record:'+draft.ownerId+':'+lessonEventKey(draft.ref):null;}
function persistRecordDraft(draft){const recovery={recoveryContext:recordRecoveryContext(draft),target:draft.ref,value:JSON.stringify({values:draft.values,ownerId:draft.ownerId,completed:draft.completed,sentValues:draft.sentValues,conflict:!!draft.conflict,view:draft.view,alternatives:draft.alternatives}),base:'',recordRevision:draft.revision,operationId:draft.operationId,pendingUnknown:!!draft.unknown};persistPendingRecovery(recovery);return !recovery.recoveryUnavailable;}
function clearRecordDraft(draft){clearPendingRecovery({recoveryContext:recordRecoveryContext(draft)});}
function restoredRecordDraft(cached){try{const value=JSON.parse(cached.value);return {ref:cached.target,ownerId:value.ownerId,revision:cached.recordRevision,values:value.values,completed:value.completed,sentValues:value.sentValues,operationId:cached.operationId,unknown:!!cached.unknown,conflict:!!value.conflict,view:value.view,alternatives:value.alternatives};}catch{return null;}}
function rememberRecordDraft(row){if(!row)return;const ref=JSON.parse(row.dataset.recordRef),old=recordDrafts.get(lessonEventKey(ref));if(old?.unknown||old?.busy||old?.conflict)return;const draft={ref,ownerId:row.dataset.recordOwner||null,...recordRowSnapshot(row)};recordDrafts.set(lessonEventKey(ref),draft);persistRecordDraft(draft);}
async function verifyRecordDraft(draft,message){
 try{const audit=(await apiFetch('/lesson-history/audit?operation_id='+encodeURIComponent(draft.operationId),{},null)).find(a=>a.id===draft.operationId&&['write_series_record','edit_record'].includes(a.action));if(!audit)throw Error('保存をまだ確認できません。同じ操作IDで照合し、再送しないでください');const after=JSON.parse(audit.after_json),saved=after.record||after;if(saved.owner_id!==draft.ownerId||!!saved.completed!==!!draft.completed||!['test','homework','memo'].every(k=>(saved[{test:'confirmation_test',homework:'homework',memo:'lesson_memo'}[k]]||'')===draft.sentValues[k]))throw Error('操作と保持中の内容の対応を確認できません');
 const [fresh]=await apiFetch('/lesson-records',{method:'POST',body:JSON.stringify({targets:[draft.ref]})},null);if(fresh.owner_id!==draft.ownerId||!!fresh.completed!==!!draft.completed||fresh.attribution_status!=='confirmed'||JSON.stringify(fresh.record_read_target)!==JSON.stringify(draft.ref)||!['test','homework','memo'].every(k=>(fresh[{test:'confirmation_test',homework:'homework',memo:'lesson_memo'}[k]]||'')===draft.sentValues[k]))throw Error('保存後に予定または内容が変わっています。入力を保持し履歴で比較してください');
 acceptRecordSnapshot(draft,{revision:fresh.record_revision,values:{test:fresh.confirmation_test||'',homework:fresh.homework||'',memo:fresh.lesson_memo||''},completed:!!fresh.completed});if(lessonPlans.get(lessonEventKey(draft.ref))?.ownerId===draft.ownerId)lessonPlans.observeRecord(draft.ref,fresh.record_revision);showRetainedRecordDrafts();await loadRecordTable();
 }catch(error){message.textContent=error.message;}
}
function recordFieldPrefix(row){return row.querySelector('.record-test')?'record':'curriculum';}
function recordControls(row){return row.querySelectorAll('.record-test,.record-homework,.record-memo,.curriculum-test,.curriculum-homework,.curriculum-memo,.curriculum-completed');}
function matchingRecordRows(draft){return [...document.querySelectorAll('tr[data-record-ref]')].filter(row=>JSON.stringify(JSON.parse(row.dataset.recordRef))===JSON.stringify(draft.ref)&&(row.dataset.recordOwner||null)===draft.ownerId);}
function acceptRecordSnapshot(draft,saved,sourceRow){
 const rows=matchingRecordRows(draft),held=synchronizeRecordRows(rows,saved,sourceRow);
 // A view can be unmounted while a request is pending. Its recovery copy still matters.
 const copies=new Map((Array.isArray(draft.alternatives)?draft.alternatives:[]).map(copy=>[copy.view,copy]));
 // Restored DOM rows carry the latest server revision, not the draft's original base.
 held.forEach(copy=>{if(!copies.has(copy.view))copies.set(copy.view,copy);});
 if(recordDrafts.get(lessonEventKey(draft.ref))===draft)recordDrafts.delete(lessonEventKey(draft.ref));draft.unknown=false;
 let recovery=null;
 if(copies.size){const [first,...alternatives]=copies.values();recovery={ref:draft.ref,ownerId:draft.ownerId,...first,alternatives,conflict:true,operationId:draft.operationId};recordDrafts.set(lessonEventKey(draft.ref),recovery);recovery.recoveryUnavailable=!persistRecordDraft(recovery);}else clearRecordDraft(draft);
 for(const row of rows){recordControls(row).forEach(el=>el.disabled=!!recovery);row.querySelector('.record-draft-feedback')?.remove();if(recovery)showRowRecordRecovery(row,recovery);}
 if(recovery)showActionError(Error('別の表示に未保存入力があります。入力と元の版を保持し、保存を停止しました。保持した入力と授業履歴の最新内容を比較してください。'+(recovery.recoveryUnavailable?'復旧コピーを更新できないため、保持した入力をファイルにも保存してください。':'')));
}
function showRowRecordRecovery(row,draft){row.querySelector('.record-draft-feedback')?.remove();if(!draft.unknown&&!draft.conflict)return;const details=document.createElement('details'),summary=document.createElement('summary'),message=document.createElement('p');details.className='record-draft-feedback';summary.textContent='保持した入力と保存結果を確認';message.textContent=(draft.busy?'保存中':draft.unknown?'結果不明・再送を停止しています。':'入力を保持して保存を停止しています。')+' 操作ID: '+(draft.operationId||'');message.style.overflowWrap='anywhere';details.append(summary,message);if(draft.unknown){const button=document.createElement('button');button.type='button';button.textContent='この記録の保存結果だけを照合';button.onclick=()=>verifyRecordDraft(draft,message);details.append(button);}row.cells[0].append(details);}
function restoreRecordDraftRows(root){for(const row of root.querySelectorAll('tr[data-record-ref]')){
 const ref=JSON.parse(row.dataset.recordRef),key=lessonEventKey(ref);let draft=recordDrafts.get(key);
 if(!draft&&row.dataset.recordOwner){const cached=readPendingRecovery('owner-record:'+row.dataset.recordOwner+':'+key);if(cached){draft=restoredRecordDraft(cached);if(draft)recordDrafts.set(key,draft);}}
 if(!draft)continue;const prefix=recordFieldPrefix(row),sameTarget=JSON.stringify(ref)===JSON.stringify(draft.ref)&&(row.dataset.recordOwner||null)===draft.ownerId;
 const copy=!draft.view||draft.view===prefix?draft:(draft.alternatives||[]).find(copy=>copy.view===prefix);
 if(sameTarget&&copy){for(const [field,value]of Object.entries(copy.values))row.querySelector('.'+prefix+'-'+field).value=value;if(prefix==='curriculum'&&copy.completed!==undefined){const box=row.querySelector('.curriculum-completed');if(box)box.checked=copy.completed;else row.dataset.completed=copy.completed?'1':'0';}}
 const changed=!sameTarget||Number(row.dataset.recordRevision)!==draft.revision;
 if(changed&&!draft.unknown&&!draft.busy){draft.conflict=true;persistRecordDraft(draft);}
 if(draft.unknown||draft.busy||draft.conflict||changed){recordControls(row).forEach(el=>el.disabled=true);showRowRecordRecovery(row,draft);}
}}
async function saveRecordFields(row){
 const ref=JSON.parse(row.dataset.recordRef),key=lessonEventKey(ref),existing=recordDrafts.get(key);if(existing?.unknown||existing?.busy||existing?.conflict)return;rememberRecordDraft(row);const sentDraft=recordDrafts.get(key),prefix=recordFieldPrefix(row),completed=row.querySelector('.curriculum-completed')?.checked??row.dataset.completed==='1';
 sentDraft.alternatives=independentRecordRows(matchingRecordRows(sentDraft),{values:sentDraft.values,completed},row);sentDraft.operationId=crypto.randomUUID();sentDraft.unknown=true;sentDraft.busy=true;sentDraft.completed=completed;sentDraft.sentValues={...sentDraft.values};if(!persistRecordDraft(sentDraft)){sentDraft.busy=false;sentDraft.unknown=false;showActionError(Error('復旧コピーを保持できないため保存を停止しました'));return;}showRetainedRecordDrafts();matchingRecordRows(sentDraft).forEach(current=>recordControls(current).forEach(el=>el.disabled=true));
 try{const saved=await apiFetch('/curriculum/'+encodeURIComponent(ref.id),{method:'PUT',body:JSON.stringify({target:ref,record_revision:sentDraft.revision,expected_owner_id:sentDraft.ownerId,request_id:sentDraft.operationId,completed,confirmation_test:sentDraft.values.test,homework:sentDraft.values.homework,lesson_memo:sentDraft.values.memo})},null);
  if(sentDraft.ownerId&&saved.owner_id!==sentDraft.ownerId)throw Object.assign(Error('保存応答の共有先を確認できません'),{unknown:true});
  acceptRecordSnapshot(sentDraft,{revision:saved.record_revision,values:sentDraft.sentValues,completed},row);
  if(!sentDraft.ownerId||lessonPlans.get(key)?.ownerId===sentDraft.ownerId)lessonPlans.observeRecord(ref,saved.record_revision);if(!sentDraft.ownerId&&saved.target)applyCalendarTarget(ref,saved.target,saved.record_revision);showRetainedRecordDrafts();
 }catch(error){sentDraft.unknown=!!(error.unknown||error.status>=500||error.code==='LESSON_HISTORY_RELOAD');sentDraft.conflict=!sentDraft.unknown;persistRecordDraft(sentDraft);showRetainedRecordDrafts();matchingRecordRows(sentDraft).forEach(current=>showRowRecordRecovery(current,sentDraft));showActionError(error);}finally{sentDraft.busy=false;if(recordDrafts.get(key)===sentDraft){showRetainedRecordDrafts();matchingRecordRows(sentDraft).forEach(current=>showRowRecordRecovery(current,sentDraft));}}
}

function showRetainedRecordDrafts(){
 // Keep recovery copies available on demand, off the normal lesson screen.
 if(recordLinkParams.get('record_recovery')!=='1')return;
 let panel=document.querySelector('#retained-record-drafts');if(!panel){panel=document.createElement('aside');panel.id='retained-record-drafts';els.recordTbody.closest('table').before(panel);}panel.replaceChildren();
 const entries=[...recordDrafts.values()].map(draft=>({draft,local:true}));for(const cached of pendingRecoveryCopies().filter(c=>c.context.startsWith('owner-record:')&&(!c.currentTab||!recordDrafts.has(lessonEventKey(c.target))))){const draft=restoredRecordDraft(cached);if(draft)entries.push({draft,local:false});}
 for(const {draft,local}of entries){const details=document.createElement('details'),title=document.createElement('summary'),text=document.createElement('pre'),message=document.createElement('p');title.textContent=(local?'保持中の未保存入力：':'別タブ・以前の予定の保持入力：')+draft.ref.title+' / '+draft.ref.start;text.textContent=[draft,...(draft.alternatives||[])].map(copy=>[(copy.view==='curriculum'?'カリキュラム':copy.view==='record'?'日別':'保持入力')+' / 元の版 '+copy.revision,'確認テスト：'+copy.values.test,'宿題：'+copy.values.homework,'授業メモ：'+copy.values.memo,'完了：'+(copy.completed?'完了':'未完了')].join('\n')).join('\n\n');message.textContent=draft.operationId?'操作ID: '+draft.operationId:'';details.append(title,text,message);
 if(local&&draft.unknown){const verify=document.createElement('button');verify.type='button';verify.textContent='この記録の保存結果だけを照合';verify.onclick=()=>verifyRecordDraft(draft,message);details.append(verify);}const download=document.createElement('button');download.type='button';download.textContent='保持した入力をファイルへ保存';download.onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(draft,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='works-record-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};details.append(download);panel.append(details);}
}
window.addEventListener('beforeunload',event=>{if(recordDrafts.size||ownerMemos.hasEdits()){event.preventDefault();event.returnValue='';}});
let goals = [];
let candidateSchools = [];
let editingGoalId = null;
let goalTemplates = [];
let editingTemplateId = null;

function showActionError(err) {
  if (err?.code === "STALE_STUDENT_RESPONSE") return;
  els.actionError.textContent = err instanceof Error ? err.message : String(err);
  els.actionError.classList.remove("info");
}

function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

// --- セクションの折りたたみ(アコーディオン) ---
// 印刷時は@media printで.accordion-body[hidden]を強制表示するため、
// ここでは画面表示用のhidden切り替えとlocalStorageへの保存のみ行う。

function loadCollapsedSections() {
  try {
    const saved = JSON.parse(localStorage.getItem(COLLAPSED_SECTIONS_KEY) || "[]");
    return new Set(Array.isArray(saved) ? saved : []);
  } catch {
    return new Set();
  }
}

const collapsedSections = loadCollapsedSections();

function applySectionState(id) {
  const toggle = document.querySelector(`[data-section-toggle="${id}"]`);
  const body = document.querySelector(`[data-section-body="${id}"]`);
  if (!toggle || !body) return;
  const collapsed = collapsedSections.has(id);
  toggle.setAttribute("aria-expanded", String(!collapsed));
  body.hidden = collapsed;
}

function toggleSection(id) {
  if (collapsedSections.has(id)) {
    collapsedSections.delete(id);
  } else {
    collapsedSections.add(id);
  }
  localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify([...collapsedSections]));
  applySectionState(id);
  if (id === "progress" && !collapsedSections.has(id)) resumeCurriculumWinterBinding();
}

document.querySelectorAll("[data-section-toggle]").forEach((toggle) => {
  const id = toggle.dataset.sectionToggle;
  applySectionState(id);
  toggle.addEventListener("click", () => toggleSection(id));
  toggle.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleSection(id);
    }
  });
});

// --- セクションごとの印刷対象チェックボックス ---
// チェックを外したセクションは.no-printクラスを付け、@media printで非表示にする。
// 折りたたみ(画面表示)とは独立して、印刷に含めるかどうかだけを制御する。

function loadPrintSections() {
  try {
    const saved = JSON.parse(localStorage.getItem(PRINT_SECTIONS_KEY) || "null");
    return new Set(Array.isArray(saved) ? saved : DEFAULT_PRINT_SECTIONS);
  } catch {
    return new Set(DEFAULT_PRINT_SECTIONS);
  }
}

const printSections = loadPrintSections();

function applyPrintSectionState(id) {
  const checkbox = document.querySelector(`[data-section-print="${id}"]`);
  const section = checkbox?.closest(".collapsible-section");
  if (!checkbox || !section) return;
  const included = printSections.has(id);
  checkbox.checked = included;
  section.classList.toggle("no-print", !included);
}

document.querySelectorAll("[data-section-print]").forEach((checkbox) => {
  const id = checkbox.dataset.sectionPrint;
  applyPrintSectionState(id);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) {
      printSections.add(id);
    } else {
      printSections.delete(id);
    }
    localStorage.setItem(PRINT_SECTIONS_KEY, JSON.stringify([...printSections]));
    applyPrintSectionState(id);
  });
});

// --- 設定モーダル ---

els.openSettingsBtn.addEventListener("click", () => {
  const current = getTheme();
  els.themeRadios.forEach((r) => {
    r.checked = r.value === current;
  });
  els.settingsModal.showModal();
});

els.settingsCloseBtn.addEventListener("click", () => els.settingsModal.close());

const tutorSettingsTabs = [...els.tabBtns];
function activateTutorSettingsTab(tab) {
  for (const button of tutorSettingsTabs) {
    button.setAttribute("aria-selected", String(button === tab));
    button.tabIndex = button === tab ? 0 : -1;
  }
  for (const panel of els.tabPanels) panel.hidden = panel.dataset.tabPanel !== tab.dataset.tab;
  if (tab.dataset.tab === "periods") periodEditor.renderCalendars();
}
for (const [index, tab] of tutorSettingsTabs.entries()) {
  tab.addEventListener("click", () => activateTutorSettingsTab(tab));
  tab.addEventListener("keydown", event => {
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 };
    const target = event.key === "Home" ? 0 : event.key === "End" ? tutorSettingsTabs.length - 1
      : Object.hasOwn(offsets, event.key) ? (index + offsets[event.key] + tutorSettingsTabs.length) % tutorSettingsTabs.length : null;
    if (target === null) return;
    event.preventDefault();
    activateTutorSettingsTab(tutorSettingsTabs[target]);
    tutorSettingsTabs[target].focus();
  });
}

els.themeRadios.forEach((radio) => {
  radio.addEventListener("change", () => {
    if (radio.checked) setTheme(radio.value);
  });
});

// --- ページ上部のタブ(授業記録 / 授業予定 / カリキュラム) ---

let linkedStudentReady;
let studentChart;
const studentTodos = createStudentTodos(path => apiFetch(path,{},null));
function setActivePageTab(tab) {
  const target = [...els.pageTabBtns].some((btn) => btn.dataset.pageTab === tab) ? tab : "record";
  const enteringRecord = target === "record" && ![...els.pageTabBtns].some((btn) => btn.dataset.pageTab === "record" && btn.getAttribute("aria-selected") === "true");
  els.pageTabBtns.forEach((btn) => btn.setAttribute("aria-selected", String(btn.dataset.pageTab === target)));
  const activePanel = [...els.pageTabPanels].find((panel) => panel.dataset.pageTabPanel === target);
  // Reveal the destination before reparenting the single tablist; restore keyboard focus.
  if (activePanel) activePanel.hidden = false;
  const focusedTab = placeServiceTabs(els.pageTabBtns[0]?.closest(".page-tabs"), activePanel?.querySelector(".panel > .panel-header"));
  els.pageTabPanels.forEach((panel) => {
    panel.hidden = panel.dataset.pageTabPanel !== target;
  });
  focusedTab?.focus({preventScroll: true});
  localStorage.setItem(ACTIVE_PAGE_TAB_KEY, target);
  requestAnimationFrame(() => {
    resizeRecordInputs(); renderStudentMemos(); renderLessonPlans(); termPlans.repaint();
    if (target === "record") {
      if (enteringRecord && !els.recordTbody.contains(document.activeElement)) recordNextLesson.opened();
      recordNextLesson.refresh();
    }
    if (target === "curriculum") {
      ownerMemos.render(els.profileSharedMemoEditor);
      studentChart?.update();
      if (curriculumNeedsBindingRefresh && curriculumBindingContext && isCurrentStudentContext(curriculumBindingContext)
        && !termPlans.hasEdits() && !recordDrafts.size && !ownerMemos.hasEdits()) {
        curriculumNeedsBindingRefresh = false;
        void loadCurriculumEvents(curriculumBindingContext).catch(showActionError);
      } else resumeCurriculumWinterBinding();
    } else if (target === "record" && recordNeedsBindingRefresh && !termPlans.hasEdits() && !recordDrafts.size && !ownerMemos.hasEdits()) {
      recordNeedsBindingRefresh = false;
      void loadRecordTable().catch(showActionError);
    }
  });
}

setActivePageTab(studentTodos.requested ? "curriculum" : new URLSearchParams(location.search).has("todo_event") ? "record" : localStorage.getItem(ACTIVE_PAGE_TAB_KEY) || "record");

els.pageTabBtns.forEach((btn) => {
  btn.addEventListener("click", () => setActivePageTab(btn.dataset.pageTab));
});

// --- 授業記録。前日・当日・翌日にカレンダー上で見つかった予定を、
// 生徒名を事前登録せずカレンダーの内容だけから一覧化する。
// 回数(N/M回)は、同じタイトルの予定を対象日を含む学期(選択中の学期の中から)の
// 期間内で数えて算出する(該当する学期が無ければ前後90日をフォールバック範囲にする)。

function renderRecordDateLabel() {
  const d = new Date(`${selectedRecordDate}T12:00:00+09:00`);
  els.recordDateLabel.textContent = d.toLocaleDateString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

async function loadRecordTable() {
  const request = ++recordTableRequest;
  const dayStr = selectedRecordDate;
  const calendars = [...selectedCalendarIds].sort().join("\n");
  const selectedTerms = recordTermScope(terms,selectedTermIds);
  recordRequestedTermScope=selectedTerms;
  const isCurrent = () => request === recordTableRequest && dayStr === selectedRecordDate
    && calendars === [...selectedCalendarIds].sort().join("\n") && selectedTerms === recordTermScope(terms,selectedTermIds);
  renderRecordDateLabel();
  const progressSummary = typeof document !== "undefined" ? document.getElementById?.("record-progress-summary") : null;
  if (progressSummary) progressSummary.hidden = true;
  els.recordTbody.setAttribute("aria-busy", "true");
  els.recordTbody.innerHTML = `<tr><td colspan="7">${cardLoading("授業記録を読み込んでいます…")}</td></tr>`;
  try {
    const token = getSessionToken();
    if (!token) {
      els.recordTbody.innerHTML = `<tr><td colspan="7">カレンダーへのアクセス許可を確認しています…</td></tr>`;
      return;
    }
    if (selectedCalendarIds.size === 0) {
      els.recordTbody.innerHTML = `<tr><td colspan="7">設定からカレンダーを選択してください</td></tr>`;
      return;
    }

    const [dayStart, dayEnd] = recordDateRange(dayStr);
    const dayEvents = (
      await fetchCalendarEvents(
        dayStart,
        dayEnd,
        { withCalendarId: true, includeExcluded: true }
      )
    ).sort((a, b) => {
      const aStart = a.start?.dateTime || a.start?.date || "";
      const bStart = b.start?.dateTime || b.start?.date || "";
      return aStart.localeCompare(bStart);
    });
    if (!isCurrent()) return;

    if (dayEvents.length === 0) {
      els.recordTbody.innerHTML = `<tr><td colspan="7">この日の予定はありません</td></tr>`;
      return;
    }

    const coveringTerms = terms.filter(
      (t) => selectedTermIds.has(t.id) && dayStr >= t.start_date && dayStr <= t.end_date
    );
    const numberedTerms = coveringTerms.filter(term=>termUsesNumberedPlans(term,termPlanModes));
    const termMode = numberedTerms.length>0;
    const coveringTerm = termMode ? (numberedTerms.length===1?numberedTerms[0]:null) : coveringTerms[0];
    let rangeStart, rangeEnd;
    if (coveringTerm) {
      rangeStart = coveringTerm.start_date;
      rangeEnd = coveringTerm.end_date;
    } else {
      rangeStart = shiftRecordDate(dayStr, -90);
      rangeEnd = shiftRecordDate(dayStr, 90);
    }
    const [termStart, termEnd] = recordDateRange(rangeStart, rangeEnd);
    const rangeEvents = await fetchCalendarEvents(
      termStart,
      termEnd,
      { withCalendarId: true }
    );
    if (!isCurrent()) return;

    const planReadVersion = lessonPlans.version;
    const collisionScope = [...dayEvents, ...rangeEvents];
    const dayEntries = await readRecordEntries(dayEvents,null,{isCurrent,collisionScope,onProgress:(done,total)=>{if(isCurrent())els.recordTbody.querySelector(".card-loading p").textContent=`授業記録を読み込んでいます… ${done}/${total}`;}});
    if (!isCurrent()) return;
    const previousEntries = await readPreviousEntries(dayEvents,rangeEvents,dayEntries,isCurrent,collisionScope);
    const entries = [...dayEntries,...previousEntries];
    if (!isCurrent()) return;
    const entryMap = new Map(entries.map((entry) => [entry.calendar_event_id, entry]));

    const termPositions = termMode && coveringTerm ? termLessonPositions(coveringTerm, rangeEvents, [...excludedTitles]) : null;
    const rows = dayEvents.map((ev) => {
      const label = (ev.summary || "(無題)").trim();
      const start = ev.start?.dateTime || ev.start?.date || "";
      const calendar = calendarColors.get(ev._calendarId);
      if (isExcludedScheduleEvent(ev)) {
        return {
          eventId: ev.id,
          emptySlot: true,
          calendarId: ev._calendarId,
          start,
          iconColor: calendar?.raw || "",
          calendarName: calendar?.name || "カレンダー",
        };
      }

      const sameLabelEvents = rangeEvents
        .filter((e) => e._calendarId === ev._calendarId && (e.summary || "").trim() === label && isScheduledLesson(e,[...excludedTitles]))
        .sort((a, b) => {
          const aStart = a.start?.dateTime || a.start?.date || "";
          const bStart = b.start?.dateTime || b.start?.date || "";
          return aStart.localeCompare(bStart);
        });
      const n = sameLabelEvents.findIndex((e) => e.id === ev.id) + 1;
      const count = sameNameLessonCount(ev, rangeEvents, [...excludedTitles]);
      const saved = attributedLessonRecord(entryMap.get(ev.id), lessonEventRef(ev));
      const position = termPositions ? termPosition(termPositions,ev) : null;
      const usableTermPosition = position && canUseTermPlan(saved) ? position : null;
      const previous=saved.record_storage==='d1_owner'?previousOwnerRecord(saved,ev,rangeEvents,e=>attributedLessonRecord(entryMap.get(e.id),lessonEventRef(e))):null;
      const prevEvent = saved.record_storage==='d1_owner'?previous?.event:n > 1 ? sameLabelEvents[n - 2] : null;
      const prevSaved = previous?.record||(prevEvent ? attributedLessonRecord(entryMap.get(prevEvent.id),lessonEventRef(prevEvent)) : {});
      return {
        eventId: ev.id,
        ref: lessonEventRef(ev),
        planReadVersion,
        calendarId: ev._calendarId,
        label,
        termId: coveringTerm ? coveringTerm.id : "",
        n: position?.current.ordinal ?? (termMode ? '—' : count.n),
        m: position?.total ?? (termMode ? '—' : count.m),
        // 回数別の学期では予定単位の紐づけ状態に関係なく回数の欄を使う。
        termPosition: termMode ? position : usableTermPosition,
        termMode,
        termNotice: numberedTerms.length > 1 ? '対象の学期が重なっています。設定で学期を一つ選んでください。' : '学期内の予定が一致しません。予定・時刻を再確認してください。',
        start,
        end: ev.end?.dateTime || "",
        iconColor: calendar?.raw || "",
        record: saved,
        completed: !!saved.completed,
        upcomingEligible: isScheduledLesson(ev, [...excludedTitles]),
        lessonPlan: saved.lesson_plan || "",
        confirmationTest: saved.confirmation_test || "",
        homework: saved.homework || "",
        lessonMemo: saved.lesson_memo || "",
        prevRecord:prevSaved,
        prevLessonPlan: prevSaved.lesson_plan || "",
        prevHomework: prevSaved.homework || "",
        prevLessonMemo: prevSaved.lesson_memo || "",
      };
    });

    renderRecordTable(rows);
  } catch (err) {
    if (!isCurrent()) return;
    els.recordTbody.innerHTML = `<tr><td colspan="7" role="status">授業記録を取得できませんでした。日付を切り替えて再試行してください。</td></tr>`;
    throw err;
  } finally {
    if (isCurrent()) els.recordTbody.setAttribute("aria-busy", "false");
  }
}

function renderRecordTable(rows) {
  rows.filter((row) => !row.emptySlot && (!lessonRecordNeedsReview(row.record)||(!row.termMode&&row.record.pending_allowed))).forEach((row) => lessonPlans.seed(row.ref, row.lessonPlan, row.planReadVersion, row.record.record_revision,row.record.attribution_status,row.record.owner_id||null,row.record.pending_context||null));
  els.recordTbody.innerHTML = lessonRecordRows(rows, { escapeHtml, formatTimeOrPeriod, lessonRecordNeedsReview, lessonReviewRow, lightenHexColor, calendarName: id => calendarColors.get(id)?.name, lessonAttributionNotice, lessonPlanEditor, lessonPlanFeedback, recordStudentPrefName, lessonEventKey, termEditorsForRow });
  let linked = false;
  if (linkedRecordId && linkedCalendarId && selectedRecordDate === requestedRecordDate) {
    const key = lessonEventKey({calendar_id:linkedCalendarId, id:linkedRecordId});
    const row = [...els.recordTbody.querySelectorAll("[data-card-key]")].find(el => el.dataset.cardKey === key);
    if (row) {
      linkedRecordId = null;
      linked = true;
      recordCarousel.reveal(row);
      row.tabIndex = -1;
      (row.querySelector(".record-student-link") || row).focus({preventScroll:true});
    }
  }
  recordNextLesson.setCards(selectedRecordDate, rows.filter((row) => row.upcomingEligible)
    .map((row) => [lessonEventKey(row.ref), { start: Date.parse(row.start), end: Date.parse(row.end), completed: row.completed, label: row.label }]), { linked });
  renderStudentMemos();
  ownerMemos.render(els.recordTbody);
  renderLessonPlans();
  restoreRecordDraftRows(els.recordTbody);
  showRetainedRecordDrafts();
  rows.filter((row) => !row.emptySlot&&!row.termMode&&!lessonRecordNeedsReview(row.record)).forEach((row) => lessonPlans.loadNext(row.ref));
  void loadTermSlots(rows.flatMap(row=>row.termPosition?[row.termPosition.current,row.termPosition.next,termFieldSlot(row.termPosition.current,'confirmation_test'),termFieldSlot(row.termPosition.current,'homework'),termFieldSlot(row.termPosition.current,'lesson_memo')]:[]));
  for (const editor of new Map([...els.recordTbody.querySelectorAll(".student-memo-editor")].map((editor) => [JSON.stringify([isLessonMemo(editor), editor.dataset.studentName]), editor])).values())
    if (editor.dataset.studentName) memoStoreFor(editor).load(editor.dataset.studentName).catch(() => {});
  requestAnimationFrame(() => {
    resizeRecordInputs();
    recordNextLesson.refresh();
  });
  queueMicrotask(()=>quickLessonBinding.resumeWinter());
}

function canUseTermPlan(record) {
  return !lessonRecordNeedsReview(record) || record.attribution_status==='owner_unassigned';
}
// 予定ごとに保存していた以前の内容は、学期ごとに1回だけサーバーで第N回の保存先へ移す(空の回だけ)。
// 移した内容は通常の第N回の内容として表示し、「以前の…」という別枠は出さない。
const migratedTerms=new Map();
function migrateNumberedTerms(termIds) {
  return Promise.all([...new Set(termIds.map(Number).filter(Number.isSafeInteger))].map(id=>{
    if(!migratedTerms.has(id))migratedTerms.set(id,apiFetch('/term-lesson-fields/migrate',{method:'POST',body:JSON.stringify({term_id:id})},null)
      .catch(()=>{migratedTerms.delete(id);}));
    return migratedTerms.get(id);
  }));
}
function loadTermSlots(slots) {
  const ids=slots.map(slot=>slot?.term_id);
  return migrateNumberedTerms(ids).then(()=>termPlans.load(slots));
}
function termEditorsForRow(row) {
  if (!row.termPosition) return {current:'<small role="status">'+escapeHtml(row.termNotice || '')+'</small>',next:''};
  const {current,next,nextRef}=row.termPosition;
  return {current:termPlans.markup(current,`第${current.ordinal}回の授業予定`,'',{compact:true}),
    test:termPlans.markup(termFieldSlot(current,'confirmation_test'),'確認テスト','',{compact:true}),
    homework:termPlans.markup(termFieldSlot(current,'homework'),'宿題','',{compact:true}),
    memo:termPlans.markup(termFieldSlot(current,'lesson_memo'),'授業メモ','',{compact:true}),
    next:termPlans.markup(next,`第${next.ordinal}回の授業予定（${nextRef ? lessonPlanDate(nextRef) : '日程未定'}）`)};
}

function lessonPlanFeedback() {
  return '<div class="lesson-plan-feedback"><small class="lesson-plan-status" role="status" aria-live="polite"></small><button type="button" class="lesson-plan-action" hidden></button></div>';
}
function lessonPlanEditor(ref, title, className, ownerId="") {
  return `<div class="lesson-plan-editor" data-plan-key="${escapeHtml(lessonEventKey(ref))}" data-read-target="${escapeHtml(JSON.stringify(ref))}" data-read-owner="${escapeHtml(ownerId)}"><textarea class="${className} linked-lesson-plan" rows="1" maxlength="5000" aria-label="${escapeHtml(title)}の授業予定"></textarea>${lessonPlanFeedback()}</div>`;
}
function lessonPlanDate(ref) {
  if (!ref) return "";
  const start = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(ref.start));
  const end = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }).format(new Date(ref.end));
  return `${start}–${end}`;
}
function resumeCurriculumWinterBinding() {
  const context = curriculumBindingContext;
  if (!context || !isCurrentStudentContext(context)) return;
  void quickLessonBinding.resumeWinter(els.curriculumTbody,()=>isCurrentStudentContext(context));
}
// 画面へフォーカス・表示が戻ったときは、授業記録の一覧や次回授業予定を読み込み直さない
// (入力中の内容や表示位置が変わらないようにする)。最新の内容は日付の切り替え・再表示で読み込む。
function refreshVisibleNextLessons(){
  resumeCurriculumWinterBinding();
  if(window.frameElement?.inert||document.visibilityState!=='visible'||!getSessionToken()||els.recordTbody.closest('[hidden]'))return;
  void quickLessonBinding.resumeWinter();
}
window.addEventListener('beforeunload',event=>{
  if(termPlans.hasEdits()){event.preventDefault();event.returnValue='';}
});
document.addEventListener('visibilitychange',refreshVisibleNextLessons);
window.addEventListener('focus',refreshVisibleNextLessons);

const quickLessonBinding=installQuickLessonBinding({
  root:els.recordTbody,
  manualRoots:[els.curriculumTbody],
  dialog:document.querySelector('#quick-lesson-binding'),
  request:(path,options={})=>apiFetch('/lesson-history'+path,options,null),
  getKind:target=>curriculumGroupForCalendar(target.title,target.calendar_id).includes('集団') ? 'class' : 'student',
  isWinter:termId=>terms.some(t=>Number(t.id)===termId&&/冬期|冬季/.test(t.label||t.name||'')),
  hasEdits:()=>termPlans.hasEdits()||recordDrafts.size>0||ownerMemos.hasEdits()||occurrenceNotes.hasEdits(),
  refresh:trigger=>{
    if (trigger?.closest("#curriculum-tbody")) {
      recordNeedsBindingRefresh = true;
      return loadCurriculumEvents(curriculumBindingContext || captureStudentContext());
    }
    curriculumNeedsBindingRefresh = true;
    return loadRecordTable();
  },
  onRefreshError:()=>showActionError('紐づけは保存済みです。画面を再読み込みしてください。'),
});

function renderLessonPlans() {
  renderPlanEditors(document, lessonPlans, { lessonPlanDate, resizeRecordInput, allowNextBinding: true });
  for (const row of document.querySelectorAll('[data-unassigned-progress][data-pending-key]')) {
    const state=lessonPlans.get(row.dataset.pendingKey),input=row.querySelector('[data-legacy-pending-plan]');
    if(!state || !input)continue;
    const show=value=>{input.value=value;input.defaultValue=value;};
    let observed;try{observed=JSON.parse(row.dataset.pendingTarget);}catch{show('');continue;}
    if(state.ownerId || state.pendingUnknown || state.status==='conflict' || state.pendingContext!==row.dataset.pendingContext || !sameLessonEvent(state.target,observed)){show('');continue;}
    if(!state.dirty && !state.pending)show(state.base||'');
  }
}

document.addEventListener("click", (event) => {
  const refresh = event.target.closest(".record-recheck");
  if (!refresh || refresh.disabled) return;
  if (refresh.closest("[data-term-record]")) {
    if (!termPlans.hasEdits()) void loadRecordTable().catch(showActionError);
    return;
  }
  refresh.closest("tr[data-event-id]")?.querySelector(".record-next-plan .lesson-plan-action")?.click();
});

document.addEventListener("input", (event) => {
  if (!event.target.matches(".linked-lesson-plan") || event.target.disabled || event.target.readOnly) return;
  lessonPlans.edit(event.target.closest(".lesson-plan-editor").dataset.planKey, event.target.value);
});
document.addEventListener("change", (event) => {
  if (!event.target.matches(".linked-lesson-plan") || event.target.disabled || event.target.readOnly) return;
  const editor = event.target.closest(".lesson-plan-editor");
  lessonPlans.save(editor.dataset.planKey, editor.dataset.sourceKey).catch(() => {});
});
document.addEventListener("click", async (event) => {
  const button = event.target.closest(".lesson-plan-action");
  if (!button || button.disabled) return;
  const editor = button.closest(".lesson-plan-editor");
  const key = editor.dataset.planKey, sourceKey = editor.dataset.sourceKey;
  if(button.dataset.action==='verify-pending'){await lessonPlans.verifyPending(key);return;}
  if (button.dataset.action === "retry") { lessonPlans.save(key, sourceKey).catch(() => {}); return; }
  if (button.dataset.action === "recheck") { await lessonPlans.loadNext(lessonPlans.getLink(sourceKey).source); return; }
  lessonPlans.discard(key);
  const context = captureStudentContext();
  const results = await Promise.allSettled([loadRecordTable(), loadCurriculumEvents(context)]);
  results.forEach((result) => { if (result.status === "rejected" && isCurrentStudentContext(context)) showActionError(result.reason); });
});

// Use exactly the name that opening this record in student information would use.
function recordStudentPrefName(title) {
  return studentChoices.some((item) => item.name === title) ? title : curriculumSelectionName(title);
}

document.querySelector("#student-todo").onclick=()=>{
  const name=els.curriculumName.value;
  if (!name || navigatingStudent || selectingStudent) {showActionError(new Error("生徒を選択してください"));return;}
  const hash=new URLSearchParams({kind:"student",name,group:studentGroup||""});
  const student = studentTodos.selected();
  if (student) { hash.set("owner",student.id); hash.set("name",student.name); }
  else if (studentTodos.candidate()) hash.set("candidate",studentTodos.candidate());
  window.open("/todo/#"+hash,"_blank","noopener");
};

function showProfileSharedMemo(source = { kind: "unavailable" }, name = "") {
  const host = els.profileSharedMemoEditor;
  const key = JSON.stringify([source, name]);
  if (host.dataset.source === key) return;
  host.dataset.source = key;
  if (source.kind === "owner") {
    host.innerHTML = ownerMemoMarkup(source.ownerId, source.target, escapeHtml, { profile: true });
    ownerMemos.render(host);
  } else if (source.kind === "lesson") {
    // 回数別の学期(冬期以降)は、授業記録カードの生徒メモと同じ名前ごとの保存先を表示する。
    host.innerHTML = `<div class="student-memo-editor" data-memo-store="lesson" data-student-name="${escapeHtml(name)}">
      <textarea class="student-memo-input" aria-label="生徒メモ" rows="2" disabled></textarea>
      <div class="student-memo-feedback"><small class="student-memo-status" role="status" aria-live="polite"></small><button type="button" class="student-memo-retry" hidden>再試行</button></div>
    </div>`;
    renderStudentMemos();
    if (name) lessonMemos.load(name).catch(() => {});
  } else if (source.kind === "legacy") {
    host.innerHTML = `<div class="student-memo-editor" data-student-name="${escapeHtml(name)}">
      <textarea class="student-memo-input" aria-label="生徒メモ" rows="2" disabled></textarea>
      <div class="student-memo-feedback"><small class="student-memo-status" role="status" aria-live="polite"></small><button type="button" class="student-memo-retry" hidden>再試行</button></div>
    </div><small>旧形式の授業では、カードの生徒メモと授業方針が同じ保存先です。</small>`;
    renderStudentMemos();
    studentMemos.load(name).catch(() => {});
  } else {
    const reason = source.kind === "ambiguous" ? "共有先が複数あります。該当の授業記録カードから開いてください。"
      : name ? "対応する授業記録が確認できると、ここに生徒メモが表示されます。" : "";
    host.innerHTML = `<textarea aria-label="生徒メモ" rows="2" disabled></textarea>${reason ? `<small role="status">${escapeHtml(reason)}</small>` : ""}`;
  }
}

function renderStudentMemos() {
  renderMemoEditors(memoEditorsIn(true), lessonMemos, { isProfileDisabled: (input, name) => els.profileSharedMemoEditor.contains(input) && (loadedPrefName !== name || navigatingStudent || selectingStudent), resizeRecordInput });
  renderMemoEditors(memoEditorsIn(false), studentMemos, { isProfileDisabled: (input, name) => (input === els.studentMemoInput || els.profileSharedMemoEditor.contains(input)) && (loadedPrefName !== name || navigatingStudent || selectingStudent), resizeRecordInput }); }

// The key belongs to the editor that received the event, never the later selection.
document.addEventListener("input", (event) => {
  if (!event.target.matches(".student-memo-input")) return;
  const name = event.target.closest(".student-memo-editor").dataset.studentName;
  if (name && !event.target.disabled) memoStoreFor(event.target).edit(name, event.target.value);
});
document.addEventListener("change", (event) => {
  if (!event.target.matches(".student-memo-input")) return;
  const name = event.target.closest(".student-memo-editor").dataset.studentName;
  if (name && !event.target.disabled) memoStoreFor(event.target).save(name).catch(() => {});
});
document.addEventListener("click", (event) => {
  const retry = event.target.closest(".student-memo-retry");
  if (!retry) return;
  const name = retry.closest(".student-memo-editor").dataset.studentName;
  if (!name) return;
  const store = memoStoreFor(retry), state = store.get(name);
  (state.loaded ? store.save(name) : store.load(name)).catch(() => {});
});

function resizeRecordInput(input) {
  if (!input.getClientRects().length) return;
  input.style.height = "auto";
  const style = getComputedStyle(input);
  input.style.height = `${input.scrollHeight + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)}px`;
}
function resizeRecordInputs() {
  els.recordTbody.querySelectorAll("textarea").forEach(resizeRecordInput);
}
els.recordTbody.addEventListener("input", (event) => {
  if (event.target.matches("textarea")) resizeRecordInput(event.target);
  if(event.target.matches('.record-test,.record-homework,.record-memo')){rememberRecordDraft(event.target.closest('tr[data-record-ref]'));showRetainedRecordDrafts();}
});
let recordInputWidth = 0;
new ResizeObserver(([entry]) => {
  if (entry.contentRect.width > 0 && entry.contentRect.width !== recordInputWidth) {
    recordInputWidth = entry.contentRect.width;
    requestAnimationFrame(resizeRecordInputs);
  }
}).observe(els.recordTbody);
document.fonts?.ready.then(resizeRecordInputs);

els.recordTbody.addEventListener("click", (e) => {
  const link = e.target.closest(".record-student-link");
  if (!link) return;
  const termId = Number(link.dataset.termId);
  const term = termId ? terms.find((t) => t.id === termId) : undefined;
  const row = link.closest("tr[data-record-ref]");
  goToCurriculum(link.dataset.name, term, link.dataset.calendarId, false, row ? JSON.parse(row.dataset.recordRef) : null);
});

els.recordTbody.addEventListener("change",e=>{if(e.target.matches('.student-memo-input,.linked-lesson-plan')||e.target.closest('.owner-memo-editor'))return;const row=e.target.closest('tr[data-event-id]');if(row)saveRecordFields(row);});

els.recordDayBtns.forEach((btn) => {
  btn.addEventListener("click", async () => {
    selectedRecordDate = shiftRecordDate(selectedRecordDate, btn.dataset.day === "prev" ? -1 : 1);
    els.actionError.textContent = "";
    try {
      await loadRecordTable();
    } catch (err) {
      showActionError(err);
    }
  });
});

// --- 授業予定の表示切り替え(リスト / カレンダー) ---

els.viewToggleBtns.forEach((btn) => {
  btn.setAttribute("aria-pressed", String(btn.dataset.view === eventViewMode));
  btn.addEventListener("click", () => {
    eventViewMode = btn.dataset.view;
    localStorage.setItem(EVENT_VIEW_KEY, eventViewMode);
    els.viewToggleBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    renderCurrentView();
  });
});

els.calPrevBtn.addEventListener("click", () => {
  calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() - 1, 1);
  renderCurrentView();
});

els.calNextBtn.addEventListener("click", () => {
  calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + 1, 1);
  renderCurrentView();
});

els.clearNameFilterBtn.addEventListener("click", () => {
  nameFilter = null;
  els.nameFilterLabel.textContent = "";
  els.nameFilterBar.hidden = true;
  renderCurrentView();
});

els.signOutBtn.addEventListener("click", async () => {
  await signOutUser();
  window.location.assign("/");
});

// Only calendar selection is required before the daily read. Auxiliary services
// must not hold the first date/status row behind a failed or slow request.
async function loadSignedInTutor(){
  renderRecordDateLabel();
  els.recordTbody.innerHTML='<tr><td colspan="7" role="status">カレンダー設定を確認しています…</td></tr>';
  try{await loadSettings();}catch(error){showActionError(error);els.recordTbody.innerHTML='<tr><td colspan="7" role="status">カレンダー設定を取得できませんでした。再読込してください。</td></tr>';return;}
  const saved=readCurriculumState(),generation=studentGeneration,initialName=els.curriculumName.value;
  const initialScope=recordTermScope(terms,selectedTermIds),initialSchedule=calendarEventsRequest;
  const daily=loadRecordTable().catch(showActionError);
  const yearsReady=Promise.resolve().then(loadYears),termsReady=Promise.resolve().then(loadTerms),calendarsReady=Promise.resolve().then(loadCalendarList);
  // A changed term definition matters even if its selected ID did not change.
  void termsReady.then(async()=>{
    await daily;
    if(initialScope!==recordTermScope(terms,selectedTermIds)&&recordRequestedTermScope!==recordTermScope(terms,selectedTermIds))await loadRecordTable();
  }).catch(showActionError);
  // Schedule range and restored curriculum need term definitions and calendar
  // grouping, but neither is allowed to hold the independent daily display.
  void Promise.all([yearsReady,termsReady,calendarsReady]).then(async()=>{
    const selected=generation===studentGeneration&&initialName===els.curriculumName.value?saved:{name:els.curriculumName.value,group:studentGroup,yearId:els.curriculumYearSelect.value,termId:els.curriculumTermSelect.value};
    renderYearGroups();renderCurriculumYearOptions();restoreCurriculumState(selected);renderCurriculumSearchSummary();
    const request=calendarEventsRequest+1;
    try{
      await loadCalendarEvents();
      const params=new URLSearchParams(location.search),calendarId=params.get('student_calendar'),eventId=params.get('student_event');
      if (params.has('todo_owner')) {
        const profile = await linkedStudentReady;
        if (!profile?.unique || request !== calendarEventsRequest || !new URLSearchParams(location.search).has('todo_owner')) return;
        const {student,records} = profile;
        const linked = records.find(row => rawEvents.some(event => event.id === row.event_id &&
          event._calendarId === row.calendar_id && curriculumSelectionName(event.summary) === student.name));
        if (!linked) return;
        const day = tokyoDateKey(new Date(linked.lesson_date));
        const term = terms.find(t => selectedTermIds.has(t.id) && day >= t.start_date && day <= t.end_date);
        if (!term || !selectedCalendarIds.has(linked.calendar_id)) return;
        await goToCurriculum(student.name,term,linked.calendar_id,true);
        const rows = [...els.curriculumTbody.rows];
        if (els.curriculumName.value === student.name && rows.length &&
            rows.every(row => row.dataset.recordOwner === student.id)) studentTodos.useRegular(student.id);
      } else if(params.has("todo_student")) {
        const choice=studentChoices.find(i=>i.name===params.get("todo_student") && (!params.get("todo_group") || i.group===params.get("todo_group")));
        if(choice){studentGroup=choice.group;await goToCurriculum(choice.name,null,choice.calendarIds?.[0]);}
        else showActionError(new Error("紐付け元の生徒が現在の表示期間・教室に見つかりません"));
      } else if(calendarId&&eventId){
        const source=await studentNavigationEvent(rawEvents,{calendarId,eventId,day:params.get('record_date')},selectedCalendarIds,async day=>{const [start,end]=recordDateRange(day);return fetchCalendarEvents(start,end,{withCalendarId:true});});
        if(source&&selectedCalendarIds.has(calendarId)&&isScheduledLesson(source,[...excludedTitles])){
          const day=tokyoDateKey(new Date(source.start.dateTime));
          const term=terms.find(t=>selectedTermIds.has(t.id)&&day>=t.start_date&&day<=t.end_date);
          await goToCurriculum(source.summary||'',term,calendarId,false,lessonEventRef(source,calendarId));
          params.delete('student_calendar');params.delete('student_event');
          history.replaceState(null,'',location.pathname+(params.size?'?'+params.toString():'')+location.hash);
        }else showActionError(new Error('元の授業を確認できません。授業予定から生徒を選択してください。'));
      }
    }catch(error){if(request===calendarEventsRequest){showEventPlaceholder('授業予定を取得できませんでした。再読み込みしてください。');showActionError(error);}}
  }).catch(error=>{if(initialSchedule===calendarEventsRequest)showEventPlaceholder('授業予定の初期情報を取得できませんでした。再読み込みしてください。');showActionError(error);});
  renderExcludedTitleList();
  const optional=[()=>loadGoalTemplates(),()=>loadPeriods(),()=>loadMaterials(),async()=>{studentDirectory=await apiFetch('/students');}];
  void Promise.allSettled(optional.map(work=>Promise.resolve().then(work))).then(results=>{results.forEach(result=>{if(result.status==='rejected')showActionError(result.reason);});}).catch(showActionError);
  await daily;
}
renderRecordDateLabel();
els.recordTbody.innerHTML='<tr><td colspan="7" role="status">ログイン状態を確認しています…</td></tr>';

watchAuth({
  onSignedIn: async (user) => {
    const pendingDestination = window.frameElement?.hasAttribute('data-preloading') ? '' : consumePendingDestination();
    if (pendingDestination && pendingDestination !== window.location.pathname) {
      window.location.replace(pendingDestination);
      return;
    }

    els.signedIn.hidden = false;
    els.userBar.hidden = false;
    els.signOutBtn.title = `${user.email} (クリックでログアウト)`;
    setUserAvatar(els.userAvatar, els.userAvatarFallback, user.picture);
    els.actionError.textContent = "";
    if (studentTodos.requested) linkedStudentReady = studentTodos.openFixed();
    try { await loadSignedInTutor(); } finally { document.body.dataset.serviceReady = "true"; }
  },
  onSignedOut: () => {
    window.location.replace("/");
  },
});

// Student reads and writes retain their originating selection through response parsing.
// A stale write response must not trigger follow-up reloads or errors on another student.
async function apiFetch(path, options = {}, context = (/^\/(?:goals|schools|student-prefs|student-materials|chapter-progress)(?:[/?]|$)/.test(path) || (path.startsWith("/curriculum/") && options.method)) ? captureStudentContext() : null) {
  if (context) assertStudentContext(context);
  try {
    const token = getSessionToken();
    if (!token) throw new Error("not signed in");
    const res = await fetch(API_BASE + path, {
      ...options,
      ...(!options.signal&&(!options.method||options.method==='GET')?{signal:AbortSignal.timeout(15000)}:{}),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
    if (context) assertStudentContext(context);
    if (res.status === 401) {
      // セッションが失効している場合は静かにログアウトさせ、サインイン画面に戻す。
      await signOutUser();
      window.location.reload();
      throw new Error("セッションが切れました。再度ログインしてください。");
    }
    if (!res.ok) {
      const detail = await res.text();
      const error = new Error(`API error ${res.status}: ${detail}`);
      error.status = res.status;
      try { const data = JSON.parse(detail); error.code = data.code; error.current = data.current; error.unknown=data.code==='CALENDAR_WRITE_UNKNOWN'; } catch {}
      throw error;
    }
    const result = res.status === 204 ? null : await res.json();
    if (context) assertStudentContext(context);
    return result;
  } catch (err) {
    if((options.method==='PUT'||path==='/next-lesson-plan/initialize')&&!err.status)err.unknown=true;
    if (context) assertStudentContext(context);
    throw err;
  }
}

// 選択中の全カレンダーから指定期間の予定を横断取得する共通ヘルパー。
// withCalendarId=trueのときは各予定に_calendarId(色分け用)を付与する。
async function fetchCalendarEvents(timeMin, timeMax, { withCalendarId = false, includeExcluded = false } = {}) {
  const [token] = await boundedRead([null],(_item,signal)=>getGoogleAccessToken({signal}));
  const results = await Promise.all(
    [...selectedCalendarIds].map(async (calendarId) => {
      // Page tokens belong to one calendar; never share them between requests.
      const params = new URLSearchParams({
        timeMin,
        timeMax,
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: "250",
      });
      const items = [];
      const seenPages = new Set();
      let pageToken = "";
      do {
        if (pageToken) params.set("pageToken", pageToken);
        const [data] = await boundedRead([params.toString()],async(_params,signal)=>{
          const res=await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${_params}`,{headers:{Authorization:`Bearer ${token}`},signal});
          if(!res.ok){const detail=await extractGoogleErrorDetail(res);throw new Error(`カレンダーの予定を取得できませんでした (${res.status})${detail ? `: ${detail}` : ""}`);}
          return res.json();
        });
        if (data.items !== undefined && !Array.isArray(data.items))
          throw new Error("カレンダーの予定を確認できませんでした");
        items.push(...(data.items || []));
        pageToken = data.nextPageToken ?? "";
        if (typeof pageToken !== "string" || (pageToken && seenPages.has(pageToken)))
          throw new Error("カレンダーの予定の続きを取得できませんでした");
        if (pageToken) seenPages.add(pageToken);
      } while (pageToken);
      return withCalendarId ? items.map((ev) => ({ ...ev, _calendarId: calendarId })) : items;
    })
  );
  return results
    .flat()
    .filter((ev) => ev.status !== "cancelled" && !isWorksTodoEvent(ev) && (includeExcluded || !isExcludedScheduleEvent(ev)));
}

function isExcludedScheduleEvent(ev) {
  return excludedTitles.has((ev.summary || "").trim());
}

function formatDateOnly(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// --- サーバー側設定(対象カレンダー。デバイス間で共有) ---

async function loadSettings() {
  const settings = await apiFetch("/settings");
  selectedCalendarIds = new Set(settings.selected_calendars || []);
  selectedTermIds = new Set((settings.selected_term_ids || []).map(Number));
  termPlanModes = settings.term_plan_modes || {};
  excludedTitles = new Set(settings.excluded_titles || []);
  groupLessonKeywords = Array.isArray(settings.group_lesson_keywords) ? settings.group_lesson_keywords : [...DEFAULT_GROUP_LESSON_KEYWORDS];
  renderGroupKeywordTags();
  periodProfiles = readPeriodProfiles(settings.lesson_period_profiles);
  periodEditor.receive(settings.lesson_period_profiles);
  refreshPeriodLabels();
}

async function saveSelectedCalendars() {
  await apiFetch("/settings", {
    method: "PUT",
    body: JSON.stringify({ selected_calendars: [...selectedCalendarIds] }),
  });
}

async function saveSelectedTerms() {
  await apiFetch("/settings", {
    method: "PUT",
    body: JSON.stringify({ selected_term_ids: [...selectedTermIds] }),
  });
}

// Google APIのエラーレスポンスから理由(reason/message)を取り出す。
// 403は原因(スコープ不足・API未有効化・割り当て超過など)が様々なため、
// 画面にそのまま出して原因特定しやすくする。
async function extractGoogleErrorDetail(res) {
  try {
    const data = await res.json();
    return data?.error?.message || data?.error?.errors?.[0]?.reason || "";
  } catch {
    return "";
  }
}

async function loadCalendarList() {
  const [data]=await boundedRead([null],async(_item,signal)=>{
    const token=await getGoogleAccessToken({signal});
    const res=await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList',{headers:{Authorization:`Bearer ${token}`},signal});
    if(!res.ok){const detail=await extractGoogleErrorDetail(res);throw new Error(`カレンダー一覧の取得に失敗しました (${res.status})${detail ? `: ${detail}` : ''}`);}
    return res.json();
  });
  const calendars = data.items || [];
  const primaries = calendars.filter(calendar => calendar.primary === true);
  periodPrimaryCalendarId = primaries.length === 1 ? primaries[0].id : "";
  calendarColors = new Map(
    calendars.map((c, i) => {
      const fallback = PASTEL_FALLBACK_COLORS[i % PASTEL_FALLBACK_COLORS.length];
      const raw = c.backgroundColor || fallback;
      const bg = c.backgroundColor ? lightenHexColor(c.backgroundColor, 0.72) : fallback;
      return [c.id, { raw, bg, fg: "#1f2937", name: c.summary || c.id }];
    })
  );
  renderCalendarChecklist(calendars);
  periodEditor.renderCalendars();
  refreshPeriodLabels();
}

// Googleカレンダーの色はそのままだと予定チップの背景としては濃すぎるため、
// 白と混ぜて薄くしたものを背景に使い、元の色は縁取り・スウォッチ用に残す。
function lightenHexColor(hex, amount) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return hex;
  const num = parseInt(m[1], 16);
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;
  const mix = (c) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

function renderCalendarChecklist(calendars) {
  els.calendarChecklist.innerHTML = calendars
    .map((c) => {
      const checked = selectedCalendarIds.has(c.id) ? "checked" : "";
      const color = calendarColors.get(c.id);
      const dot = color
        ? `<span class="calendar-color-dot" style="background-color:${escapeHtml(color.raw)}"></span>`
        : "";
      return `<label class="calendar-item">
        <input type="checkbox" value="${escapeHtml(c.id)}" ${checked} />
        ${dot}${escapeHtml(c.summary || c.id)}
      </label>`;
    })
    .join("");
}

els.calendarChecklist.addEventListener("change", async (e) => {
  const checkbox = e.target.closest("input[type=checkbox]");
  if (!checkbox) return;
  if (checkbox.checked) {
    selectedCalendarIds.add(checkbox.value);
  } else {
    selectedCalendarIds.delete(checkbox.value);
  }
  clearStudentDetails();
  renderCurriculumNameSuggestions();
  setStudentBusy(true);
  const generation = studentGeneration;
  try {
    await saveSelectedCalendars();
    await loadCalendarEvents();
    await loadRecordTable();
  } catch (err) {
    if (generation === studentGeneration) setStudentBusy(false);
    showActionError(err);
  }
});

// --- 表示しない予定(タイトル完全一致で除外。空き枠など) ---

function renderExcludedTitleList() {
  const items = [...excludedTitles];
  els.excludedTitleList.innerHTML = items.length
    ? items
        .map(
          (title) => `<li class="term-item" data-title="${escapeHtml(title)}">
            <span class="term-item-label">${escapeHtml(title)}</span>
            <button type="button" class="excluded-title-delete" aria-label="削除"><i class="bx bx-trash"></i></button>
          </li>`
        )
        .join("")
    : `<li class="hint">まだ登録されていません</li>`;
}

async function saveExcludedTitles() {
  await apiFetch("/settings", {
    method: "PUT",
    body: JSON.stringify({ excluded_titles: [...excludedTitles] }),
  });
}

els.addExcludedTitleForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.actionError.textContent = "";
  const title = els.newExcludedTitleInput.value.trim();
  if (!title) return;
  excludedTitles.add(title);
  els.newExcludedTitleInput.value = "";
  renderExcludedTitleList();
  try {
    await saveExcludedTitles();
    await loadCalendarEvents();
    await loadRecordTable();
  } catch (err) {
    showActionError(err);
  }
});

els.excludedTitleList.addEventListener("click", async (e) => {
  const deleteBtn = e.target.closest(".excluded-title-delete");
  if (!deleteBtn) return;
  const title = deleteBtn.closest("[data-title]")?.dataset.title;
  if (title === undefined) return;
  excludedTitles.delete(title);
  renderExcludedTitleList();
  try {
    await saveExcludedTitles();
    await loadCalendarEvents();
    await loadRecordTable();
  } catch (err) {
    showActionError(err);
  }
});

// --- 時限(○限)。時刻の範囲にラベルを付け、授業記録などで時刻の代わりに表示する ---

async function loadPeriods() {
  periods = await apiFetch("/periods");
  renderPeriodList();
  refreshPeriodLabels();
}

function renderPeriodList() {
  if (periods.length === 0) {
    els.periodList.innerHTML = `<p class="hint">まだ時限が登録されていません。</p>`;
    return;
  }
  els.periodList.innerHTML = periods
    .map((p, i) => {
      if (editingPeriodId === p.id) {
        return `<form class="period-edit-form" data-period-id="${p.id}">
          <input type="text" class="edit-period-label" value="${escapeHtml(p.label)}" required />
          <input type="time" class="edit-period-start" value="${p.start_time}" required />
          <div class="edit-actions">
            <button type="submit" class="btn-primary" aria-label="保存"><i class="bx bx-check"></i></button>
            <button type="button" class="cancel-edit-period" aria-label="キャンセル"><i class="bx bx-x"></i></button>
          </div>
        </form>`;
      }
      return `<div class="term-item" data-period-id="${p.id}">
        <span class="term-item-label">${escapeHtml(p.label)}</span>
        <span class="term-item-dates">${p.start_time} 〜</span>
        <button type="button" class="period-move-up" ${i === 0 ? "disabled" : ""} aria-label="上へ"><i class="bx bx-chevron-up"></i></button>
        <button type="button" class="period-move-down" ${i === periods.length - 1 ? "disabled" : ""} aria-label="下へ"><i class="bx bx-chevron-down"></i></button>
        <button type="button" class="period-edit" aria-label="編集"><i class="bx bx-pencil"></i></button>
        <button type="button" class="period-delete" aria-label="削除"><i class="bx bx-trash"></i></button>
      </div>`;
    })
    .join("");
}

function showCommonPeriodError(error = "") {
  const output = document.querySelector("#period-common-error");
  output.textContent = error ? "共通の時限を保存できませんでした。もう一度お試しください。" : "";
  output.hidden = !error;
}

els.addPeriodForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  showCommonPeriodError();
  const label = els.newPeriodLabel.value.trim();
  const startTime = els.newPeriodStart.value;
  if (!label || !startTime) return;
  try {
    await apiFetch("/periods", {
      method: "POST",
      body: JSON.stringify({ label, start_time: startTime }),
    });
    els.newPeriodLabel.value = "";
    els.newPeriodStart.value = "";
    await loadPeriods();
    await loadRecordTable();
  } catch (err) {
    showCommonPeriodError(err);
  }
});

els.periodList.addEventListener("click", async (e) => {
  showCommonPeriodError();
  const editBtn = e.target.closest(".period-edit");
  if (editBtn) {
    editingPeriodId = Number(editBtn.closest("[data-period-id]").dataset.periodId);
    renderPeriodList();
    return;
  }

  const deleteBtn = e.target.closest(".period-delete");
  if (deleteBtn) {
    if (!confirm("この時限を削除しますか?")) return;
    const id = Number(deleteBtn.closest("[data-period-id]").dataset.periodId);
    try {
      await apiFetch(`/periods/${id}`, { method: "DELETE" });
      await loadPeriods();
      await loadRecordTable();
    } catch (err) {
      showCommonPeriodError(err);
    }
    return;
  }

  if (e.target.closest(".cancel-edit-period")) {
    editingPeriodId = null;
    renderPeriodList();
    return;
  }

  const moveUp = e.target.closest(".period-move-up");
  const moveDown = e.target.closest(".period-move-down");
  if (moveUp || moveDown) {
    const id = Number((moveUp || moveDown).closest("[data-period-id]").dataset.periodId);
    const idx = periods.findIndex((p) => p.id === id);
    const swapIdx = moveUp ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= periods.length) return;
    const a = periods[idx];
    const b = periods[swapIdx];
    try {
      await Promise.all([
        apiFetch(`/periods/${a.id}`, { method: "PUT", body: JSON.stringify({ sort_order: b.sort_order }) }),
        apiFetch(`/periods/${b.id}`, { method: "PUT", body: JSON.stringify({ sort_order: a.sort_order }) }),
      ]);
      await loadPeriods();
    } catch (err) {
      showCommonPeriodError(err);
    }
  }
});

els.periodList.addEventListener("submit", async (e) => {
  const editForm = e.target.closest(".period-edit-form");
  if (!editForm) return;
  e.preventDefault();
  showCommonPeriodError();
  const id = Number(editForm.dataset.periodId);
  const label = editForm.querySelector(".edit-period-label").value.trim();
  const startTime = editForm.querySelector(".edit-period-start").value;
  if (!label || !startTime) return;
  try {
    await apiFetch(`/periods/${id}`, {
      method: "PUT",
      body: JSON.stringify({ label, start_time: startTime }),
    });
    editingPeriodId = null;
    await loadPeriods();
    await loadRecordTable();
  } catch (err) {
    showCommonPeriodError(err);
  }
});

// --- 教材(設定タブ)。カテゴリを親にして教材を整理し、教材内のチャプターを管理する ---

function getMaterialCategoryId(material) {
  return material.category_id === null || material.category_id === undefined
    ? null
    : Number(material.category_id);
}

function materialCategoryOptions(selectedCategoryId) {
  const selectedId = selectedCategoryId === null ? null : Number(selectedCategoryId);
  return [
    `<option value="" ${selectedId === null ? "selected" : ""}>未分類</option>`,
    ...materialCategories.map(
      (category) =>
        `<option value="${category.id}" ${selectedId === category.id ? "selected" : ""}>${escapeHtml(category.name)}</option>`
    ),
  ].join("");
}

async function loadMaterials() {
  const pendingCategoryId = els.newMaterialCategory.value
    ? Number(els.newMaterialCategory.value)
    : null;
  [materialCategories, materials] = await Promise.all([
    apiFetch("/material-categories"),
    apiFetch("/materials"),
  ]);
  renderMaterialCategoryList();
  renderMaterialList();
  els.newMaterialCategory.innerHTML = materialCategoryOptions(pendingCategoryId);
  renderAddStudentMaterialOptions();
}

function renderMaterialCategoryList() {
  if (materialCategories.length === 0) {
    els.materialCategoryList.innerHTML = `<p class="hint">まだ教材カテゴリが登録されていません。</p>`;
    return;
  }
  els.materialCategoryList.innerHTML = materialCategories
    .map((category, index) => {
      if (editingMaterialCategoryId === category.id) {
        return `<form class="material-category-edit-form" data-material-category-id="${category.id}">
          <input type="text" class="edit-material-category-name" value="${escapeHtml(category.name)}" required />
          <div class="edit-actions">
            <button type="submit" class="btn-primary" aria-label="カテゴリ名を保存"><i class="bx bx-check"></i></button>
            <button type="button" class="cancel-edit-material-category" aria-label="キャンセル"><i class="bx bx-x"></i></button>
          </div>
        </form>`;
      }
      return `<div class="term-item material-category-item" data-material-category-id="${category.id}">
        <span class="term-item-label material-category-title"><i class="bx bx-folder"></i>${escapeHtml(category.name)}</span>
        <span class="material-count">${Number(category.material_count || 0)}件</span>
        <button type="button" class="material-category-move-up" ${index === 0 ? "disabled" : ""} aria-label="カテゴリを上へ"><i class="bx bx-chevron-up"></i></button>
        <button type="button" class="material-category-move-down" ${index === materialCategories.length - 1 ? "disabled" : ""} aria-label="カテゴリを下へ"><i class="bx bx-chevron-down"></i></button>
        <button type="button" class="material-category-edit" aria-label="カテゴリ名を編集"><i class="bx bx-pencil"></i></button>
      </div>`;
    })
    .join("");
}

function renderMaterialList() {
  const groups = [
    ...materialCategories.map((category) => ({ id: category.id, name: category.name })),
    { id: null, name: "未分類" },
  ];
  els.materialList.innerHTML = groups
    .map((group) => {
      const groupMaterials = materials.filter(
        (material) => getMaterialCategoryId(material) === group.id
      );
      const rows = groupMaterials.length
        ? groupMaterials
            .map((material, index) => {
              if (editingMaterialId === material.id) {
                return `<form class="material-edit-form" data-material-id="${material.id}">
                  <input type="text" class="edit-material-name" value="${escapeHtml(material.name)}" required />
                  <div class="edit-actions">
                    <button type="submit" class="btn-primary" aria-label="教材名を保存"><i class="bx bx-check"></i></button>
                    <button type="button" class="cancel-edit-material" aria-label="キャンセル"><i class="bx bx-x"></i></button>
                  </div>
                </form>`;
              }
              return `<div class="term-item material-item" data-material-id="${material.id}">
                <span class="term-item-label">${escapeHtml(material.name)}</span>
                <select class="material-category-select" aria-label="${escapeHtml(material.name)}のカテゴリ">${materialCategoryOptions(group.id)}</select>
                <div class="material-item-actions">
                  <button type="button" class="material-move-up" ${index === 0 ? "disabled" : ""} aria-label="教材を上へ"><i class="bx bx-chevron-up"></i></button>
                  <button type="button" class="material-move-down" ${index === groupMaterials.length - 1 ? "disabled" : ""} aria-label="教材を下へ"><i class="bx bx-chevron-down"></i></button>
                  <button type="button" class="material-detail" aria-label="チャプターを編集"><i class="bx bx-list-ol"></i></button>
                  <button type="button" class="material-edit" aria-label="教材名を編集"><i class="bx bx-pencil"></i></button>
                  <button type="button" class="material-delete" aria-label="教材を削除"><i class="bx bx-trash"></i></button>
                </div>
              </div>`;
            })
            .join("")
        : `<p class="hint material-group-empty">教材はありません。</p>`;
      return `<section class="material-category-group" data-material-category-id="${group.id ?? ""}">
        <div class="material-category-group-header">
          <h4><i class="bx ${group.id === null ? "bx-folder" : "bx-folder-open"}"></i><span class="material-category-name">${escapeHtml(group.name)}</span></h4>
          <span class="material-category-count">${groupMaterials.length}件</span>
        </div>
        ${rows}
      </section>`;
    })
    .join("");
}

els.addMaterialCategoryForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.actionError.textContent = "";
  const name = els.newMaterialCategoryName.value.trim();
  if (!name) return;
  try {
    await apiFetch("/material-categories", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    els.newMaterialCategoryName.value = "";
    await loadMaterials();
  } catch (err) {
    showActionError(err);
  }
});

els.materialCategoryList.addEventListener("click", async (e) => {
  const editBtn = e.target.closest(".material-category-edit");
  if (editBtn) {
    editingMaterialCategoryId = Number(
      editBtn.closest("[data-material-category-id]").dataset.materialCategoryId
    );
    renderMaterialCategoryList();
    return;
  }
  if (e.target.closest(".cancel-edit-material-category")) {
    editingMaterialCategoryId = null;
    renderMaterialCategoryList();
    return;
  }
  const moveUp = e.target.closest(".material-category-move-up");
  const moveDown = e.target.closest(".material-category-move-down");
  if (!moveUp && !moveDown) return;
  const id = Number(
    (moveUp || moveDown).closest("[data-material-category-id]").dataset.materialCategoryId
  );
  const index = materialCategories.findIndex((category) => category.id === id);
  const destination = moveUp ? index - 1 : index + 1;
  if (destination < 0 || destination >= materialCategories.length) return;
  const categoryIds = materialCategories.map((category) => category.id);
  [categoryIds[index], categoryIds[destination]] = [categoryIds[destination], categoryIds[index]];
  try {
    await apiFetch("/material-categories/reorder", {
      method: "PUT",
      body: JSON.stringify({ category_ids: categoryIds }),
    });
    await loadMaterials();
  } catch (err) {
    showActionError(err);
  }
});

els.materialCategoryList.addEventListener("submit", async (e) => {
  const editForm = e.target.closest(".material-category-edit-form");
  if (!editForm) return;
  e.preventDefault();
  els.actionError.textContent = "";
  const id = Number(editForm.dataset.materialCategoryId);
  const name = editForm.querySelector(".edit-material-category-name").value.trim();
  if (!name) return;
  try {
    await apiFetch(`/material-categories/${id}`, {
      method: "PUT",
      body: JSON.stringify({ name }),
    });
    editingMaterialCategoryId = null;
    await loadMaterials();
  } catch (err) {
    showActionError(err);
  }
});

els.addMaterialForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.actionError.textContent = "";
  const name = els.newMaterialName.value.trim();
  const categoryId = els.newMaterialCategory.value
    ? Number(els.newMaterialCategory.value)
    : null;
  if (!name) return;
  try {
    await apiFetch("/materials", {
      method: "POST",
      body: JSON.stringify({ name, category_id: categoryId }),
    });
    els.newMaterialName.value = "";
    await loadMaterials();
  } catch (err) {
    showActionError(err);
  }
});

els.materialList.addEventListener("change", async (e) => {
  const categorySelect = e.target.closest(".material-category-select");
  if (!categorySelect) return;
  const id = Number(categorySelect.closest("[data-material-id]").dataset.materialId);
  const categoryId = categorySelect.value ? Number(categorySelect.value) : null;
  const material = materials.find((item) => item.id === id);
  if (!material || getMaterialCategoryId(material) === categoryId) return;
  categorySelect.disabled = true;
  els.actionError.textContent = "";
  try {
    await apiFetch(`/materials/${id}`, {
      method: "PUT",
      body: JSON.stringify({ category_id: categoryId }),
    });
    await loadMaterials();
  } catch (err) {
    renderMaterialList();
    showActionError(err);
  }
});

els.materialList.addEventListener("click", async (e) => {
  const detailBtn = e.target.closest(".material-detail");
  if (detailBtn) {
    const id = Number(detailBtn.closest("[data-material-id]").dataset.materialId);
    const material = materials.find((m) => m.id === id);
    await openMaterialChaptersModal(id, material?.name || "");
    return;
  }

  const editBtn = e.target.closest(".material-edit");
  if (editBtn) {
    editingMaterialId = Number(editBtn.closest("[data-material-id]").dataset.materialId);
    renderMaterialList();
    return;
  }

  const deleteBtn = e.target.closest(".material-delete");
  if (deleteBtn) {
    if (!confirm("この教材を削除しますか?(登録済みのチャプターや生徒の進捗も削除されます)")) return;
    const id = Number(deleteBtn.closest("[data-material-id]").dataset.materialId);
    try {
      await apiFetch(`/materials/${id}`, { method: "DELETE" });
      await loadMaterials();
    } catch (err) {
      showActionError(err);
    }
    return;
  }

  if (e.target.closest(".cancel-edit-material")) {
    editingMaterialId = null;
    renderMaterialList();
    return;
  }

  const moveUp = e.target.closest(".material-move-up");
  const moveDown = e.target.closest(".material-move-down");
  if (moveUp || moveDown) {
    const id = Number((moveUp || moveDown).closest("[data-material-id]").dataset.materialId);
    const material = materials.find((item) => item.id === id);
    if (!material) return;
    const categoryId = getMaterialCategoryId(material);
    const categoryMaterials = materials.filter(
      (item) => getMaterialCategoryId(item) === categoryId
    );
    const index = categoryMaterials.findIndex((item) => item.id === id);
    const destination = moveUp ? index - 1 : index + 1;
    if (destination < 0 || destination >= categoryMaterials.length) return;
    const materialIds = categoryMaterials.map((item) => item.id);
    [materialIds[index], materialIds[destination]] = [materialIds[destination], materialIds[index]];
    try {
      await apiFetch("/materials/reorder", {
        method: "PUT",
        body: JSON.stringify({ category_id: categoryId, material_ids: materialIds }),
      });
      await loadMaterials();
    } catch (err) {
      showActionError(err);
    }
  }
});

els.materialList.addEventListener("submit", async (e) => {
  const editForm = e.target.closest(".material-edit-form");
  if (!editForm) return;
  e.preventDefault();
  els.actionError.textContent = "";
  const id = Number(editForm.dataset.materialId);
  const name = editForm.querySelector(".edit-material-name").value.trim();
  if (!name) return;
  try {
    await apiFetch(`/materials/${id}`, { method: "PUT", body: JSON.stringify({ name }) });
    editingMaterialId = null;
    await loadMaterials();
  } catch (err) {
    showActionError(err);
  }
});

// --- 教材のチャプター(章)管理モーダル ---

async function openMaterialChaptersModal(materialId, materialName) {
  currentMaterialId = materialId;
  editingChapterId = null;
  els.materialChaptersTitle.textContent = materialName;
  try {
    await loadMaterialChapters();
  } catch (err) {
    showActionError(err);
  }
  els.materialChaptersModal.showModal();
}

async function loadMaterialChapters() {
  materialChapters = await apiFetch(`/materials/${currentMaterialId}/chapters`);
  renderMaterialChapterList();
}

function renderMaterialChapterList() {
  if (materialChapters.length === 0) {
    els.chapterList.innerHTML = `<p class="hint">まだチャプターが登録されていません。</p>`;
    return;
  }
  els.chapterList.innerHTML = materialChapters
    .map((c, i) => {
      if (editingChapterId === c.id) {
        return `<form class="chapter-edit-form" data-chapter-id="${c.id}">
          <input type="text" class="edit-chapter-name" value="${escapeHtml(c.name)}" required />
          <div class="edit-actions">
            <button type="submit" class="btn-primary" aria-label="保存"><i class="bx bx-check"></i></button>
            <button type="button" class="cancel-edit-chapter" aria-label="キャンセル"><i class="bx bx-x"></i></button>
          </div>
        </form>`;
      }
      return `<div class="term-item" data-chapter-id="${c.id}">
        <span class="term-item-label">${escapeHtml(c.name)}</span>
        <button type="button" class="chapter-move-up" ${i === 0 ? "disabled" : ""} aria-label="上へ"><i class="bx bx-chevron-up"></i></button>
        <button type="button" class="chapter-move-down" ${i === materialChapters.length - 1 ? "disabled" : ""} aria-label="下へ"><i class="bx bx-chevron-down"></i></button>
        <button type="button" class="chapter-edit" aria-label="編集"><i class="bx bx-pencil"></i></button>
        <button type="button" class="chapter-delete" aria-label="削除"><i class="bx bx-trash"></i></button>
      </div>`;
    })
    .join("");
}

els.materialChaptersCloseBtn.addEventListener("click", () => els.materialChaptersModal.close());

els.addChapterForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.actionError.textContent = "";
  const name = els.newChapterName.value.trim();
  if (!name) return;
  try {
    await apiFetch(`/materials/${currentMaterialId}/chapters`, {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    els.newChapterName.value = "";
    await loadMaterialChapters();
  } catch (err) {
    showActionError(err);
  }
});

els.chapterList.addEventListener("click", async (e) => {
  const editBtn = e.target.closest(".chapter-edit");
  if (editBtn) {
    editingChapterId = Number(editBtn.closest("[data-chapter-id]").dataset.chapterId);
    renderMaterialChapterList();
    return;
  }

  const deleteBtn = e.target.closest(".chapter-delete");
  if (deleteBtn) {
    if (!confirm("このチャプターを削除しますか?")) return;
    const id = Number(deleteBtn.closest("[data-chapter-id]").dataset.chapterId);
    try {
      await apiFetch(`/chapters/${id}`, { method: "DELETE" });
      await loadMaterialChapters();
    } catch (err) {
      showActionError(err);
    }
    return;
  }

  if (e.target.closest(".cancel-edit-chapter")) {
    editingChapterId = null;
    renderMaterialChapterList();
    return;
  }

  const moveUp = e.target.closest(".chapter-move-up");
  const moveDown = e.target.closest(".chapter-move-down");
  if (moveUp || moveDown) {
    const id = Number((moveUp || moveDown).closest("[data-chapter-id]").dataset.chapterId);
    const idx = materialChapters.findIndex((c) => c.id === id);
    const swapIdx = moveUp ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= materialChapters.length) return;
    const a = materialChapters[idx];
    const b = materialChapters[swapIdx];
    try {
      await Promise.all([
        apiFetch(`/chapters/${a.id}`, { method: "PUT", body: JSON.stringify({ sort_order: b.sort_order }) }),
        apiFetch(`/chapters/${b.id}`, { method: "PUT", body: JSON.stringify({ sort_order: a.sort_order }) }),
      ]);
      await loadMaterialChapters();
    } catch (err) {
      showActionError(err);
    }
  }
});

els.chapterList.addEventListener("submit", async (e) => {
  const editForm = e.target.closest(".chapter-edit-form");
  if (!editForm) return;
  e.preventDefault();
  els.actionError.textContent = "";
  const id = Number(editForm.dataset.chapterId);
  const name = editForm.querySelector(".edit-chapter-name").value.trim();
  if (!name) return;
  try {
    await apiFetch(`/chapters/${id}`, { method: "PUT", body: JSON.stringify({ name }) });
    editingChapterId = null;
    await loadMaterialChapters();
  } catch (err) {
    showActionError(err);
  }
});

// --- 生徒情報タブ: 教材・提出物進捗(使用教材の登録とチャプター単位の進捗チェック) ---

async function loadStudentMaterials(context = captureStudentContext()) {
  assertStudentContext(context);
  const name = context.name;
  if (!name) {
    studentMaterials = [];
    renderStudentMaterials();
    renderAddStudentMaterialOptions();
    return;
  }
  const result = await apiFetch(`/student-materials?name=${encodeURIComponent(name)}`, {}, context);
  assertStudentContext(context);
  studentMaterials = result;
  renderStudentMaterials();
  renderAddStudentMaterialOptions();
}

function renderAddStudentMaterialOptions() {
  const usedIds = new Set(studentMaterials.map((sm) => sm.material_id));
  const available = materials.filter((material) => !usedIds.has(material.id));
  const groups = [
    ...materialCategories.map((category) => ({ id: category.id, name: category.name })),
    { id: null, name: "未分類" },
  ];
  const options = groups
    .map((group) => {
      const groupMaterials = available.filter(
        (material) => getMaterialCategoryId(material) === group.id
      );
      if (groupMaterials.length === 0) return "";
      return `<optgroup label="${escapeHtml(group.name)}">${groupMaterials
        .map((material) => `<option value="${material.id}">${escapeHtml(material.name)}</option>`)
        .join("")}</optgroup>`;
    })
    .join("");
  els.addStudentMaterialSelect.innerHTML = `<option value="">教材を選択...</option>${options}`;
}

function renderStudentMaterials() {
  if (studentMaterials.length === 0) {
    els.studentMaterialsGrid.innerHTML = `<p class="hint">まだ使用教材が登録されていません。</p>`;
    return;
  }
  els.studentMaterialsGrid.innerHTML = studentMaterials
    .map(
      (sm) => `<div class="material-block" draggable="true" data-student-material-id="${sm.id}">
        <div class="material-block-header">
          <i class="bx bx-menu-alt-left material-drag-handle" aria-hidden="true"></i>
          <h4><i class="bx bx-chevron-down material-chevron"></i> ${escapeHtml(sm.material_name)}</h4>
          <button type="button" class="material-block-remove" aria-label="この教材を外す"><i class="bx bx-x"></i></button>
        </div>
        <ul class="chapter-progress-list">
          ${sm.chapters
            .map(
              (c) => `<li>
                <label>
                  <input type="checkbox" class="chapter-progress-checkbox" data-chapter-id="${c.id}" ${c.completed ? "checked" : ""} />
                  <span${c.completed ? ' class="completed"' : ""}>${escapeHtml(c.name)}</span>
                </label>
              </li>`
            )
            .join("")}
        </ul>
      </div>`
    )
    .join("");
}

els.addStudentMaterialBtn.addEventListener("click", async () => {
  const materialId = Number(els.addStudentMaterialSelect.value);
  const name = els.curriculumName.value.trim();
  if (!materialId || !name) return;
  els.actionError.textContent = "";
  try {
    await apiFetch("/student-materials", {
      method: "POST",
      body: JSON.stringify({ name, material_id: materialId }),
    });
    await loadStudentMaterials();
  } catch (err) {
    showActionError(err);
  }
});

els.studentMaterialsGrid.addEventListener("click", async (e) => {
  const removeBtn = e.target.closest(".material-block-remove");
  if (removeBtn) {
    if (!confirm("この教材を生徒から外しますか?(進捗の記録は保持されます)")) return;
    const id = Number(removeBtn.closest(".material-block").dataset.studentMaterialId);
    try {
      await apiFetch(`/student-materials/${id}`, { method: "DELETE" });
      await loadStudentMaterials();
    } catch (err) {
      showActionError(err);
    }
    return;
  }

  // 教材名(サブヘッダー)をタップすると、チャプター一覧の折りたたみを切り替える。
  if (e.target.closest(".material-block-header")) {
    e.target.closest(".material-block")?.classList.toggle("collapsed");
  }
});

els.studentMaterialsGrid.addEventListener("change", async (e) => {
  const checkbox = e.target.closest(".chapter-progress-checkbox");
  if (!checkbox) return;
  const chapterId = Number(checkbox.dataset.chapterId);
  const completed = checkbox.checked;
  checkbox.parentElement.querySelector("span")?.classList.toggle("completed", completed);
  const name = els.curriculumName.value.trim();
  try {
    await apiFetch(`/chapter-progress/${chapterId}`, {
      method: "PUT",
      body: JSON.stringify({ name, completed }),
    });
  } catch (err) {
    showActionError(err);
  }
});

// 使用教材(サブヘッダー)の並べ替え。PCはネイティブドラッグ&ドロップ、
// タッチ端末はタップアンドホールド(長押し)で開始する。
async function persistStudentMaterialsOrder() {
  const ids = [...els.studentMaterialsGrid.querySelectorAll(".material-block")].map((el) =>
    Number(el.dataset.studentMaterialId)
  );
  const name = els.curriculumName.value.trim();
  try {
    await apiFetch("/student-materials/reorder", {
      method: "PUT",
      body: JSON.stringify({ name, order: ids }),
    });
    studentMaterials.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  } catch (err) {
    showActionError(err);
  }
}

function reorderBlockAt(draggingId, clientX, clientY) {
  const target = document.elementFromPoint(clientX, clientY)?.closest(".material-block");
  const dragging = els.studentMaterialsGrid.querySelector(
    `[data-student-material-id="${draggingId}"]`
  );
  if (!target || !dragging || target === dragging) return;
  const rect = target.getBoundingClientRect();
  const after = clientY - rect.top > rect.height / 2;
  target.parentNode.insertBefore(dragging, after ? target.nextSibling : target);
}

let draggingStudentMaterialId = null;

els.studentMaterialsGrid.addEventListener("dragstart", (e) => {
  const block = e.target.closest(".material-block");
  if (!block) return;
  draggingStudentMaterialId = block.dataset.studentMaterialId;
  e.dataTransfer.effectAllowed = "move";
  block.classList.add("dragging");
});

els.studentMaterialsGrid.addEventListener("dragover", (e) => {
  if (!draggingStudentMaterialId) return;
  e.preventDefault();
  reorderBlockAt(draggingStudentMaterialId, e.clientX, e.clientY);
});

els.studentMaterialsGrid.addEventListener("dragend", async (e) => {
  const block = e.target.closest(".material-block");
  block?.classList.remove("dragging");
  if (draggingStudentMaterialId) {
    draggingStudentMaterialId = null;
    await persistStudentMaterialsOrder();
  }
});

els.studentMaterialsGrid.addEventListener(
  "touchstart",
  (e) => {
    const header = e.target.closest(".material-block-header");
    if (!header || e.target.closest(".material-block-remove")) return;
    const block = header.closest(".material-block");
    const touch = e.touches[0];
    touchDragState = {
      id: block.dataset.studentMaterialId,
      startX: touch.clientX,
      startY: touch.clientY,
      dragging: false,
      timer: setTimeout(() => {
        if (!touchDragState) return;
        touchDragState.dragging = true;
        block.classList.add("dragging");
        if (navigator.vibrate) navigator.vibrate(15);
      }, 450),
    };
  },
  { passive: true }
);

els.studentMaterialsGrid.addEventListener(
  "touchmove",
  (e) => {
    if (!touchDragState) return;
    const touch = e.touches[0];
    if (!touchDragState.dragging) {
      if (
        Math.abs(touch.clientX - touchDragState.startX) > 10 ||
        Math.abs(touch.clientY - touchDragState.startY) > 10
      ) {
        clearTimeout(touchDragState.timer);
        touchDragState = null;
      }
      return;
    }
    e.preventDefault();
    reorderBlockAt(touchDragState.id, touch.clientX, touch.clientY);
  },
  { passive: false }
);

els.studentMaterialsGrid.addEventListener("touchend", async () => {
  if (!touchDragState) return;
  clearTimeout(touchDragState.timer);
  const state = touchDragState;
  touchDragState = null;
  if (state.dragging) {
    document
      .querySelector(`[data-student-material-id="${state.id}"]`)
      ?.classList.remove("dragging");
    await persistStudentMaterialsOrder();
  }
});

function periodFor(start, calendarId, options = {}) {
  const id = calendarId === "primary" ? periodPrimaryCalendarId || calendarId : calendarId;
  return lessonPeriodDisplay(start, id, periods, periodProfiles, options);
}

function formatTimeOrPeriod(iso, timeZone, calendarId) {
  return lessonPeriodText(periodFor(iso, calendarId, { legacyTimeZone: timeZone }));
}

function formatCurriculumDate(iso, calendarId) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const weekday = WEEKDAY_LABELS[d.getDay()];
  return [`${mm}/${dd} (${weekday})`, formatTimeOrPeriod(iso, undefined, calendarId)].filter(Boolean).join("\n");
}

function refreshPeriodLabels() {
  // Leave surrounding rows, pending drafts, selections, and API activity intact.
  document.querySelectorAll("[data-lesson-period]").forEach(node => {
    const { lessonPeriod: view, periodStart: start, periodCalendar: calendarId } = node.dataset;
    if (view === "list") {
      const display = periodFor(start, calendarId, { legacyMode: "legacy-list" });
      node.querySelector("span").textContent = display.primary;
      const small = node.querySelector("small");
      small.textContent = display.secondary;
      small.hidden = !display.secondary;
    } else if (view === "curriculum") {
      node.textContent = formatCurriculumDate(start, calendarId);
    } else if (view === "month") {
      node.textContent = lessonPeriodText(periodFor(start, calendarId, { legacyMode: "time" }));
    } else {
      node.textContent = formatTimeOrPeriod(start, "Asia/Tokyo", calendarId);
    }
  });
}

// --- 年度(academic_years)・学期(terms)。年度を親、学期を子とした階層で管理する ---
// デバイス間で共有し、学期を複数選択して予定を絞り込む。

async function loadYears() {
  years = await apiFetch("/years");
}

async function loadTerms() {
  terms = await apiFetch("/terms");
  const validIds = new Set(terms.map((term) => term.id));
  selectedTermIds = new Set([...selectedTermIds].filter((id) => validIds.has(id)));
}

function renderYearGroups() {
  if (years.length === 0) {
    els.yearGroups.innerHTML = `<p class="hint">まだ年度が登録されていません。下のフォームから追加してください。</p>`;
    return;
  }
  els.yearGroups.innerHTML = years
    .map((y) => {
      const yearTerms = terms.filter((t) => t.year_id === y.id);
      const termsHtml = yearTerms.length
        ? yearTerms.map((t) => renderTermRow(t)).join("")
        : `<p class="hint">この年度にはまだ学期がありません。</p>`;
      const headerHtml =
        editingYearId === y.id
          ? `<form class="year-edit-form" data-year-id="${y.id}">
              <input type="text" class="edit-year-label" value="${escapeHtml(y.label)}" required />
              <div class="edit-actions">
                <button type="submit" class="btn-primary" aria-label="保存"><i class="bx bx-check"></i></button>
                <button type="button" class="cancel-edit-year" aria-label="キャンセル"><i class="bx bx-x"></i></button>
              </div>
            </form>`
          : `<div class="year-group-header">
              <h3>${escapeHtml(y.label)}</h3>
              <div class="year-actions">
                <button type="button" class="year-edit" data-id="${y.id}" aria-label="編集"><i class="bx bx-pencil"></i></button>
                <button type="button" class="year-delete" data-id="${y.id}" aria-label="削除"><i class="bx bx-trash"></i></button>
              </div>
            </div>`;
      return `<div class="year-group">
        ${headerHtml}
        <div class="term-items">${termsHtml}</div>
        <details class="add-term-details"${yearTerms.length ? "" : " open"}>
          <summary><i class="bx bx-plus"></i> ${escapeHtml(y.label)}に学期を追加</summary>
          <form class="add-term-form" data-year-id="${y.id}">
            <label class="settings-field">学期名
              <input type="text" class="new-term-label" placeholder="例: 冬期" required />
            </label>
            <div class="term-dates">
              <label class="settings-field">開始日<input type="date" class="new-term-start" required /></label>
              <span aria-hidden="true">〜</span>
              <label class="settings-field">終了日<input type="date" class="new-term-end" required /></label>
            </div>
            <button type="submit" class="btn-add settings-add-btn" aria-label="学期を追加"><i class="bx bx-plus"></i><span>追加</span></button>
          </form>
        </details>
      </div>`;
    })
    .join("");
}

function renderTermRow(t) {
  const checked = selectedTermIds.has(t.id) ? "checked" : "";
  if (editingTermId === t.id) {
    return `<form class="term-edit-form" data-term-id="${t.id}">
      <input type="text" class="edit-term-label" value="${escapeHtml(t.label)}" required />
      <div class="term-dates">
        <input type="date" class="edit-term-start" value="${t.start_date}" required />
        <span>〜</span>
        <input type="date" class="edit-term-end" value="${t.end_date}" required />
      </div>
      <div class="edit-actions">
        <button type="submit" class="btn-primary" aria-label="保存"><i class="bx bx-check"></i></button>
        <button type="button" class="cancel-edit-term" aria-label="キャンセル"><i class="bx bx-x"></i></button>
      </div>
    </form>`;
  }
  const today = formatDateOnly(new Date());
  const status = today < t.start_date ? "これから" : today > t.end_date ? "終了" : "期間中";
  return `<div class="term-item">
    <label class="term-select" title="チェックした学期の予定を表示します">
      <input type="checkbox" class="term-checkbox" value="${t.id}" ${checked} aria-label="${escapeHtml(t.label)}を表示対象にする" />
      <span class="term-item-label">${escapeHtml(t.label)}</span>
      <span class="term-status term-status-${status === "期間中" ? "now" : status === "終了" ? "past" : "future"}">${status}</span>
    </label>
    <span class="term-item-dates">${t.start_date.replaceAll("-", "/")} 〜 ${t.end_date.replaceAll("-", "/")}</span>
    <label class="term-plan-setting" title="授業予定・宿題・授業メモを予定IDではなく学期内の第N回に保存します。冬期以降の学期は標準で回数別です"><input type="checkbox" class="term-plan-mode" value="${t.id}" ${termUsesNumberedPlans(t,termPlanModes)?"checked":""}> 回数別の授業予定</label>
    <button type="button" class="term-edit" data-id="${t.id}" aria-label="編集"><i class="bx bx-pencil"></i></button>
    <button type="button" class="term-delete" data-id="${t.id}" aria-label="削除"><i class="bx bx-trash"></i></button>
  </div>`;
}

els.addYearForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.actionError.textContent = "";
  const label = els.newYearLabel.value.trim();
  if (!label) return;
  try {
    await apiFetch("/years", { method: "POST", body: JSON.stringify({ label }) });
    els.newYearLabel.value = "";
    await loadYears();
    renderYearGroups();
  } catch (err) {
    showActionError(err);
  }
});

els.yearGroups.addEventListener("change", async (e) => {
  const mode=e.target.closest('.term-plan-mode');
  if(mode){
    const checked=mode.checked;
    mode.disabled=true;
    try{
      const settings=await apiFetch('/settings',{method:'PUT',body:JSON.stringify({term_plan_mode:{id:Number(mode.value),enabled:checked}})});
      termPlanModes={...termPlanModes,[mode.value]:settings.term_plan_modes?.[mode.value]??checked};
    }catch(error){mode.checked=!checked;showActionError(error);return;}
    finally{mode.disabled=false;}
    const context=captureStudentContext();
    await Promise.allSettled([loadRecordTable(), loadCurriculumEvents(context)]);
    return;
  }
  const checkbox = e.target.closest(".term-checkbox");
  if (!checkbox) return;
  const id = Number(checkbox.value);
  if (checkbox.checked) {
    selectedTermIds.add(id);
  } else {
    selectedTermIds.delete(id);
  }
  clearStudentDetails();
  renderCurriculumNameSuggestions();
  setStudentBusy(true);
  const generation = studentGeneration;
  try {
    await saveSelectedTerms();
    await loadCalendarEvents();
    await loadRecordTable();
  } catch (err) {
    if (generation === studentGeneration) setStudentBusy(false);
    showActionError(err);
  }
});

els.yearGroups.addEventListener("click", async (e) => {
  const deleteTermBtn = e.target.closest(".term-delete");
  if (deleteTermBtn) {
    if (!confirm("この学期を削除しますか?")) return;
    try {
      await apiFetch(`/terms/${deleteTermBtn.dataset.id}`, { method: "DELETE" });
      selectedTermIds.delete(Number(deleteTermBtn.dataset.id));
      await loadTerms();
      renderYearGroups();
      await saveSelectedTerms();
      await loadCalendarEvents();
      await loadRecordTable();
    } catch (err) {
      showActionError(err);
    }
    return;
  }

  const deleteYearBtn = e.target.closest(".year-delete");
  if (deleteYearBtn) {
    if (!confirm("この年度を削除しますか?(登録されている学期もすべて削除されます)")) return;
    try {
      await apiFetch(`/years/${deleteYearBtn.dataset.id}`, { method: "DELETE" });
      await loadYears();
      await loadTerms();
      renderYearGroups();
      await saveSelectedTerms();
      await loadCalendarEvents();
      await loadRecordTable();
    } catch (err) {
      showActionError(err);
    }
    return;
  }

  const editYearBtn = e.target.closest(".year-edit");
  if (editYearBtn) {
    editingYearId = Number(editYearBtn.dataset.id);
    renderYearGroups();
    return;
  }

  const editTermBtn = e.target.closest(".term-edit");
  if (editTermBtn) {
    editingTermId = Number(editTermBtn.dataset.id);
    renderYearGroups();
    return;
  }

  if (e.target.closest(".cancel-edit-year")) {
    editingYearId = null;
    renderYearGroups();
    return;
  }

  if (e.target.closest(".cancel-edit-term")) {
    editingTermId = null;
    renderYearGroups();
  }
});

els.yearGroups.addEventListener("submit", async (e) => {
  const addForm = e.target.closest(".add-term-form");
  if (addForm) {
    e.preventDefault();
    els.actionError.textContent = "";
    const yearId = Number(addForm.dataset.yearId);
    const label = addForm.querySelector(".new-term-label").value.trim();
    const startDate = addForm.querySelector(".new-term-start").value;
    const endDate = addForm.querySelector(".new-term-end").value;
    if (!label || !startDate || !endDate) return;
    try {
      await apiFetch("/terms", {
        method: "POST",
        body: JSON.stringify({ year_id: yearId, label, start_date: startDate, end_date: endDate }),
      });
      await loadTerms();
      renderYearGroups();
    } catch (err) {
      showActionError(err);
    }
    return;
  }

  const yearEditForm = e.target.closest(".year-edit-form");
  if (yearEditForm) {
    e.preventDefault();
    els.actionError.textContent = "";
    const yearId = Number(yearEditForm.dataset.yearId);
    const label = yearEditForm.querySelector(".edit-year-label").value.trim();
    if (!label) return;
    try {
      await apiFetch(`/years/${yearId}`, { method: "PUT", body: JSON.stringify({ label }) });
      editingYearId = null;
      await loadYears();
      renderYearGroups();
    } catch (err) {
      showActionError(err);
    }
    return;
  }

  const termEditForm = e.target.closest(".term-edit-form");
  if (termEditForm) {
    e.preventDefault();
    els.actionError.textContent = "";
    const termId = Number(termEditForm.dataset.termId);
    const label = termEditForm.querySelector(".edit-term-label").value.trim();
    const startDate = termEditForm.querySelector(".edit-term-start").value;
    const endDate = termEditForm.querySelector(".edit-term-end").value;
    if (!label || !startDate || !endDate) return;
    try {
      await apiFetch(`/terms/${termId}`, {
        method: "PUT",
        body: JSON.stringify({ label, start_date: startDate, end_date: endDate }),
      });
      editingTermId = null;
      await loadTerms();
      renderYearGroups();
      await loadCalendarEvents();
      await loadRecordTable();
    } catch (err) {
      showActionError(err);
    }
  }
});

// --- カリキュラム作成 ---
// 名前・年度・学期で絞り込んだGoogleカレンダーの予定を「第N回」として並べ、
// 完了チェックと3種類のメモをcalendar_event_id単位でD1に保存する。

function renderCurriculumYearOptions() {
  els.curriculumYearSelect.innerHTML =
    `<option value="">年度を選択</option>` +
    years.map((y) => `<option value="${y.id}">${escapeHtml(y.label)}</option>`).join("");
}

function renderCurriculumTermOptions(yearId) {
  const filtered = terms.filter((t) => t.year_id === yearId && (!selectedTermIds.size || selectedTermIds.has(t.id)));
  els.curriculumTermSelect.innerHTML =
    `<option value="">学期を選択</option>` +
    filtered.map((t) => `<option value="${t.id}">${escapeHtml(t.label)}</option>`).join("");
}

els.curriculumYearSelect.addEventListener("change", () => {
  renderCurriculumTermOptions(Number(els.curriculumYearSelect.value) || null);
});

function saveCurriculumState() {
  localStorage.setItem(
    CURRICULUM_STATE_KEY,
    JSON.stringify({
      name: els.curriculumName.value,
      yearId: els.curriculumYearSelect.value,
      termId: els.curriculumTermSelect.value,
      group: studentGroup,
    })
  );
}

function readCurriculumState(){try{return JSON.parse(localStorage.getItem(CURRICULUM_STATE_KEY)||'null');}catch{return null;}}
function restoreCurriculumState(saved=readCurriculumState()) {
  if (!saved) return;
  els.curriculumName.value = saved.name || "";
  studentGroup = saved.group || "";
  if (saved.yearId) {
    els.curriculumYearSelect.value = saved.yearId;
    renderCurriculumTermOptions(Number(saved.yearId));
    if (saved.termId) els.curriculumTermSelect.value = saved.termId;
  }
}

// 生徒(name)ごとの印刷名前(検索名とは別に、印刷時だけ自由な表記(例: 田﨑くん)を使える)。
function invalidateStudentPref() {
  prefRequest++;
  loadedPrefName = "";
  els.curriculumPrintNameInput.value = "";
  els.curriculumPrintNameInput.disabled = true;
  document.querySelector("#student-memo-editor").dataset.studentName = "";
  renderStudentMemos();
}

async function loadStudentPref(context = captureStudentContext()) {
  assertStudentContext(context);
  invalidateStudentPref();
  const request = prefRequest;
  const name = els.curriculumName.value.trim();
  if (!name) return;
  const pref = await studentMemos.load(name, { refresh: true });
  assertStudentContext(context);
  if (request !== prefRequest || name !== els.curriculumName.value.trim()) return;
  els.curriculumPrintNameInput.value = pref?.print_name || "";
  document.querySelector("#student-memo-editor").dataset.studentName = name;
  loadedPrefName = name;
  renderStudentMemos();
  els.curriculumPrintNameInput.disabled = navigatingStudent || selectingStudent;
}

function saveStudentPref(name, patch, { reportError = true } = {}) {
  const context = captureStudentContext();
  const previous = studentPrefSaves.get(name) || Promise.resolve();
  const save = previous.catch(() => {}).then(() => apiFetch("/student-prefs", {
    method: "PUT", body: JSON.stringify({ name, ...patch }),
  }, null));
  studentPrefSaves.set(name, save);
  const cleanup = () => { if (studentPrefSaves.get(name) === save) studentPrefSaves.delete(name); };
  save.then(cleanup, cleanup);
  // Only the originating screen reports standalone save errors. A refresh awaiting
  // the same write reports its failure under the newer generation instead.
  save.catch((err) => { if (reportError && isCurrentStudentContext(context)) showActionError(err); });
  return save;
}

els.curriculumPrintNameInput.addEventListener("change", async () => {
  const name = els.curriculumName.value.trim();
  if (!name || loadedPrefName !== name || navigatingStudent || selectingStudent) {
    showActionError(new Error("生徒情報の取得が完了してから編集してください"));
    return;
  }
  await saveStudentPref(name, { print_name: els.curriculumPrintNameInput.value.trim() || null }).catch(() => {});
});

// ページ上部の検索バーに、現在絞り込み中の名前・年度・学期を表示する。
function renderCurriculumSearchSummary() {
  const name = els.curriculumName.value.trim();
  if (!name) {
    els.curriculumSearchSummary.textContent = "横にスライドして生徒・授業を選択してください。";
    return;
  }
  const label = studentChoices.find((item) => item.name === name)?.label || name;
  const yearLabel = els.curriculumYearSelect.selectedOptions[0]?.textContent || "";
  const termLabel = els.curriculumTermSelect.selectedOptions[0]?.textContent || "";
  els.curriculumSearchSummary.textContent = [label, yearLabel, termLabel].filter(Boolean).join("　/　");
}

els.openCurriculumSearchModalBtn.addEventListener("click", () => {
  els.curriculumPrintNameInput.disabled = !els.curriculumName.value || loadedPrefName !== els.curriculumName.value.trim() || navigatingStudent || selectingStudent;
  const choice = studentChoices.find((item) => item.name === els.curriculumName.value && item.group === studentGroup);
  const kindSelect = document.querySelector("#student-lesson-kind");
  const automaticGroup = choice && isGroupLessonTitle(choice.name);
  kindSelect.disabled = !choice?.group.startsWith("代官山") || automaticGroup;
  kindSelect.value = automaticGroup ? "group" : studentKinds[choice?.kindKey] || "";
  kindSelect.dataset.kindKey = choice?.kindKey || "";
  els.curriculumSearchModal.showModal();
});

document.querySelector("#student-lesson-kind").addEventListener("change", (event) => {
  const key = event.target.dataset.kindKey;
  if (!key) return;
  studentKinds[key] = event.target.value;
  localStorage.setItem("works_student_kinds", JSON.stringify(studentKinds));
  studentGroup = "";
  renderCurriculumNameSuggestions();
  saveCurriculumState();
});

els.curriculumSearchModalCloseBtn.addEventListener("click", () => els.curriculumSearchModal.close());

// --- 設定: 代官山の集団授業として扱う文字列(タグ入力) ---
const groupKeywordEditor = document.querySelector("#group-keyword-editor");
function renderGroupKeywordTags() {
  if (!groupKeywordEditor) return;
  groupKeywordEditor.querySelector("[data-keyword-list]").innerHTML = groupLessonKeywords
    .map((keyword) => `<li class="keyword-tag"><span>${escapeHtml(keyword)}</span><button type="button" data-remove-keyword="${escapeHtml(keyword)}" aria-label="${escapeHtml(keyword)}を削除"><i class="bx bx-x"></i></button></li>`)
    .join("");
}
// 保存は1件ずつ順番に行い、保存中の追加・削除は最後の状態を続けて保存する(応答の前後で編集が消えないようにする)。
let groupKeywordSaving = false;
let groupKeywordSaved = null;
async function saveGroupKeywords(next) {
  const status = groupKeywordEditor.querySelector("[role=status]");
  if (groupKeywordSaved === null) groupKeywordSaved = [...groupLessonKeywords];
  groupLessonKeywords = next;
  renderGroupKeywordTags();
  studentGroup = "";
  renderCurriculumNameSuggestions();
  if (groupKeywordSaving) return;
  groupKeywordSaving = true;
  status.textContent = "保存中…";
  try {
    while (JSON.stringify(groupLessonKeywords) !== JSON.stringify(groupKeywordSaved)) {
      const sending = [...groupLessonKeywords];
      await apiFetch("/settings", { method: "PUT", body: JSON.stringify({ group_lesson_keywords: sending }) }, null);
      groupKeywordSaved = sending;
    }
    status.textContent = "保存しました";
  } catch (err) {
    // 失敗したら最後に保存できた状態に戻す。
    groupLessonKeywords = [...groupKeywordSaved];
    status.textContent = "";
    showActionError(err);
    renderGroupKeywordTags();
    studentGroup = "";
    renderCurriculumNameSuggestions();
  } finally {
    groupKeywordSaving = false;
  }
}
function addGroupKeywords(raw) {
  const additions = String(raw || "").split(/[,、，\n]/).map((item) => item.trim()).filter(Boolean);
  const next = [...groupLessonKeywords];
  additions.forEach((item) => { if (item.length <= 40 && !next.includes(item)) next.push(item); });
  if (next.length !== groupLessonKeywords.length) void saveGroupKeywords(next.slice(0, 50));
}
groupKeywordEditor?.addEventListener("click", (event) => {
  const remove = event.target.closest("[data-remove-keyword]");
  if (remove) void saveGroupKeywords(groupLessonKeywords.filter((item) => item !== remove.dataset.removeKeyword));
  else if (event.target.closest("[data-keyword-list]") || event.target === groupKeywordEditor.querySelector(".keyword-input-box")) groupKeywordEditor.querySelector("input").focus();
});
groupKeywordEditor?.querySelector("input").addEventListener("keydown", (event) => {
  const input = event.target;
  if (event.isComposing) return;
  if (event.key === "Enter" || event.key === "," || event.key === "、") {
    event.preventDefault();
    addGroupKeywords(input.value);
    input.value = "";
  } else if (event.key === "Backspace" && !input.value && groupLessonKeywords.length) {
    void saveGroupKeywords(groupLessonKeywords.slice(0, -1));
  }
});
groupKeywordEditor?.querySelector("input").addEventListener("blur", (event) => {
  if (!event.target.value.trim()) return;
  addGroupKeywords(event.target.value);
  event.target.value = "";
});

// A/M codes and the configured keywords (設定 › カレンダー) identify group classes.
const DEFAULT_GROUP_LESSON_KEYWORDS = ["集団", "グループ"];
let groupLessonKeywords = [...DEFAULT_GROUP_LESSON_KEYWORDS];
function isGroupLessonTitle(title) {
  const name = selectionTitleWithoutAnnotation(title).normalize("NFKC");
  const compact = (text) => String(text || "").normalize("NFKC").replace(/\s+/g, "");
  const keywords = typeof groupLessonKeywords === "undefined" ? ["集団", "グループ"] : groupLessonKeywords;
  return /[AM]/.test(name) || keywords.some((keyword) => keyword && compact(title).includes(compact(keyword)))
    || /^(?:中堅大英語|英語中堅大|高1長文読解)$/.test(name.replace(/\s/g, ""));
}

function selectionTitleWithoutAnnotation(title) {
  return String(title || "").split(/[（(【\[/／]/, 1)[0].trim();
}

function curriculumSelectionName(title) {
  const text = String(title || "").trim();
  if (isGroupLessonTitle(text)) return text;
  return essayLessonName(text) || selectionTitleWithoutAnnotation(text);
}

// Administrative and circle-marked slots remain in schedules, not student choices.
function isNonLessonSelectionTitle(title) {
  if (String(title || "").includes("○")) return true;
  const name = normalizeCurriculumText(selectionTitleWithoutAnnotation(title));
  return /会議|教科会|打ち?合[わ]?せ|ミーティング|WT\s*作成/i.test(name);
}

function isStudentSelectionEvent(event) {
  return !isExcludedScheduleEvent(event) && !isNonLessonSelectionTitle(event.summary);
}

function clearStudentDetails() {
  studentChart?.reset();
  studentTodos.reset();
  studentGeneration++;
  invalidateStudentPref();
  showProfileSharedMemo();
  document.querySelectorAll("[data-page-tab-panel=curriculum] .collapsible-section").forEach((section) => { section.inert = true; });
  els.curriculumTbody.innerHTML = "";
  updateCurriculumProgressSummary();
  goals = [];
  candidateSchools = [];
  studentMaterials = [];
  renderGoalColumns();
  renderSchoolsSummary();
  renderStudentMaterials();
  renderAddStudentMaterialOptions();
}

function curriculumGroupForCalendar(name, calendarId) {
  const calendar = calendarColors.get(calendarId)?.name || "";
  const kind = studentKinds[JSON.stringify([calendarId, name])];
  return /TOMAS/i.test(calendar) ? "TOMAS" :
    /代官山/.test(calendar) ? ((isGroupLessonTitle(name) || kind === "group" || (!kind && /集団|グループ/.test(calendar))) ? "代官山 · 集団" : "代官山 · 個別") :
    calendar || "その他";
}

function renderCurriculumNameSuggestions() {
  const previous = studentChoices.find((item) => item.name === els.curriculumName.value && item.group === studentGroup);
  const previousCalendarIds = (previous?.calendarIds || []).filter((id) => selectedCalendarIds.has(id));
  const choices = new Map();
  const selectionEvents = rawEvents.filter((ev) => selectedCalendarIds.has(ev._calendarId) && isWithinSelectedTerms(ev)).filter(isStudentSelectionEvent);
  selectionEvents.forEach((ev) => {
    const name = curriculumSelectionName(ev.summary);
    if (!name) return;
    const registered = studentDirectory.filter((student) =>
      (student.calendar_tag || student.name || "").trim() === name);
    const label = registered.length === 1 ? registered[0].name : name;
    const kindKey = JSON.stringify([ev._calendarId, name]);
    const group = curriculumGroupForCalendar(name, ev._calendarId);
    const key = JSON.stringify([group, name]);
    const calendarIds = choices.get(key)?.calendarIds || [];
    if (!calendarIds.includes(ev._calendarId)) calendarIds.push(ev._calendarId);
    choices.set(key, { name, label, group, kindKey, calendarIds });
  });
  // A source calendar can be outside the loaded schedule period, even when
  // another calendar already rebuilt the same name/group choice.
  if (previous && !isNonLessonSelectionTitle(previous.name)) {
    const rebuilt = choices.get(JSON.stringify([previous.group, previous.name]));
    const sourceTermIsSelected = previous.sourceTermId && (!selectedTermIds.size || selectedTermIds.has(previous.sourceTermId));
    if (rebuilt) {
      rebuilt.calendarIds = [...new Set([...rebuilt.calendarIds, ...previousCalendarIds])];
      if (sourceTermIsSelected) rebuilt.sourceTermId = previous.sourceTermId;
    } else if (sourceTermIsSelected && previousCalendarIds.length) {
      // A record in the selected term is also evidence of a current lesson.
      choices.set("source-current", { ...previous, calendarIds: previousCalendarIds });
    }
  }
  // Restored legacy token selections remain accessible without migrating their keys.
  const current = els.curriculumName.value;
  if (current && !isNonLessonSelectionTitle(current) && ![...choices.values()].some((item) => item.name === current)) {
    const matchingEvents = selectionEvents.filter((ev) => eventMatchesCurriculumName(ev, current));
    const matchingChoices = [...choices.values()].filter((item) => matchingEvents.some((ev) =>
      item.name === curriculumSelectionName(ev.summary) && item.calendarIds.includes(ev._calendarId)));
    const group = matchingChoices.find((item) => item.group === studentGroup)?.group || matchingChoices[0]?.group;
    const calendarIds = [...new Set(matchingChoices.filter((item) => item.group === group).flatMap((item) => item.calendarIds))];
    if (group && calendarIds.length) choices.set("current", { name: current, label: current, group, calendarIds });
  }
  studentChoices = [...choices.values()].sort((a, b) => a.label.localeCompare(b.label, "ja", { numeric: true }) || a.name.localeCompare(b.name, "ja"));
  const selected = studentChoices.find((item) => item.name === current && item.group === studentGroup)
    || studentChoices.find((item) => item.name === current);
  if (current && !selected) {
    els.curriculumName.value = "";
    clearStudentDetails();
    setStudentBusy(false);
    saveCurriculumState();
  }
  if (selected) studentGroup = selected.group;
  renderCurriculumSearchSummary();
  renderStudentSelector();
}

const STUDENT_GROUP_ORDER = ["代官山 · 個別", "代官山 · 集団", "TOMAS", "淑徳与野"];
function studentGroupOrder(group) {
  const index = STUDENT_GROUP_ORDER.indexOf(group);
  return index < 0 ? STUDENT_GROUP_ORDER.length : index;
}
function studentGroupColor(group) {
  const calendarIds = studentChoices.filter((item) => item.group === group).flatMap((item) => item.calendarIds);
  return calendarIds.map((id) => calendarColors.get(id)?.raw).find((color) => /^#[0-9a-f]{6}$/i.test(color || "")) || "#64748b";
}

function renderStudentSelector() {
  const groups = [...new Set(studentChoices.map((item) => item.group))].sort((a, b) => studentGroupOrder(a) - studentGroupOrder(b) || a.localeCompare(b, "ja"));
  if (!groups.includes(studentGroup)) studentGroup = groups[0] || "";
  els.studentGroups.innerHTML = groups.map((group) => `<button type="button" data-student-group="${escapeHtml(group)}" style="--student-color:${studentGroupColor(group)}" aria-label="${escapeHtml(group)}" aria-pressed="${group === studentGroup}">${escapeHtml(group.replace("代官山 · ", ""))}<span class="student-group-count" aria-hidden="true">${studentChoices.filter((item) => item.group === group).length}</span></button>`).join("");
  els.studentSelector.style.setProperty("--student-color", studentGroupColor(studentGroup));
  els.studentSelector.innerHTML = studentChoices.map((item, index) => ({ ...item, index }))
    .filter((item) => item.group === studentGroup)
    .map((item) => `<button type="button" data-student-index="${item.index}" style="--student-color:${(item.calendarIds || []).map((id) => calendarColors.get(id)?.raw).find((value) => /^#[0-9a-f]{6}$/i.test(value || "")) || studentGroupColor(item.group)}" aria-pressed="${item.name === els.curriculumName.value}">${escapeHtml(item.label)}${item.label !== item.name ? `<small>${escapeHtml(item.name)}</small>` : ""}</button>`).join("") || '<p class="hint">表示できる生徒・授業がありません。設定のカレンダー・期間を確認してください。</p>';
  els.studentSelector.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  // 生徒・カレンダーの上に、年度の切り替えと、その年度の学期チップ(タップで表示オン・オフ)を置く。
  // 表示中の年度: 選んだ年度、なければ選択中の学期のうち最も新しいものの年度、今日を含む学期、最後の年度の順。
  const byStart = (a, b) => String(a.start_date).localeCompare(String(b.start_date));
  const chosenYear = typeof studentPickerYearId === "undefined" ? null : studentPickerYearId;
  const todayKey = formatDateOnly(new Date());
  const yearId = (chosenYear != null && years.some((year) => year.id === chosenYear) ? chosenYear : null)
    ?? terms.filter((term) => selectedTermIds.has(term.id)).sort(byStart).at(-1)?.year_id
    ?? terms.find((term) => todayKey >= term.start_date && todayKey <= term.end_date)?.year_id
    ?? years.at(-1)?.id ?? null;
  const yearSelect = document.querySelector("#student-year-select");
  if (yearSelect) {
    yearSelect.innerHTML = years.map((year) => `<option value="${year.id}">${escapeHtml(year.label)}</option>`).join("");
    yearSelect.value = String(yearId ?? "");
  }
  const yearTerms = terms.filter((term) => term.year_id === yearId).sort(byStart);
  document.querySelector("#student-selector-context").innerHTML = yearTerms.length
    ? yearTerms.map((term) => `<button type="button" class="student-term-chip" data-term-id="${term.id}" aria-pressed="${selectedTermIds.has(term.id)}">${escapeHtml(term.label)}</button>`).join("")
    : `<span class="student-term-empty">学期が未登録です(設定 › 学期)</span>`;
}

let studentPickerYearId = null;

// 学期チップ・年度の変更は、設定の「学期」のチェックと同じく全デバイス共通の選択として保存する。
async function applyStudentTermSelection(nextIds) {
  selectedTermIds = new Set(nextIds);
  renderYearGroups();
  clearStudentDetails();
  renderCurriculumNameSuggestions();
  setStudentBusy(true);
  const generation = studentGeneration;
  try {
    await saveSelectedTerms();
    await loadCalendarEvents();
    await loadRecordTable();
  } catch (err) {
    if (generation === studentGeneration) setStudentBusy(false);
    showActionError(err);
  }
}

document.querySelector("#student-selector-context")?.addEventListener("click", (event) => {
  const chip = event.target.closest("[data-term-id]");
  if (!chip) return;
  const id = Number(chip.dataset.termId);
  const next = new Set(selectedTermIds);
  if (next.has(id)) next.delete(id); else next.add(id);
  void applyStudentTermSelection(next);
});

document.querySelector("#student-year-select")?.addEventListener("change", (event) => {
  const yearId = Number(event.target.value);
  studentPickerYearId = yearId;
  const yearTerms = terms.filter((term) => term.year_id === yearId);
  const keep = yearTerms.filter((term) => selectedTermIds.has(term.id));
  const today = formatDateOnly(new Date());
  const fallback = yearTerms.find((term) => today >= term.start_date && today <= term.end_date)
    || [...yearTerms].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date))).at(-1);
  void applyStudentTermSelection((keep.length ? keep : fallback ? [fallback] : []).map((term) => term.id));
});

// The shared term settings also own the curriculum period, including restored selections.
function alignCurriculumTermWithSettings() {
  const activeTerms = terms.filter((term) => selectedTermIds.has(term.id));
  if (!activeTerms.length) return;
  const choice = studentChoices.find((item) => item.name === els.curriculumName.value && item.group === studentGroup);
  const matchingTerms = choice ? activeTerms.filter((term) => rawEvents.some((ev) => {
    const day = (ev.start?.dateTime || ev.start?.date || "").slice(0, 10);
    return isStudentSelectionEvent(ev) && choice.calendarIds.includes(ev._calendarId)
      && eventMatchesCurriculumName(ev, choice.name) && day >= term.start_date && day <= term.end_date;
  })) : activeTerms;
  const available = matchingTerms.length ? matchingTerms : activeTerms;
  const today = formatDateOnly(new Date());
  const term = available.find((item) => item.id === Number(els.curriculumTermSelect.value))
    || available.find((item) => today >= item.start_date && today <= item.end_date)
    || [...available].sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
  els.curriculumYearSelect.value = String(term.year_id);
  renderCurriculumTermOptions(term.year_id);
  els.curriculumTermSelect.value = String(term.id);
  saveCurriculumState();
}

// Each refresh owns one generation. New navigation supersedes pending work, including
// initialization, settings refreshes, errors and completion/enable callbacks.
function captureStudentContext() {
  return { generation: studentGeneration, name: els.curriculumName.value.trim(), group: studentGroup,
    year: els.curriculumYearSelect.value, term: els.curriculumTermSelect.value,
    selectedTerms: [...selectedTermIds].sort().join(","),
    calendars: [...selectedCalendarIds].sort().join("\n"),
    excludedTitles: JSON.stringify([...excludedTitles].sort()) };
}
function isCurrentStudentContext(context) {
  const current = captureStudentContext();
  return Object.keys(current).every((key) => current[key] === context[key]);
}
function assertStudentContext(context) {
  if (isCurrentStudentContext(context)) return;
  const error = new Error("Superseded student request");
  error.code = "STALE_STUDENT_RESPONSE";
  throw error;
}
function setStudentBusy(busy) {
  navigatingStudent = busy;
  selectingStudent = busy;
  els.studentSelector.setAttribute("aria-busy", String(busy));
}
async function refreshStudentDetails({ closeSettings = false } = {}) {
  alignCurriculumTermWithSettings();
  const pendingSave = studentPrefSaves.get(els.curriculumName.value.trim());
  clearStudentDetails();
  const context = captureStudentContext();
  setStudentBusy(true);
  renderStudentSelector();
  let chartReady = false;
  try {
    await pendingSave;
    assertStudentContext(context);
    for (const load of [loadCurriculumEvents, loadGoals, loadCandidateSchools, loadStudentPref, loadStudentMaterials]) {
      assertStudentContext(context);
      await load(context);
    }
    assertStudentContext(context);
    renderCurriculumSearchSummary();
    renderCurriculumNameSuggestions();
    document.querySelectorAll("[data-page-tab-panel=curriculum] .collapsible-section").forEach((section) => { section.inert = false; });
    if (closeSettings) els.curriculumSearchModal.close();
    resumeCurriculumWinterBinding();
    chartReady = true;
  } catch (err) {
    if (isCurrentStudentContext(context)) {
      clearStudentDetails();
      // The failed current operation remains the UI owner after clearing.
      context.generation = studentGeneration;
      showActionError(err);
    }
  } finally {
    if (context.generation === studentGeneration) {
      setStudentBusy(false);
      renderStudentMemos();
      els.curriculumPrintNameInput.disabled = !context.name || loadedPrefName !== context.name;
      renderStudentSelector();
      if (chartReady && context.name && isCurrentStudentContext(context)) studentChart?.setContext(context);
    }
  }
}

els.studentGroups.addEventListener("click", (event) => {
  studentTodos.leaveFixed();
  const button = event.target.closest("[data-student-group]");
  if (!button) return;
  studentGroup = button.dataset.studentGroup;
  preferredMemoSource = null;
  els.curriculumName.value = "";
  clearStudentDetails();
  setStudentBusy(false);
  saveCurriculumState();
  renderCurriculumSearchSummary();
  renderStudentSelector();
});
els.studentSelector.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-student-index]");
  if (!button) return;
  const item = studentChoices[Number(button.dataset.studentIndex)];
  await goToCurriculum(item.name);
});

els.curriculumFilterForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.actionError.textContent = "";
  saveCurriculumState();
  await refreshStudentDetails({ closeSettings: true });
});

async function loadCurriculumEvents(context = captureStudentContext()) {
  assertStudentContext(context);
  const token = getSessionToken();
  const name = els.curriculumName.value.trim();
  const term = terms.find((t) => t.id === Number(els.curriculumTermSelect.value));
  // 設定で複数の学期(例: 後期と冬期)を選んでいるときは、そのすべての期間の授業を表示する。
  const displayTerms = curriculumDisplayTerms(term);
  if (!token || !name || !displayTerms.length || selectedCalendarIds.size === 0) {
    els.curriculumTbody.innerHTML = "";
    showProfileSharedMemo(undefined, name);
    updateCurriculumProgressSummary();
    return;
  }

  const rangeStart = displayTerms.map((t) => t.start_date).sort()[0];
  const rangeEnd = displayTerms.map((t) => t.end_date).sort().at(-1);
  const [timeMin, timeMax] = recordDateRange(rangeStart, rangeEnd);
  const events = await fetchCalendarEvents(timeMin, timeMax, { withCalendarId: true });
  assertStudentContext(context);
  const choice = studentChoices.find((item) => item.name === name && item.group === studentGroup);

  const matched = events
    .filter((ev) => choice?.calendarIds?.includes(ev._calendarId) && eventMatchesCurriculumName(ev, name)
      && displayTerms.some((t) => eventInTerm(ev, t)))
    .sort((a, b) => {
      const aStart = a.start?.dateTime || a.start?.date || "";
      const bStart = b.start?.dateTime || b.start?.date || "";
      return aStart.localeCompare(bStart);
    });

  await renderCurriculumTable(matched, context, events, displayTerms.filter((t) => termUsesNumberedPlans(t, termPlanModes)), displayTerms);
}

function curriculumDisplayTerms(selectedTerm) {
  const active = terms.filter((t) => selectedTermIds.has(t.id));
  const list = active.length ? active : selectedTerm ? [selectedTerm] : [];
  if (selectedTerm && active.length && !active.some((t) => t.id === selectedTerm.id)) list.push(selectedTerm);
  return [...list].sort((a, b) => a.start_date.localeCompare(b.start_date));
}

function eventInTerm(ev, term) {
  // 学期の開始日0時〜終了日の翌日0時(日本時間)に始まる予定を、その学期の授業とする。
  const lower = Date.parse(`${term.start_date}T00:00:00+09:00`);
  const upper = Date.parse(`${term.end_date}T00:00:00+09:00`) + 86400000;
  const start = Date.parse(ev.start?.dateTime || `${ev.start?.date || ""}T00:00:00+09:00`);
  return Number.isFinite(start) && start >= lower && start < upper;
}

const occurrenceNotes = bindOccurrenceFields(els.curriculumTbody, data =>
  apiFetch('/lesson-history/occurrence-fields', {method:'PUT',body:JSON.stringify(data)}, null),
  async (target, context) => {
    const [record]=await apiFetch('/lesson-records',{method:'POST',body:JSON.stringify({targets:[target]})},null);
    if (!record?.record_read_target||!sameLessonEvent(target,record.record_read_target)||
        !['owner_unassigned','confirmed'].includes(record.attribution_status)) return null;
    const latest=record.occurrence_fields;
    if (latest?.context!==context||!occurrenceMarkup(latest,target,escapeHtml)) return null;
    return latest;
  });
async function renderCurriculumTable(events, context = captureStudentContext(), countEvents = events, term = null, displayTerms = []) {
  const numberedTerms = Array.isArray(term) ? term : term ? [term] : [];
  assertStudentContext(context);
  curriculumBindingContext = null;
  // 回数別の学期(冬期以降)を表示する生徒は、授業記録カードと同じ名前ごとの生徒メモを使う。
  const lessonMemoSource = numberedTerms.length ? { kind: "lesson" } : undefined;
  if (events.length === 0) {
    studentTodos.reset();
    showProfileSharedMemo(lessonMemoSource, context.name);
    els.curriculumTbody.innerHTML = `<tr><td colspan="6">該当する予定がありません</td></tr>`;
    updateCurriculumProgressSummary();
    return;
  }

  const planReadVersion = lessonPlans.version;
  const entries = await readRecordEntries(events,context);
  assertStudentContext(context);
  const entryMap = new Map(entries.map((entry) => [entry.calendar_event_id, entry]));
  const memoCandidates = events.map(event => {
    const target = lessonEventRef(event);
    return { target, record: attributedLessonRecord(entryMap.get(event.id), target) };
  });
  const preferredTarget = preferredMemoSource?.name === context.name && preferredMemoSource.group === context.group
    ? preferredMemoSource.target : null;
  showProfileSharedMemo(lessonMemoSource || profileSharedMemoSource(memoCandidates, preferredTarget), context.name);
  const confirmedStudents = memoCandidates.map(({ record }) => record)
    .filter(record => record.attribution_status === 'confirmed' && record.owner_id).map(record => record.owner_id);
  void studentTodos.showRelated(confirmedStudents);
  const retainedCopies = pendingRecoveryCopies();
  // 回数は学期ごとに数える(学期の期間が重なっても、各行は自分の学期の回数だけを使う)。
  const termPositionsById = new Map(numberedTerms.map((t) => [t.id, termLessonPositions(t,countEvents,[...excludedTitles])]));
  const termSlots = [];
  let previousTermId = null;

  els.curriculumTbody.innerHTML = events
    .map((ev) => {
      // Resolve membership once so an overlap cannot show one term and save another.
      const ownTerm = (displayTerms.length ? displayTerms : numberedTerms).find((t) => eventInTerm(ev, t));
      const term = ownTerm && termPositionsById.has(ownTerm.id) ? ownTerm : null;
      const displayTerm = displayTerms.length > 1 ? ownTerm : null;
      const termHeading = displayTerm && displayTerm.id !== previousTermId
        ? `<tr class="curriculum-term-heading"><th colspan="6" scope="rowgroup">${escapeHtml(displayTerm.label)}</th></tr>` : "";
      if (displayTerm) previousTermId = displayTerm.id;
      const termCountEvents = ownTerm && displayTerms.length > 1 ? countEvents.filter((item) => eventInTerm(item, ownTerm)) : countEvents;
      return termHeading + curriculumRowMarkup(ev, term, termCountEvents, ownTerm);
    })
    .join("");
  function curriculumRowMarkup(ev, term, termCountEvents, ownTerm) {
      const saved = attributedLessonRecord(entryMap.get(ev.id), lessonEventRef(ev));
      const start = ev.start?.dateTime || ev.start?.date || "";
      const count = sameNameLessonCount(ev, termCountEvents, [...excludedTitles]);
      const ref = lessonEventRef(ev), key = lessonEventKey(ref), unassigned = unassignedLessonDisplay(saved, ref);
      const plan = lessonPlans.get(key);
      const retained = recordDrafts.has(key) || plan?.dirty || plan?.pending || plan?.status === 'conflict' ||
        retainedCopies.some(copy => copy.target && lessonEventKey(copy.target) === key);
      const termPositions = term ? termPositionsById.get(term.id) : null;
      const position = termPositions ? termPosition(termPositions,ev) : null;
      // 回数別の学期は、予定単位の紐づけに関係なく4項目すべてを第N回に保存する(紐づけ確認の画面は使わない)。
      if (term && position) {
        const current = position.current;
        const fields = ['confirmation_test','homework','lesson_memo'].map((field) => termFieldSlot(current, field));
        termSlots.push(current, ...fields);
        const labels = {confirmation_test:'確認テスト',homework:'宿題',lesson_memo:'授業メモ'};
        return `<tr data-numbered-progress data-record-ref="${escapeHtml(JSON.stringify(ref))}">
          <td>${current.ordinal}/${position.total}回</td>
          <td data-lesson-period="curriculum" data-period-start="${escapeHtml(start)}" data-period-calendar="${escapeHtml(ev._calendarId || "")}">${escapeHtml(formatCurriculumDate(start, ev._calendarId))}</td>
          <td>${termPlans.markup(current,`第${current.ordinal}回の授業予定`,'',{compact:true})}</td>
          ${fields.map((slot) => `<td>${termPlans.markup(slot,labels[slot.field],'',{compact:true,hideLabel:true})}</td>`).join('')}
        </tr>`;
      }
      const slot = position && canUseTermPlan(saved) ? position.current : null;
      if(slot)termSlots.push(slot);
      const numberedUnassigned = !!term && saved.attribution_status==='owner_unassigned';
      const slotEditor = slot ? termPlans.markup(slot,`第${slot.ordinal}回の授業予定`,numberedUnassigned ? unassigned?.lessonPlan : saved.lesson_plan || '') : '';
      const numberedEditor = numberedUnassigned ? slotEditor || '<small role="status">学期内の予定を再確認してください。</small>' : '';
      const occurrence = occurrenceMarkup(saved.occurrence_fields, ref, escapeHtml, saved.attribution_status === 'confirmed');
      const occurrenceHooks = occurrence ? occurrence.hooks + ` data-occurrence-initial="${escapeHtml(JSON.stringify({
        confirmation_test:saved.occurrence_fields.confirmation_test,homework:saved.occurrence_fields.homework,lesson_memo:saved.occurrence_fields.lesson_memo
      }))}"` : '';
      if (unassigned && (!retained || numberedUnassigned || occurrence)) {
        const label = escapeHtml(ev.summary || '授業');
        // Winter still needs a DOM trigger for verified automatic association. It is not a manual action.
        const quickHook = ownTerm && numberedUnassigned && position && !retained
          ? `<span hidden data-quick-auto data-quick-target="${escapeHtml(JSON.stringify(ref))}" data-quick-term="${escapeHtml(String(ownTerm.id))}"></span>` : '';
        const legacyHooks = numberedUnassigned || occurrence ? '' : ` data-pending-key="${escapeHtml(key)}" data-pending-target="${escapeHtml(JSON.stringify(ref))}" data-pending-context="${escapeHtml(unassigned.pendingContext)}"`;
        return `<tr data-unassigned-progress${legacyHooks}${occurrenceHooks}>
          <td>${position?.current.ordinal ?? count.n}/${position?.total ?? count.m}回${quickHook}</td><td data-lesson-period="curriculum" data-period-start="${escapeHtml(start)}" data-period-calendar="${escapeHtml(ev._calendarId || "")}">${escapeHtml(formatCurriculumDate(start, ev._calendarId))}</td>
          <td>${numberedUnassigned ? numberedEditor : occurrence ? lessonPlanEditor(ref,ev.summary || '授業','pending-record-plan','') : `<textarea data-legacy-pending-plan rows="2" disabled aria-label="${label}の授業予定（未紐付けのため編集不可）">${escapeHtml(unassigned.lessonPlan)}</textarea>`}${occurrence ? `<div class="curriculum-binding-help">${occurrence.status}</div>` : ""}</td>
          ${occurrence ? occurrence.fieldMarkup.map(html=>`<td>${html}</td>`).join('') : ['確認テスト','宿題','授業メモ'].map(field=>`<td><textarea rows="1" disabled aria-label="${label}の${field}（保存先未確認）"></textarea></td>`).join('')}</tr>`;
      }
      if (lessonRecordNeedsReview(saved)) return lessonReviewRow(lessonEventRef(ev),saved,ev.summary || "授業",formatCurriculumDate(start, ev._calendarId), "curriculum",numberedUnassigned)
        .replace('</strong>', `</strong> <small class="semester-candidate-count">${position?.current.ordinal ?? count.n}/${position?.total ?? count.m}回（同名予定・所属未確定）</small>`)
        .replace('</td>',(numberedUnassigned ? numberedEditor : slotEditor)+'</td>');
      lessonPlans.seed(ref, saved.lesson_plan || "", planReadVersion, saved.record_revision,saved.attribution_status,saved.owner_id||null);
      return `<tr data-event-id="${escapeHtml(ev.id)}" data-record-ref="${escapeHtml(JSON.stringify(ref))}" data-record-revision="${saved.record_revision}" data-record-owner="${escapeHtml(saved.owner_id||'')}" data-completed="${saved.completed ? 1 : 0}"${occurrenceHooks}>
        <td>${position?.current.ordinal ?? (term?'—':count.n)}/${position?.total ?? (term?'—':count.m)}回${lessonAttributionNotice(saved)}${occurrence ? occurrence.status : ""}</td>
        <td data-lesson-period="curriculum" data-period-start="${escapeHtml(start)}" data-period-calendar="${escapeHtml(ev._calendarId || "")}">${escapeHtml(formatCurriculumDate(start, ev._calendarId))}</td>
        <td>${slotEditor || (term ? '<small role="status">学期内の予定を再確認してください。</small>' : lessonPlanEditor(ref, ev.summary || "授業", "curriculum-plan",saved.owner_id||""))}</td>
        <td><textarea class="curriculum-test" rows="1" aria-label="確認テスト">${escapeHtml(saved.confirmation_test || "")}</textarea>${occurrence ? `<details><summary>予定単位の入力</summary>${occurrence.fieldMarkup[0]}</details>` : ""}</td>
        <td><textarea class="curriculum-homework" rows="1" aria-label="宿題">${escapeHtml(saved.homework || "")}</textarea>${occurrence ? `<details><summary>予定単位の入力</summary>${occurrence.fieldMarkup[1]}</details>` : ""}</td>
        <td><textarea class="curriculum-memo" rows="1" aria-label="授業メモ">${escapeHtml(saved.lesson_memo || "")}</textarea>${occurrence ? `<details><summary>予定単位の入力</summary>${occurrence.fieldMarkup[2]}</details>` : ""}</td>
      </tr>`;
  }
  restoreRecordDraftRows(els.curriculumTbody);occurrenceNotes.restore();showRetainedRecordDrafts();
  renderLessonPlans();
  updateCurriculumProgressSummary();
  if(termSlots.length)void loadTermSlots(termSlots);
  curriculumBindingContext = context;
  queueMicrotask(resumeCurriculumWinterBinding);
}

// 授業進行の上部に「実施済みの回数・次回」を表示し、次回の行を強調する(表示のみ。保存処理には関与しない)。
function updateCurriculumProgressSummary() {
  if (typeof document === "undefined" || typeof els.curriculumTbody?.querySelectorAll !== "function") return;
  const host = document.querySelector("#curriculum-progress-summary");
  const rows = [...els.curriculumTbody.querySelectorAll("tr[data-event-id], tr[data-unassigned-progress], tr[data-numbered-progress]")];
  rows.forEach((row) => row.classList.remove("is-next-lesson"));
  if (!host) return;
  requestAnimationFrame(resizeCurriculumInputs);
  if (!rows.length) {
    host.hidden = true;
    return;
  }
  const now = Date.now();
  let done = 0;
  let next = null;
  rows.forEach((row) => {
    const start = row.querySelector("[data-period-start]")?.dataset.periodStart;
    const time = start ? new Date(start).getTime() : NaN;
    if (!Number.isFinite(time)) return;
    if (time < now - 3 * 3600000) done += 1;
    else if (!next) next = row;
  });
  if (next) next.classList.add("is-next-lesson");
  const percent = Math.round((done / rows.length) * 100);
  const nextCell = next?.querySelector("[data-period-start]");
  host.hidden = false;
  host.innerHTML = `<div class="curriculum-progress-meter" role="img" aria-label="実施済み ${done} / ${rows.length}回">
      <span style="width:${percent}%"></span>
    </div>
    <p><strong>${done}</strong> / ${rows.length}回 実施${
      nextCell ? `<span class="curriculum-progress-next">次回 ${escapeHtml(nextCell.textContent.trim())}</span>` : ""
    }</p>`;
  scrollCurriculumToNext();
}

// スマホのカード表示(横スクロール)では、次回のカードを最初に見せる。
function scrollCurriculumToNext() {
  const scroller = els.curriculumTbody;
  const next = scroller.querySelector("tr.is-next-lesson");
  if (!next) return requestAnimationFrame(updateCurriculumCarouselNav);
  requestAnimationFrame(() => {
    if (scroller.scrollWidth <= scroller.clientWidth) return updateCurriculumCarouselNav();
    scroller.scrollTo({ left: scroller.scrollLeft + next.getBoundingClientRect().left - scroller.getBoundingClientRect().left - 8, behavior: "auto" });
    updateCurriculumCarouselNav();
  });
}

function curriculumCards() {
  return [...els.curriculumTbody.querySelectorAll("tr:not(.curriculum-term-heading)")].filter((row) => row.getClientRects().length);
}

function currentCurriculumCardIndex(cards) {
  const left = els.curriculumTbody.getBoundingClientRect().left;
  let best = 0;
  let bestDistance = Infinity;
  cards.forEach((card, index) => {
    const distance = Math.abs(card.getBoundingClientRect().left - left);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

function updateCurriculumCarouselNav() {
  const nav = document.querySelector("#curriculum-carousel-nav");
  if (!nav) return;
  const scroller = els.curriculumTbody;
  const cards = curriculumCards();
  const scrollable = scroller.scrollWidth > scroller.clientWidth + 4 && cards.length > 1;
  nav.hidden = !scrollable;
  if (!scrollable) return;
  const index = currentCurriculumCardIndex(cards);
  nav.querySelector("[data-carousel-position]").textContent = `${index + 1} / ${cards.length}`;
  nav.querySelector("[data-carousel-prev]").disabled = index === 0;
  nav.querySelector("[data-carousel-next]").disabled = index === cards.length - 1;
  const nextIndex = cards.findIndex((card) => card.classList.contains("is-next-lesson"));
  const jump = nav.querySelector("[data-carousel-next-lesson]");
  jump.hidden = nextIndex < 0 || nextIndex === index;
}

function moveCurriculumCarousel(step) {
  const cards = curriculumCards();
  if (!cards.length) return;
  const index = typeof step === "number"
    ? Math.min(cards.length - 1, Math.max(0, currentCurriculumCardIndex(cards) + step))
    : Math.max(0, cards.findIndex((card) => card.classList.contains("is-next-lesson")));
  const scroller = els.curriculumTbody;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollTo({ left: scroller.scrollLeft + cards[index].getBoundingClientRect().left - scroller.getBoundingClientRect().left - 8, behavior: reduce ? "auto" : "smooth" });
}


function resizeCurriculumInputs() {
  els.curriculumTbody.querySelectorAll("textarea").forEach(resizeRecordInput);
}

els.curriculumTbody.addEventListener("input",e=>{if(e.target.matches("textarea"))resizeRecordInput(e.target);});
els.curriculumTbody.addEventListener("input",e=>{if(e.target.matches('.curriculum-test,.curriculum-homework,.curriculum-memo')){rememberRecordDraft(e.target.closest('tr[data-event-id]'));showRetainedRecordDrafts();}});
els.curriculumTbody.addEventListener("change",e=>{if(e.target.matches('.linked-lesson-plan,[data-occurrence-field]')||e.target.closest('.owner-memo-editor'))return;const row=e.target.closest('tr[data-event-id]');if(row)saveRecordFields(row);});
document.querySelector("#curriculum-carousel-nav")?.addEventListener("click", (event) => {
  if (event.target.closest("[data-carousel-prev]")) moveCurriculumCarousel(-1);
  else if (event.target.closest("[data-carousel-next]")) moveCurriculumCarousel(1);
  else if (event.target.closest("[data-carousel-next-lesson]")) moveCurriculumCarousel("next");
});
let curriculumScrollFrame = 0;
els.curriculumTbody.addEventListener("scroll", () => {
  cancelAnimationFrame(curriculumScrollFrame);
  curriculumScrollFrame = requestAnimationFrame(updateCurriculumCarouselNav);
}, { passive: true });
// タブ切り替えで表示されたとき(幅0→表示)や画面幅が変わったときに、高さ・カルーセル位置を整える。
let curriculumTbodyWidth = 0;
new ResizeObserver(([entry]) => {
  const width = entry.contentRect.width;
  if (width === curriculumTbodyWidth) return;
  const becameVisible = curriculumTbodyWidth === 0 && width > 0;
  curriculumTbodyWidth = width;
  requestAnimationFrame(() => {
    resizeCurriculumInputs();
    if (becameVisible) scrollCurriculumToNext();
    else updateCurriculumCarouselNav();
  });
}).observe(els.curriculumTbody);

// --- 目標(短期・中期・長期)。名前ごとにD1へ保存し、並べ替えはsort_orderの入れ替えで行う。
// ページ上のカラムでは完了チェックのみ操作でき、追加・編集・削除・並べ替えは目標モーダル(設定モーダルと同じ
// タブ構成)から行う。 ---

function goalsForCategory(category) {
  return goals.filter((g) => g.category === category).sort((a, b) => a.sort_order - b.sort_order);
}

// ページ上のカラム表示(チェックボックスのみ操作可能)
function renderGoalColumns() {
  els.goalLists.forEach((list) => {
    const category = list.dataset.category;
    const items = goalsForCategory(category);
    if (items.length === 0) {
      list.innerHTML = `<li class="hint">まだ目標がありません</li>`;
      return;
    }
    list.innerHTML = items
      .map(
        (g) => `<li class="goal-item${g.completed ? " completed" : ""}" data-goal-id="${g.id}">
          <input type="checkbox" class="goal-checkbox" ${g.completed ? "checked" : ""} />
          <span class="goal-item-text">${escapeHtml(g.text)}</span>
        </li>`
      )
      .join("");
  });
}

// 目標モーダル内の一覧表示(編集・削除・並べ替え)
function renderGoalEditLists() {
  els.goalEditLists.forEach((container) => {
    const category = container.dataset.category;
    const items = goalsForCategory(category);
    if (items.length === 0) {
      container.innerHTML = `<p class="hint">まだ目標がありません</p>`;
      return;
    }
    container.innerHTML = items
      .map((g, i) => {
        if (editingGoalId === g.id) {
          return `<form class="goal-edit-form" data-goal-id="${g.id}">
            <input type="text" class="edit-goal-text" value="${escapeHtml(g.text)}" required />
            <div class="edit-actions">
              <button type="submit" class="btn-primary" aria-label="保存"><i class="bx bx-check"></i></button>
              <button type="button" class="cancel-edit-goal" aria-label="キャンセル"><i class="bx bx-x"></i></button>
            </div>
          </form>`;
        }
        return `<div class="term-item" data-goal-id="${g.id}">
          <span class="term-item-label">${escapeHtml(g.text)}</span>
          <button type="button" class="goal-move-up" ${i === 0 ? "disabled" : ""} aria-label="上へ"><i class="bx bx-chevron-up"></i></button>
          <button type="button" class="goal-move-down" ${i === items.length - 1 ? "disabled" : ""} aria-label="下へ"><i class="bx bx-chevron-down"></i></button>
          <button type="button" class="goal-edit" aria-label="編集"><i class="bx bx-pencil"></i></button>
          <button type="button" class="goal-delete" aria-label="削除"><i class="bx bx-trash"></i></button>
        </div>`;
      })
      .join("");
  });
}

async function loadGoals(context = captureStudentContext()) {
  assertStudentContext(context);
  const name = context.name;
  if (!name) {
    goals = [];
    renderGoalColumns();
    return;
  }
  const result = await apiFetch(`/goals?name=${encodeURIComponent(name)}`, {}, context);
  assertStudentContext(context);
  goals = result;
  renderGoalColumns();
}

els.openGoalsModalBtn.addEventListener("click", () => {
  const name = els.curriculumName.value.trim();
  if (!name) {
    showActionError(new Error("先に名前を入力してください"));
    return;
  }
  els.actionError.textContent = "";
  editingGoalId = null;
  editingTemplateId = null;
  renderGoalEditLists();
  renderGoalTemplateLists();
  els.goalModal.showModal();
});

els.goalModalCloseBtn.addEventListener("click", () => {
  editingGoalId = null;
  editingTemplateId = null;
  els.goalModal.close();
});

els.goalTabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    els.goalTabBtns.forEach((b) => b.setAttribute("aria-selected", String(b === btn)));
    els.goalTabPanels.forEach((panel) => {
      panel.hidden = panel.dataset.goalTabPanel !== btn.dataset.goalTab;
    });
  });
});

els.goalLists.forEach((list) => {
  list.addEventListener("change", async (e) => {
    const checkbox = e.target.closest(".goal-checkbox");
    if (!checkbox) return;
    const li = e.target.closest("[data-goal-id]");
    const id = Number(li.dataset.goalId);
    try {
      await apiFetch(`/goals/${id}`, {
        method: "PUT",
        body: JSON.stringify({ completed: checkbox.checked }),
      });
      const g = goals.find((x) => x.id === id);
      if (g) g.completed = checkbox.checked ? 1 : 0;
      li.classList.toggle("completed", checkbox.checked);
    } catch (err) {
      showActionError(err);
    }
  });
});

els.addGoalForms.forEach((form) => {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    els.actionError.textContent = "";
    const input = form.querySelector(".new-goal-text");
    const text = input.value.trim();
    const category = form.dataset.category;
    const name = els.curriculumName.value.trim();
    if (!text) return;
    try {
      await apiFetch("/goals", {
        method: "POST",
        body: JSON.stringify({ name, category, text }),
      });
      input.value = "";
      await loadGoals();
      renderGoalEditLists();
    } catch (err) {
      showActionError(err);
    }
  });
});

els.goalEditLists.forEach((container) => {
  container.addEventListener("click", async (e) => {
    const row = e.target.closest("[data-goal-id]");
    if (!row) return;
    const id = Number(row.dataset.goalId);
    const g = goals.find((x) => x.id === id);
    if (!g) return;

    if (e.target.closest(".goal-edit")) {
      editingGoalId = id;
      renderGoalEditLists();
      return;
    }

    if (e.target.closest(".cancel-edit-goal")) {
      editingGoalId = null;
      renderGoalEditLists();
      return;
    }

    if (e.target.closest(".goal-delete")) {
      if (!confirm("この目標を削除しますか?")) return;
      try {
        await apiFetch(`/goals/${id}`, { method: "DELETE" });
        await loadGoals();
        renderGoalEditLists();
      } catch (err) {
        showActionError(err);
      }
      return;
    }

    const moveUp = e.target.closest(".goal-move-up");
    const moveDown = e.target.closest(".goal-move-down");
    if (moveUp || moveDown) {
      const items = goalsForCategory(g.category);
      const idx = items.findIndex((x) => x.id === id);
      const swapIdx = moveUp ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= items.length) return;
      const other = items[swapIdx];
      try {
        await Promise.all([
          apiFetch(`/goals/${g.id}`, { method: "PUT", body: JSON.stringify({ sort_order: other.sort_order }) }),
          apiFetch(`/goals/${other.id}`, { method: "PUT", body: JSON.stringify({ sort_order: g.sort_order }) }),
        ]);
        await loadGoals();
        renderGoalEditLists();
      } catch (err) {
        showActionError(err);
      }
    }
  });

  container.addEventListener("submit", async (e) => {
    const editForm = e.target.closest(".goal-edit-form");
    if (!editForm) return;
    e.preventDefault();
    els.actionError.textContent = "";
    const id = Number(editForm.dataset.goalId);
    const text = editForm.querySelector(".edit-goal-text").value.trim();
    if (!text) return;
    try {
      await apiFetch(`/goals/${id}`, { method: "PUT", body: JSON.stringify({ text }) });
      editingGoalId = null;
      await loadGoals();
      renderGoalEditLists();
    } catch (err) {
      showActionError(err);
    }
  });
});

// 目標テンプレート。生徒名に紐付かず短期・中期・長期ごとに使い回す文言集で、
// 「追加」ボタンを押すと現在選択中の生徒の目標としてコピーされる。

function templatesForCategory(category) {
  return goalTemplates
    .filter((t) => t.category === category)
    .sort((a, b) => a.sort_order - b.sort_order);
}

function renderGoalTemplateLists() {
  els.goalTemplateLists.forEach((container) => {
    const category = container.dataset.category;
    const items = templatesForCategory(category);
    if (items.length === 0) {
      container.innerHTML = `<p class="hint">まだテンプレートがありません</p>`;
      return;
    }
    container.innerHTML = items
      .map((t, i) => {
        if (editingTemplateId === t.id) {
          return `<form class="template-edit-form" data-template-id="${t.id}">
            <input type="text" class="edit-template-text" value="${escapeHtml(t.text)}" required />
            <div class="edit-actions">
              <button type="submit" class="btn-primary" aria-label="保存"><i class="bx bx-check"></i></button>
              <button type="button" class="cancel-edit-template" aria-label="キャンセル"><i class="bx bx-x"></i></button>
            </div>
          </form>`;
        }
        return `<div class="term-item" data-template-id="${t.id}">
          <span class="term-item-label">${escapeHtml(t.text)}</span>
          <button type="button" class="template-move-up" ${i === 0 ? "disabled" : ""} aria-label="上へ"><i class="bx bx-chevron-up"></i></button>
          <button type="button" class="template-move-down" ${i === items.length - 1 ? "disabled" : ""} aria-label="下へ"><i class="bx bx-chevron-down"></i></button>
          <button type="button" class="template-use" aria-label="目標として追加"><i class="bx bx-plus"></i></button>
          <button type="button" class="template-edit" aria-label="編集"><i class="bx bx-pencil"></i></button>
          <button type="button" class="template-delete" aria-label="削除"><i class="bx bx-trash"></i></button>
        </div>`;
      })
      .join("");
  });
}

async function loadGoalTemplates() {
  goalTemplates = await apiFetch("/goal-templates");
  renderGoalTemplateLists();
}

els.addGoalTemplateForms.forEach((form) => {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    els.actionError.textContent = "";
    const input = form.querySelector(".new-goal-template-text");
    const text = input.value.trim();
    const category = form.dataset.category;
    if (!text) return;
    try {
      await apiFetch("/goal-templates", {
        method: "POST",
        body: JSON.stringify({ category, text }),
      });
      input.value = "";
      await loadGoalTemplates();
    } catch (err) {
      showActionError(err);
    }
  });
});

els.goalTemplateLists.forEach((container) => {
  container.addEventListener("click", async (e) => {
    const row = e.target.closest("[data-template-id]");
    if (!row) return;
    const id = Number(row.dataset.templateId);
    const t = goalTemplates.find((x) => x.id === id);
    if (!t) return;

    if (e.target.closest(".template-use")) {
      try {
        const name = els.curriculumName.value.trim();
        await apiFetch("/goals", {
          method: "POST",
          body: JSON.stringify({ name, category: t.category, text: t.text }),
        });
        await loadGoals();
        renderGoalEditLists();
      } catch (err) {
        showActionError(err);
      }
      return;
    }

    if (e.target.closest(".template-edit")) {
      editingTemplateId = id;
      renderGoalTemplateLists();
      return;
    }

    if (e.target.closest(".cancel-edit-template")) {
      editingTemplateId = null;
      renderGoalTemplateLists();
      return;
    }

    if (e.target.closest(".template-delete")) {
      if (!confirm("このテンプレートを削除しますか?")) return;
      try {
        await apiFetch(`/goal-templates/${id}`, { method: "DELETE" });
        await loadGoalTemplates();
      } catch (err) {
        showActionError(err);
      }
      return;
    }

    const moveUp = e.target.closest(".template-move-up");
    const moveDown = e.target.closest(".template-move-down");
    if (moveUp || moveDown) {
      const items = templatesForCategory(t.category);
      const idx = items.findIndex((x) => x.id === id);
      const swapIdx = moveUp ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= items.length) return;
      const other = items[swapIdx];
      try {
        await Promise.all([
          apiFetch(`/goal-templates/${t.id}`, {
            method: "PUT",
            body: JSON.stringify({ sort_order: other.sort_order }),
          }),
          apiFetch(`/goal-templates/${other.id}`, {
            method: "PUT",
            body: JSON.stringify({ sort_order: t.sort_order }),
          }),
        ]);
        await loadGoalTemplates();
      } catch (err) {
        showActionError(err);
      }
    }
  });

  container.addEventListener("submit", async (e) => {
    const editForm = e.target.closest(".template-edit-form");
    if (!editForm) return;
    e.preventDefault();
    els.actionError.textContent = "";
    const id = Number(editForm.dataset.templateId);
    const text = editForm.querySelector(".edit-template-text").value.trim();
    if (!text) return;
    try {
      await apiFetch(`/goal-templates/${id}`, { method: "PUT", body: JSON.stringify({ text }) });
      editingTemplateId = null;
      await loadGoalTemplates();
    } catch (err) {
      showActionError(err);
    }
  });
});

// --- 受験校・志望校。私立医学部リストからの選択+国公立の自由入力、第1〜第3志望の設定 ---

const ADMISSION_STAGES = [
  ["primary", "一次試験"],
  ["first_result", "一次発表"],
  ["secondary", "二次試験"],
  ["final_result", "合格発表"],
];
const ADMISSION_TYPE_LABELS = { ct: "共テ利用", recommendation: "推薦", regional: "地域枠", comprehensive: "総合型" };
let admissionEventsPromise = null;
let admissionEventsState = { events: [], failed: false, loaded: false };

// 入試管理(/api/admissions)の日程は生徒に依存しないため、一度だけ読み込んで使い回す。
function loadAdmissionEvents() {
  if (!admissionEventsPromise) {
    admissionEventsPromise = apiFetch("/admissions", {}, null)
      .then((rows) => {
        admissionEventsState = { events: Array.isArray(rows) ? rows : [], failed: false, loaded: true };
      })
      .catch(() => {
        admissionEventsPromise = null;
        admissionEventsState = { events: [], failed: true, loaded: true };
      });
  }
  return admissionEventsPromise;
}

// 校名変更などで受験校リストと入試管理の表記が異なる大学(比較キー同士の対応)。
const ADMISSION_SCHOOL_ALIASES = { 昭和: "昭和医科", 東京医科歯科: "東京科学" };

// 「関西医科大学医学部（前期）」と「関西医科大学」を同じ大学として扱うための比較キー。
function admissionSchoolKey(value) {
  const key = String(value || "")
    .normalize("NFKC")
    .replace(/\([^)]*\)/g, "")
    .replace(/\s+/g, "")
    .replace(/(医学部医学科|医学部|医学科)$/, "")
    .replace(/大学$/, "");
  return ADMISSION_SCHOOL_ALIASES[key] || key;
}

// 入試年度(4月〜翌3月を1シーズンとし、翌年の年を返す)。
function admissionSeason(dateStr) {
  const [y, m] = String(dateStr).split("-").map(Number);
  return m >= 4 ? y + 1 : y;
}

function admissionProgramsFor(schoolName, currentSeason) {
  const key = admissionSchoolKey(schoolName);
  if (!key) return [];
  const programs = new Map();
  admissionEventsState.events.forEach((ev) => {
    if (!ev?.schedule_date || admissionSchoolKey(ev.university) !== key) return;
    const id = `${ev.university}\u0000${ev.selection_type || "general"}`;
    if (!programs.has(id)) programs.set(id, { university: ev.university, type: ev.selection_type || "general", events: [] });
    programs.get(id).events.push(ev);
  });
  return [...programs.values()]
    .map((program) => {
      const seasons = [...new Set(program.events.map((ev) => admissionSeason(ev.schedule_date)))];
      const season = seasons.includes(currentSeason) ? currentSeason : Math.max(...seasons);
      const stages = {};
      program.events
        .filter((ev) => admissionSeason(ev.schedule_date) === season)
        .forEach((ev) => {
          (stages[ev.stage] ||= []).push(ev.schedule_date);
        });
      Object.values(stages).forEach((dates) => dates.sort());
      const qualifiers = [...String(program.university).normalize("NFKC").matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
      const typeLabel = ADMISSION_TYPE_LABELS[program.type];
      if (typeLabel && !qualifiers.some((q) => q.includes(typeLabel))) qualifiers.unshift(typeLabel);
      const first = Object.values(stages).flat().sort()[0] || "";
      return { label: qualifiers.join("・") || "一般", type: program.type, season, stages, first };
    })
    .sort((a, b) => a.first.localeCompare(b.first));
}

function formatAdmissionDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAY_LABELS[d.getDay()]})`;
}

function renderAdmissionStageCell(dates, today) {
  if (!dates?.length) return `<span class="school-date is-empty">—</span>`;
  const items = dates.map((date) => {
    const diff = Math.round((new Date(`${date}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
    const state = diff < 0 ? "is-past" : diff === 0 ? "is-today" : diff <= 14 ? "is-soon" : "";
    const badge = diff === 0 ? `<small>今日</small>` : diff > 0 && diff <= 14 ? `<small>あと${diff}日</small>` : "";
    return `<span class="school-date ${state}"><time datetime="${date}">${formatAdmissionDate(date)}</time>${badge}</span>`;
  });
  return items.join("");
}

function schoolAdmissionPeriod(date) {
  const match = /^\d{4}-((?:0[1-3])-(?:0[1-9]|[12]\d|3[01]))$/.exec(date);
  if (!match) return null;
  return match[1] >= "02-26" ? "late" : "early";
}

// この画面では、一般選抜に加え、一次試験日が1〜3月の方式も表示対象にする。
// 元の入試区分と方式名はそのまま。出願日・発表日だけでは対象にしない。
function isGeneralSchoolDisplayProgram(program) {
  return program.type === "general" || (program.stages.primary || []).some(schoolAdmissionPeriod);
}

// 分類には一次試験日だけを使い、名称・出願日・発表日からは推測しない。
// 絞り込んだ方式の発表・二次試験は、月をまたいでも併せて表示する。
function filterSchoolAdmissionPeriods(programs, periods) {
  if (!periods.size) return programs;
  return programs.flatMap((program) => {
    const primary = (program.stages.primary || []).filter((date) => periods.has(schoolAdmissionPeriod(date)));
    return primary.length ? [{ ...program, stages: { ...program.stages, primary } }] : [];
  });
}

function selectedSchoolPeriods() {
  return new Set([...els.schoolsPeriods].filter((input) => input.checked).map((input) => input.dataset.schoolPeriod));
}

try {
  const saved = JSON.parse(localStorage.getItem(SCHOOLS_PERIODS_KEY) || "null");
  if (Array.isArray(saved)) {
    for (const input of els.schoolsPeriods) input.checked = saved.includes(input.dataset.schoolPeriod);
  }
} catch {
  // 不正な値や利用不可のストレージは、既定の無指定のままにする。
}
for (const input of els.schoolsPeriods) input.addEventListener("change", () => {
  try {
    localStorage.setItem(SCHOOLS_PERIODS_KEY, JSON.stringify([...selectedSchoolPeriods()]));
  } catch {
    // 表示の設定は保存できなくても切り替えられる。
  }
  renderSchoolsSummary();
});

// スマホでは大学名だけを並べ、タップした学校の日程を開く(開閉状態は画面内で保持)。
const openSchoolIds = new Set();
try {
  els.schoolsGeneralOnly.checked = localStorage.getItem(SCHOOLS_GENERAL_ONLY_KEY) === "true";
} catch {
  // 表示の設定は保存できなくても切り替えられる。
}
els.schoolsGeneralOnly.addEventListener("change", () => {
  try {
    localStorage.setItem(SCHOOLS_GENERAL_ONLY_KEY, String(els.schoolsGeneralOnly.checked));
  } catch {
    // 表示の設定は保存できなくても切り替えられる。
  }
  renderSchoolsSummary();
});
els.schoolsSummary.addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-school-toggle]");
  if (!toggle) return;
  const id = toggle.dataset.schoolToggle;
  const open = !openSchoolIds.has(id);
  if (open) openSchoolIds.add(id); else openSchoolIds.delete(id);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.closest(".school-schedule-group").dataset.open = String(open);
});

function renderSchoolsSummary() {
  const name = els.curriculumName.value.trim();
  if (candidateSchools.length === 0) {
    els.schoolsSummary.innerHTML = `<p class="hint">${
      name
        ? "まだ受験校が設定されていません。右上の歯車から登録すると、入試管理の日程が自動で表示されます。"
        : "生徒・授業を選択すると設定できます。"
    }</p>`;
    return;
  }
  // 受験校を初めて登録した直後など、どの経路で表示しても日程の読み込みを始める。
  if (!admissionEventsState.loaded && !admissionEventsPromise) {
    loadAdmissionEvents().then(() => renderSchoolsSummary());
  }
  const today = tokyoDateKey();
  const season = admissionSeason(today);
  const ordered = [
    ...[1, 2, 3].map((rank) => candidateSchools.find((s) => s.rank === rank)).filter(Boolean),
    ...candidateSchools.filter((s) => ![1, 2, 3].includes(s.rank)),
  ].map((school) => {
    const programs = admissionEventsState.loaded ? admissionProgramsFor(school.school_name, season) : [];
    // Use the earliest general first-round exam in the current season.
    // Stable sort keeps preference order for ties and for undated schools.
    const firstPrimary = programs
      .filter((program) => program.type === "general" && program.season === season)
      .flatMap((program) => program.stages.primary || [])
      .sort()[0] || "";
    return { school, programs, firstPrimary };
  }).sort((a, b) => Number(!a.firstPrimary) - Number(!b.firstPrimary)
    || a.firstPrimary.localeCompare(b.firstPrimary));
  const head = `<div class="school-schedule-row school-schedule-head" aria-hidden="true">
      <span>方式</span>${ADMISSION_STAGES.map(([, label]) => `<span>${label}</span>`).join("")}
    </div>`;
  const generalOnly = els.schoolsGeneralOnly.checked;
  const periods = selectedSchoolPeriods();
  const rows = ordered
    .map(({ school, programs }, index) => {
      const visiblePrograms = filterSchoolAdmissionPeriods(
        generalOnly ? programs.filter(isGeneralSchoolDisplayProgram) : programs,
        periods,
      );
      const rankBadge = school.rank
        ? `<span class="school-rank school-rank-${school.rank}">第${school.rank}志望</span>`
        : "";
      const typeLabel = school.school_type === "national" ? "国公立" : "私立";
      const open = openSchoolIds.has(String(school.id));
      const nameCell = `<button type="button" class="school-name" data-school-toggle="${escapeHtml(String(school.id))}" aria-expanded="${open}"><span class="school-ordinal" aria-hidden="true">${index + 1}</span>${rankBadge}<strong>${escapeHtml(school.school_name)}</strong><span class="school-type">${typeLabel}</span><i class="bx bx-chevron-down school-chevron" aria-hidden="true"></i></button>`;
      if (!visiblePrograms.length) {
        const note = !admissionEventsState.loaded
          ? "日程を読み込み中…"
          : admissionEventsState.failed
            ? "入試日程を読み込めませんでした"
            : periods.size
              ? "選択した時期に該当する一次試験の日程はありません"
              : generalOnly
                ? "一般のみ表示の条件に該当する入試日程はありません"
                : "入試管理に日程が登録されていません";
        return `<div class="school-schedule-group" data-open="${open}">${nameCell}<p class="school-schedule-note">${note}</p></div>`;
      }
      return `<div class="school-schedule-group" data-open="${open}">${nameCell}${visiblePrograms
        .map(
          (program) => `<div class="school-schedule-row">
            <span class="school-program">${escapeHtml(program.label)}</span>
            ${ADMISSION_STAGES.map(
              ([stage, label]) =>
                `<div class="school-stage" data-stage="${stage}"><span class="school-stage-label">${label}</span><div class="school-stage-dates">${renderAdmissionStageCell(program.stages[stage], today)}</div></div>`
            ).join("")}
          </div>`
        )
        .join("")}</div>`;
    })
    .join("");
  els.schoolsSummary.innerHTML = `<div class="school-schedule">${head}${rows}</div>`;
}

async function loadCandidateSchools(context = captureStudentContext()) {
  assertStudentContext(context);
  const name = context.name;
  if (!name) {
    candidateSchools = [];
    renderSchoolsSummary();
    return;
  }
  const result = await apiFetch(`/schools?name=${encodeURIComponent(name)}`, {}, context);
  assertStudentContext(context);
  candidateSchools = result;
  renderSchoolsSummary();
}

function renderRankSelects() {
  const options = candidateSchools
    .map((s) => `<option value="${s.id}">${escapeHtml(s.school_name)}</option>`)
    .join("");
  els.rankSelects.forEach((select) => {
    const rank = Number(select.dataset.rank);
    const current = candidateSchools.find((s) => s.rank === rank);
    select.innerHTML = `<option value="">指定なし</option>` + options;
    select.value = current ? String(current.id) : "";
  });

  const others = candidateSchools.filter((s) => !s.rank);
  els.otherSchoolList.innerHTML = others.length
    ? others
        .map((s) => `<li class="term-item"><span class="term-item-label">${escapeHtml(s.school_name)}</span></li>`)
        .join("")
    : `<li class="hint">なし</li>`;
}

function renderSchoolsModal() {
  const selectedPrivate = new Set(
    candidateSchools.filter((s) => s.school_type === "private").map((s) => s.school_name)
  );
  els.privateSchoolChecklist.innerHTML = PRIVATE_MED_SCHOOLS.map((name) => {
    const checked = selectedPrivate.has(name) ? "checked" : "";
    return `<label class="calendar-item">
      <input type="checkbox" class="private-school-checkbox" value="${escapeHtml(name)}" ${checked} />
      ${escapeHtml(name)}
    </label>`;
  }).join("");

  const nationalSchools = candidateSchools.filter((s) => s.school_type === "national");
  els.nationalSchoolList.innerHTML = nationalSchools.length
    ? nationalSchools
        .map(
          (s) => `<li class="term-item" data-school-id="${s.id}">
            <span class="term-item-label">${escapeHtml(s.school_name)}</span>
            <button type="button" class="national-school-delete" data-id="${s.id}" aria-label="削除"><i class="bx bx-trash"></i></button>
          </li>`
        )
        .join("")
    : `<li class="hint">まだ登録されていません</li>`;

  renderRankSelects();
}

els.openSchoolsModalBtn.addEventListener("click", async () => {
  const name = els.curriculumName.value.trim();
  if (!name) {
    showActionError(new Error("先に名前を入力してください"));
    return;
  }
  els.actionError.textContent = "";
  try {
    await loadCandidateSchools();
    renderSchoolsModal();
    els.schoolsModal.showModal();
  } catch (err) {
    showActionError(err);
  }
});

els.schoolsModalCloseBtn.addEventListener("click", () => {
  els.schoolsModal.close();
  renderSchoolsSummary();
});

els.schoolsTabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    els.schoolsTabBtns.forEach((b) => b.setAttribute("aria-selected", String(b === btn)));
    els.schoolsTabPanels.forEach((panel) => {
      panel.hidden = panel.dataset.schoolsTabPanel !== btn.dataset.schoolsTab;
    });
    if (btn.dataset.schoolsTab === "rank") renderRankSelects();
  });
});

els.privateSchoolChecklist.addEventListener("change", async (e) => {
  const checkbox = e.target.closest(".private-school-checkbox");
  if (!checkbox) return;
  const name = els.curriculumName.value.trim();
  els.actionError.textContent = "";
  try {
    if (checkbox.checked) {
      await apiFetch("/schools", {
        method: "POST",
        body: JSON.stringify({ name, school_name: checkbox.value, school_type: "private" }),
      });
    } else {
      const existing = candidateSchools.find(
        (s) => s.school_type === "private" && s.school_name === checkbox.value
      );
      if (existing) await apiFetch(`/schools/${existing.id}`, { method: "DELETE" });
    }
    candidateSchools = await apiFetch(`/schools?name=${encodeURIComponent(name)}`);
    renderRankSelects();
  } catch (err) {
    showActionError(err);
  }
});

els.addNationalSchoolForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.actionError.textContent = "";
  const name = els.curriculumName.value.trim();
  const schoolName = els.newNationalSchoolInput.value.trim();
  if (!schoolName) return;
  try {
    await apiFetch("/schools", {
      method: "POST",
      body: JSON.stringify({ name, school_name: schoolName, school_type: "national" }),
    });
    els.newNationalSchoolInput.value = "";
    candidateSchools = await apiFetch(`/schools?name=${encodeURIComponent(name)}`);
    renderSchoolsModal();
  } catch (err) {
    showActionError(err);
  }
});

els.nationalSchoolList.addEventListener("click", async (e) => {
  const deleteBtn = e.target.closest(".national-school-delete");
  if (!deleteBtn) return;
  els.actionError.textContent = "";
  try {
    await apiFetch(`/schools/${deleteBtn.dataset.id}`, { method: "DELETE" });
    const name = els.curriculumName.value.trim();
    candidateSchools = await apiFetch(`/schools?name=${encodeURIComponent(name)}`);
    renderSchoolsModal();
  } catch (err) {
    showActionError(err);
  }
});

els.rankSelects.forEach((select) => {
  select.addEventListener("change", async () => {
    const rank = Number(select.dataset.rank);
    const newId = select.value ? Number(select.value) : null;
    els.actionError.textContent = "";
    try {
      const previousHolder = candidateSchools.find((s) => s.rank === rank);
      if (previousHolder && previousHolder.id !== newId) {
        await apiFetch(`/schools/${previousHolder.id}`, { method: "PUT", body: JSON.stringify({ rank: null }) });
      }
      if (newId) {
        await apiFetch(`/schools/${newId}`, { method: "PUT", body: JSON.stringify({ rank }) });
      }
      const name = els.curriculumName.value.trim();
      candidateSchools = await apiFetch(`/schools?name=${encodeURIComponent(name)}`);
      renderRankSelects();
    } catch (err) {
      showActionError(err);
    }
  });
});

// --- 印刷モード。授業予定・カリキュラムそれぞれに印刷ボタンを設置し、
// 印刷時はCSS(@media print)でフォーム・タブ・設定ボタン等の操作UIを非表示にする。
// 授業進行の入力欄は、印刷時のみ内容を通常のテキストへ写し、改行や折り返しを保つ。

connectSchedulePrint();

studentChart = connectStudentChart({
  panel: document.querySelector("#student-chart-panel"),
  source: document.querySelector(".curriculum-panel"),
  printName: els.curriculumPrintNameInput,
  describeContext(context) {
    if (!isCurrentStudentContext(context) || navigatingStudent || selectingStudent) return null;
    const label = studentChoices.find(item => item.name === context.name && item.group === context.group)?.label || context.name;
    return { name: els.curriculumPrintNameInput.value.trim() || label };
  },
  loadHeadings: (context) => apiFetch("/student-chart-headings?" + new URLSearchParams({ group:context.group, name:context.name }), { cache:"no-store" }, context),
  saveHeadings: (context, values) => apiFetch("/student-chart-headings", {
    method:"PUT", body:JSON.stringify({group:context.group, name:context.name, ...values}), signal:AbortSignal.timeout(15000),
  }, null),
  onFailure: showActionError,
});

function clearCurriculumPrintText() {
  els.curriculumTbody.querySelectorAll(".curriculum-print-text").forEach((node) => node.remove());
}

function prepareCurriculumPrintText() {
  clearCurriculumPrintText();
  els.curriculumTbody.querySelectorAll("textarea").forEach((field) => {
    const text = document.createElement("span");
    text.className = "curriculum-print-text";
    text.textContent = field.value;
    field.before(text);
  });
}

window.addEventListener("beforeprint", prepareCurriculumPrintText);
window.addEventListener("afterprint", () => {
  clearCurriculumPrintText();
  els.actionError.textContent = "";
  els.actionError.classList.remove("info");
});

// --- 授業予定の取得・絞り込み・表示 ---

async function loadCalendarEvents() {
  const request = ++calendarEventsRequest;
  const token = getSessionToken();
  if (!token) {
    showEventPlaceholder("カレンダーへのアクセス許可を確認しています…");
    return;
  }
  if (selectedCalendarIds.size === 0) {
    rawEvents = [];
    renderCurriculumNameSuggestions();
    setStudentBusy(false);
    showEventPlaceholder("設定からカレンダーを選択してください");
    return;
  }

  const activeTerms = terms.filter((t) => selectedTermIds.has(t.id));
  let timeMin, timeMax;
  if (activeTerms.length > 0) {
    timeMin = new Date(
      Math.min(...activeTerms.map((t) => new Date(`${t.start_date}T00:00:00`).getTime()))
    ).toISOString();
    timeMax = new Date(
      Math.max(...activeTerms.map((t) => new Date(`${t.end_date}T23:59:59`).getTime()))
    ).toISOString();
  } else {
    timeMin = new Date(Date.now() - 90 * 86400000).toISOString();
    timeMax = new Date(Date.now() + 90 * 86400000).toISOString();
  }
  // 授業予定だけは、設定で除外している「空き」枠も細いカードとして表示する。
  const events = await fetchCalendarEvents(timeMin, timeMax, { withCalendarId: true, includeExcluded: true });
  if (request !== calendarEventsRequest) return;
  const sortedEvents = events.sort((a, b) => {
    const aStart = a.start?.dateTime || a.start?.date || "";
    const bStart = b.start?.dateTime || b.start?.date || "";
    return aStart.localeCompare(bStart);
  });
  rawEvents = sortedEvents;
  eventDetails = new Map();

  renderCurriculumNameSuggestions();
  alignCurriculumTermWithSettings();
  renderCurrentView();
  if (els.curriculumName.value) await refreshStudentDetails();
  else setStudentBusy(false);
}

function showEventPlaceholder(message) {
  document.getElementById("schedule-print-panel").hidden = true;
  els.printScheduleBtn.hidden = true;
  els.calendarView.hidden = true;
  els.eventList.hidden = false;
  els.listWeekNav.hidden = true;
  els.eventList.innerHTML = `<li>${escapeHtml(message)}</li>`;
}

function isWithinSelectedTerms(ev) {
  if (selectedTermIds.size === 0) return true;
  const startStr = ev.start?.dateTime || ev.start?.date;
  if (!startStr) return false;
  const d = startStr.slice(0, 10);
  return terms.some(
    (t) => selectedTermIds.has(t.id) && d >= t.start_date && d <= t.end_date
  );
}

function getFilteredEvents() {
  let events = rawEvents.filter(isWithinSelectedTerms);
  if (nameFilter) {
    const needle = nameFilter.toLowerCase();
    events = events.filter((ev) =>
      `${ev.summary || ""} ${ev.description || ""}`.toLowerCase().includes(needle)
    );
  }
  return events;
}

function renderCurrentView() {
  const events = getFilteredEvents();
  if (eventViewMode === "calendar") {
    renderCalendarView(events);
  } else {
    renderListView(events);
    void loadVisibleScheduleDetails(events);
  }
}
let scheduleDetailRequest=0;
async function loadVisibleScheduleDetails(events){
 const request=++scheduleDetailRequest,date=selectedScheduleDate,version=calendarEventsRequest;
 const isCurrent=()=>request===scheduleDetailRequest&&date===selectedScheduleDate&&version===calendarEventsRequest&&eventViewMode!=="calendar";
 const visible=events.filter(e=>(e.start?.dateTime||e.start?.date||'').slice(0,10)===date);
 try{const entries=await readRecordEntries(visible,null,{isCurrent});if(!isCurrent())return;eventDetails=new Map(entries.map(r=>[r.calendar_event_id,r]));renderListView(events);}
 catch(error){if(!isCurrent())return;eventDetails=new Map(visible.map(e=>[e.id,{read_error:true}]));renderListView(events);showActionError(error);}
}

function eventColorStyle(ev) {
  const color = calendarColors.get(ev._calendarId);
  if (!color) return "";
  return ` style="--item-accent:${escapeHtml(color.raw)}"`;
}

// トークンのテキスト部分をクリックするとカリキュラムでその名前を検索し、
// 隣接するフィルタアイコンをクリックするとその場(授業予定)で絞り込む。
// 個々の単語(トークン)はカリキュラム遷移用にクリック可能なテキストとして残すが、
// 絞り込みは1単語ごとではなく元のタイトル全体(全単語)を対象にする。
// そのため絞り込みアイコンは各予定につき1つだけ、末尾にまとめて置く。
function renderTokenizedSummary(summary) {
  const fullText = summary.trim();
  const tokensHtml = summary
    .split(TOKEN_DELIMITER_RE)
    .filter((part) => part !== "")
    .map((part) => {
      if (TOKEN_DELIMITER_RE.test(part) && part.length === 1) return escapeHtml(part);
      return `<span class="name-token-text" data-token="${escapeHtml(part)}">${escapeHtml(part)}</span>`;
    })
    .join("");
  return `${tokensHtml}<button type="button" class="name-token-filter" data-token="${escapeHtml(fullText)}" aria-label="「${escapeHtml(fullText)}」で絞り込み"><i class="bx bx-filter"></i></button>`;
}

function handleTokenClick(e) {
  const filterBtn = e.target.closest(".name-token-filter, .event-filter-menu");
  if (filterBtn) {
    applyNameFilter(filterBtn.dataset.token);
    return;
  }
  const textEl = e.target.closest(".name-token-text");
  if (textEl) {
    goToCurriculum(textEl.dataset.token, undefined, textEl.dataset.calendarId);
  }
}

function startOfWeek(d) {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}

function formatWeekLabel(d) {
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAY_LABELS[d.getDay()]})`;
}

function renderScheduleWeekDays(weekStart, events = []) {
  const weekEnd = new Date(weekStart.getTime() + 6 * 86400000);
  els.listWeekLabel.textContent = `${formatWeekLabel(weekStart)} 〜 ${formatWeekLabel(weekEnd)}`;
  if (!selectedScheduleDate || selectedScheduleDate < formatDateOnly(weekStart) || selectedScheduleDate > formatDateOnly(weekEnd)) {
    const today = formatDateOnly(new Date());
    selectedScheduleDate = today >= formatDateOnly(weekStart) && today <= formatDateOnly(weekEnd)
      ? today
      : formatDateOnly(weekStart);
  }
  // 曜日ボタンに「今日」と授業数(最大3つの点)を添え、月が切り替わる日には月を表示する。
  const lessonCounts = new Map();
  events.forEach((ev) => {
    if (isExcludedScheduleEvent(ev)) return;
    const day = (ev.start?.dateTime || ev.start?.date || "").slice(0, 10);
    if (day) lessonCounts.set(day, (lessonCounts.get(day) || 0) + 1);
  });
  const todayValue = formatDateOnly(new Date());
  els.scheduleWeekDays.innerHTML = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(weekStart.getTime() + i * 86400000);
    const value = formatDateOnly(date);
    const selected = value === selectedScheduleDate;
    const count = lessonCounts.get(value) || 0;
    const month = `<em${i === 0 || date.getDate() === 1 ? "" : ' aria-hidden="true" class="is-blank"'}>${date.getMonth() + 1}月</em>`;
    const dots = count ? `<i class="schedule-day-dots" aria-hidden="true">${"<b></b>".repeat(Math.min(count, 3))}</i>` : `<i class="schedule-day-dots" aria-hidden="true"></i>`;
    const classes = ["schedule-day-btn", value === todayValue ? "is-today" : "", date.getDay() === 0 ? "is-sun" : "", date.getDay() === 6 ? "is-sat" : ""].filter(Boolean).join(" ");
    return `<button type="button" class="${classes}" aria-pressed="${selected}" data-date="${value}" aria-label="${formatWeekLabel(date)}${value === todayValue ? "(今日)" : ""}${count ? ` 授業${count}件` : ""}">
      <span>${month}${WEEKDAY_LABELS[date.getDay()]}</span><strong>${date.getDate()}</strong>${dots}
    </button>`;
  }).join("");
}

function renderListView(events) {
  els.calendarView.hidden = true;
  els.eventList.hidden = false;
  els.listWeekNav.hidden = false;
  document.getElementById("schedule-print-panel").hidden = false;
  els.printScheduleBtn.hidden = false;

  const weekStart = listWeekCursor;
  renderScheduleWeekDays(weekStart, events);
  const dayEvents = events
    .filter((ev) => {
      const start = ev.start?.dateTime || ev.start?.date || "";
      return start.slice(0, 10) === selectedScheduleDate;
    })
    .sort((a, b) => (a.start?.dateTime || a.start?.date || "").localeCompare(b.start?.dateTime || b.start?.date || ""));

  if (dayEvents.length === 0) {
    els.eventList.innerHTML = `<li class="schedule-empty">${formatWeekLabel(new Date(`${selectedScheduleDate}T00:00:00`))}の授業予定はありません</li>`;
    renderSchedulePrint(selectedScheduleDate, els.eventList);
    return;
  }

  els.eventList.innerHTML = dayEvents.map((ev) => {
    const start = ev.start?.dateTime || ev.start?.date || "";
    const display = periodFor(start, ev._calendarId, { legacyMode: "legacy-list" });
    const time = `<div class="event-time" data-lesson-period="list" data-period-start="${escapeHtml(start)}" data-period-calendar="${escapeHtml(ev._calendarId || "")}"><span>${escapeHtml(display.primary)}</span><small ${display.secondary ? "" : "hidden"}>${escapeHtml(display.secondary)}</small></div>`;
    if (isExcludedScheduleEvent(ev)) {
      return `<li class="event-item event-empty-slot"${eventColorStyle(ev)}>
        ${time}
        <div class="event-empty-label">空き</div>
      </li>`;
    }
    const detail = attributedLessonRecord(eventDetails.get(ev.id),lessonEventRef(ev));
    const summary = (ev.summary || "(無題)").trim();
    const pending=!eventDetails.has(ev.id),failed=eventDetails.get(ev.id)?.read_error;
    const fallback=pending?'読み込み中…':failed?'取得できませんでした':lessonRecordNeedsReview(detail)?'紐づけの確認が必要です':'未入力';
    const plan = detail.lesson_plan || fallback;
    const homework = detail.homework || fallback;
    const memo = detail.lesson_memo || fallback;
    return `<li class="event-item"${eventColorStyle(ev)}>
      ${time}
      <div class="event-main">
        <button type="button" class="event-student-name name-token-text" data-calendar-id="${escapeHtml(ev._calendarId || "")}" data-token="${escapeHtml(summary)}">${escapeHtml(summary)}</button>
        ${lessonAttributionNotice(detail)}
        <dl class="event-details">
          <div><dt>授業予定</dt><dd>${escapeHtml(plan)}</dd></div>
          <div><dt>宿題</dt><dd>${escapeHtml(homework)}</dd></div>
          <div><dt>授業メモ</dt><dd>${escapeHtml(memo)}</dd></div>
        </dl>
      </div>
      <button type="button" class="event-filter-menu" data-token="${escapeHtml(summary)}" aria-label="${escapeHtml(summary)}で絞り込む"><i class="bx bx-filter"></i></button>
    </li>`;
  }).join("");
  renderSchedulePrint(selectedScheduleDate, els.eventList);
}

function renderCalendarView(events) {
  document.getElementById("schedule-print-panel").hidden = true;
  els.printScheduleBtn.hidden = true;
  // 空き枠は一覧専用。月間カレンダーには通常の授業だけを表示する。
  events = events.filter((ev) => !isExcludedScheduleEvent(ev));
  els.eventList.hidden = true;
  els.listWeekNav.hidden = true;
  els.calendarView.hidden = false;

  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  els.calMonthLabel.textContent = `${year}年${month + 1}月`;

  const eventsByDay = {};
  events.forEach((ev) => {
    const startStr = ev.start?.dateTime || ev.start?.date;
    if (!startStr) return;
    const d = new Date(startStr);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    (eventsByDay[key] ||= []).push(ev);
  });

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startOffset = new Date(year, month, 1).getDay();
  const today = new Date();

  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(day);

  let html = WEEKDAY_LABELS.map((w, i) => `<div class="cal-weekday${i === 0 ? " is-sun" : i === 6 ? " is-sat" : ""}">${w}</div>`).join("");

  html += cells
    .map((day) => {
      if (!day) return `<div class="cal-cell cal-cell-empty"></div>`;
      const isToday =
        year === today.getFullYear() && month === today.getMonth() && day === today.getDate();
      const dayEvents = eventsByDay[`${year}-${month}-${day}`] || [];
      const eventsHtml = dayEvents
        .map((ev) => {
          const summary = (ev.summary || "(無題)").trim();
          const start = ev.start?.dateTime || ev.start?.date || "";
          const time = lessonPeriodText(periodFor(start, ev._calendarId, { legacyMode: "time" }));
          return `<button type="button" class="cal-event name-token-text"${eventColorStyle(ev)} data-calendar-id="${escapeHtml(ev._calendarId || "")}" data-token="${escapeHtml(summary)}" aria-label="${escapeHtml(summary)}の生徒情報を開く">
            <span class="cal-event-time" data-lesson-period="month" data-period-start="${escapeHtml(start)}" data-period-calendar="${escapeHtml(ev._calendarId || "")}">${escapeHtml(time)}</span><span>${escapeHtml(summary)}</span>
          </button>`;
        })
        .join("");
      const weekday = new Date(year, month, day).getDay();
      return `<div class="cal-cell${isToday ? " cal-cell-today" : ""}${weekday === 0 ? " is-sun" : weekday === 6 ? " is-sat" : ""}${dayEvents.length ? " has-events" : ""}">
        <div class="cal-day-num">${day}</div>
        ${eventsHtml}
      </div>`;
    })
    .join("");

  els.calendarGrid.innerHTML = html;
}

function applyNameFilter(token) {
  nameFilter = token;
  els.nameFilterLabel.textContent = token;
  els.nameFilterBar.hidden = false;
  renderCurrentView();
}

// 授業予定・授業記録の生徒名をクリックしたときの遷移先。
// カリキュラムタブに切り替え、その名前(・分かればその学期)で検索を実行する。
async function goToCurriculum(name, term, sourceCalendarId, keepOwner = false, memoTarget = null) {
  if (!keepOwner) studentTodos.leaveFixed();
  // Inspect the original schedule title before annotations can hide an exclusion.
  if (isNonLessonSelectionTitle(name)) return;
  const curriculumTabBtn = [...els.pageTabBtns].find((b) => b.dataset.pageTab === "curriculum");
  curriculumTabBtn?.click();
  name = studentChoices.some((item) => item.name === name) ? name : curriculumSelectionName(name);
  if (sourceCalendarId) {
    studentGroup = curriculumGroupForCalendar(name, sourceCalendarId);
    // A record can be outside the schedule's loaded period. Keep its known source scope.
    const sourceChoice = studentChoices.find((item) => item.name === name && item.group === studentGroup);
    if (sourceChoice) {
      sourceChoice.calendarIds = [...new Set([...(sourceChoice.calendarIds || []), sourceCalendarId])];
      if (term?.id) sourceChoice.sourceTermId = term.id;
    } else {
      studentChoices.push({ name, label: name, group: studentGroup, calendarIds: [sourceCalendarId], sourceTermId: term?.id, kindKey: JSON.stringify([sourceCalendarId, name]) });
    }
  } else if (!studentChoices.some((item) => item.name === name && item.group === studentGroup)) {
    studentGroup = studentChoices.find((item) => item.name === name)?.group || "";
  }
  els.curriculumName.value = name;
  preferredMemoSource = memoTarget ? { name, group: studentGroup, target: memoTarget } : null;
  renderCurriculumSearchSummary();
  if (term) {
    els.curriculumYearSelect.value = term.year_id;
    renderCurriculumTermOptions(term.year_id);
    els.curriculumTermSelect.value = term.id;
  }
  els.actionError.textContent = "";
  saveCurriculumState();
  await refreshStudentDetails();
}

els.eventList.addEventListener("click", handleTokenClick);
els.calendarGrid.addEventListener("click", handleTokenClick);

els.listWeekPrevBtn.addEventListener("click", () => {
  listWeekCursor = new Date(listWeekCursor.getTime() - 7 * 86400000);
  selectedScheduleDate = formatDateOnly(listWeekCursor);
  renderCurrentView();
});

els.listWeekNextBtn.addEventListener("click", () => {
  listWeekCursor = new Date(listWeekCursor.getTime() + 7 * 86400000);
  selectedScheduleDate = formatDateOnly(listWeekCursor);
  renderCurrentView();
});

els.scheduleWeekDays.addEventListener("click", (e) => {
  const btn = e.target.closest(".schedule-day-btn");
  if (!btn) return;
  selectedScheduleDate = btn.dataset.date;
  renderCurrentView();
});

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
}

function escapeHtml(str) {
  return str.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}


function lessonReviewRow(ref,record,label,date,view,numbered=false) {
  const time = view ? `<span data-lesson-period="${escapeHtml(view)}" data-period-start="${escapeHtml(ref.start || "")}" data-period-calendar="${escapeHtml(ref.calendar_id || "")}">${escapeHtml(date)}</span>` : escapeHtml(date);
  if(record.attribution_status==='excluded')return `<tr><td colspan="7">${escapeHtml(label)} ${time}：授業履歴への取り込み・編集の対象外です。</td></tr>`;
  if(record.attribution_status==='owner_unassigned'&&record.pending_allowed)return `<tr><td colspan="7"><strong>${escapeHtml(label)}</strong> ${time}${numbered ? '<p>生徒・クラスは未紐づけですが、授業予定は学期の回数別に管理します。</p>' : `<div class="pending-plan-label"><span>授業予定</span>${lessonPlanEditor(ref,label,'pending-record-plan','')}</div><p>未紐づけのため予定単位のD1下書きとして保存します。生徒の履歴へは自動で移しません。</p>`}<a class="pending-bind-link" href="/tutor/history.html?calendar_id=${encodeURIComponent(ref.calendar_id)}&event_id=${encodeURIComponent(ref.id)}">下書きと紐づけを確認</a><p><a class="series-start-link" href="/tutor/history.html?calendar_id=${encodeURIComponent(ref.calendar_id)}&event_id=${encodeURIComponent(ref.id)}&series_start=1">この授業から次回・共有メモの連動を開始</a></p></td></tr>`;
  if(record.record_storage==='d1_owner'||record.attribution_status==='owner_unassigned')return `<tr><td colspan="7"><strong>${escapeHtml(label)}</strong> ${time}<p>生徒・クラスの紐づけを確認してください。保存済みの授業履歴は保持されています。</p><a href="/tutor/history.html?calendar_id=${encodeURIComponent(ref.calendar_id)}&event_id=${encodeURIComponent(ref.id)}">授業履歴で紐づけを確認</a></td></tr>`;
  if(record.record_pending_operation)return `<tr><td colspan="7"><strong>${escapeHtml(label)}</strong> ${time}<p role="status">カレンダー保存の結果確認が必要です。再送は停止しています。</p><button type="button" class="calendar-record-reconcile" data-ref="${escapeHtml(JSON.stringify(ref))}">保存結果を照合する</button><small role="status"></small></td></tr>`;
  return `<tr><td colspan="7"><strong>${escapeHtml(label)}</strong> ${time}
    <p role="status">${record.attribution_status === "known_change" ? "既に予定名が変更されたことが分かっている枠です。" : record.attribution_status === "target_unavailable" ? "予定が削除・変更されたため再読み込みが必要です。" : record.attribution_status === "id_collision" ? "複数カレンダーに同じ予定IDがあり、安全に対応できません。" : record.record_title != null ? `確認済みの予定名「${escapeHtml(record.record_title)}」から変更されています。` : `比較開始時に観測した予定名「${escapeHtml(record.record_observed_title || "不明")}」から変更されています。この観測値は所属の証明ではありません。`} 対応を確認するまで授業記録の表示・保存を停止しています。</p>
    <button type="button" class="lesson-record-review" style="min-height:44px" data-ref="${escapeHtml(JSON.stringify(ref))}">旧記録を確認して対応を選ぶ</button></td></tr>`;
}
document.addEventListener('click',async event=>{
 const button=event.target.closest('.calendar-record-reconcile');if(!button||button.disabled)return;
 button.disabled=true;try{await apiFetch('/calendar-lesson-record/reconcile',{method:'POST',body:JSON.stringify({target:JSON.parse(button.dataset.ref)})},null);await loadRecordTable();}catch(error){button.nextElementSibling.textContent=error.message;button.disabled=false;}
});
document.addEventListener("click",async event => {
  const button=event.target.closest(".lesson-record-review");
  if(!button || button.disabled) return;
  button.disabled=true;
  try {
    const ref=JSON.parse(button.dataset.ref);
    const result=await apiFetch(`/lesson-record?calendar_id=${encodeURIComponent(ref.calendar_id)}&event_id=${encodeURIComponent(ref.id)}`,{},null);
    const dialog=document.createElement("dialog");
    dialog.setAttribute("aria-label","授業記録の対応を確認");
    dialog.style.cssText="box-sizing:border-box; max-width:min(92vw,640px); max-height:85vh; overflow:auto; overflow-wrap:anywhere; padding:20px; border:1px solid var(--border,#bbb); border-radius:16px; background:var(--bg,#fff); color:var(--fg,#111)";
    const old=result.previous_record;
    const snapshot=row => `<p>保存時の予定名: ${escapeHtml(row.record_title ?? "不明（旧形式）")}<br>カレンダー: ${escapeHtml(row.record_calendar_id ?? "不明")}</p>${row.record_observed_title != null ? `<p>比較開始時の観測名（所属未確認）: ${escapeHtml(row.record_observed_title)}<br>観測日時（UTC）: ${escapeHtml(row.record_observed_at || "")}</p>` : ""}<p>完了: ${row.completed ? "済" : "未"}</p>${[["授業予定",row.lesson_plan],["確認テスト",row.confirmation_test],["宿題",row.homework],["授業メモ",row.lesson_memo]].map(([name,value])=>`<p><strong>${name}</strong><br><span style="white-space:pre-wrap">${escapeHtml(value || "（未入力）")}</span></p>`).join("")}`;
    dialog.innerHTML=`<h2>授業記録の対応を確認</h2><p>現在の予定: ${escapeHtml(result.target.title)}<br>${escapeHtml(result.target.start)}<br>カレンダー: ${escapeHtml(result.target.calendar_id)}</p><p>以下は旧記録です。現在の生徒の記録と確認されたものではありません。</p>${snapshot(old)}${result.legacy_source ? `<details><summary>観測・編集を始める前の原記録（所属未確認）</summary>${snapshot(JSON.parse(result.legacy_source.snapshot_json))}</details>` : ""}<p>どちらを選んでも旧記録を履歴に保存します。生徒メモは移動しません。</p><div style="display:grid;gap:12px"><button type="button" class="btn-primary" data-decision="inherit">同じ生徒の名前修正：記録を引き継ぐ</button><button type="button" class="btn-primary" data-decision="separate">別の生徒への入れ替え：空の記録で始める</button><button type="button" class="btn-primary" data-close>判断せず閉じる</button></div><p role="status" class="review-status"></p><details><summary>保存された旧記録の履歴（${result.history.length}件）</summary>${result.history.map(item=>`<article><p>${escapeHtml(item.created_at)} / ${escapeHtml(({inherit:"名前修正として引き継ぎ",separate:"別の生徒として開始",empty_rebind:"空の記録の対応変更"})[item.decision] || item.decision)}</p>${snapshot(JSON.parse(item.snapshot_json))}</article>`).join("")}</details>`;
    dialog.querySelectorAll("button").forEach(item=>item.style.minHeight="44px");
    dialog.addEventListener("close",()=>{dialog.remove();button.focus();});
    dialog.querySelector("[data-close]").onclick=()=>dialog.close();
    dialog.querySelectorAll("[data-decision]").forEach(action=>action.onclick=async()=>{
      dialog.querySelectorAll("button").forEach(item=>item.disabled=true);
      try {
        await apiFetch("/lesson-record",{method:"PUT",body:JSON.stringify({target:result.target,record_revision:old.record_revision,decision:action.dataset.decision})},null);
        lessonPlans.discard(lessonEventKey(result.target));
        dialog.close();
        const context=captureStudentContext();
        await Promise.all([loadRecordTable(),loadCurriculumEvents(context)]);
      } catch(error) {
        dialog.querySelector(".review-status").textContent=error.message+"。閉じて記録を再確認してください。";
        dialog.querySelector("[data-close]").disabled=false;
      }
    });
    document.body.append(dialog);dialog.showModal();
  } catch(error) { showActionError(error); }
  finally {button.disabled=false;}
});


function lessonAttributionNotice(record) {
  return lessonRecordNeedsReview(record) ? '<small role="status">予定名の対応確認が必要です</small>' : '';
}
async function readRecordEntries(events,context=null,{isCurrent=()=>true,onProgress=()=>{},collisionScope=events}={}) {
  const targets=[...new Map(events.filter(event=>!isExcludedScheduleEvent(event)).map(event=>{const ref=lessonEventRef(event);return [lessonEventKey(ref),ref];})).values()];
  // Legacy records use event ID alone. Check the whole observed period before
  // reading today's cards or their predecessors in separate requests.
  const calendars = new Map();
  for (const event of collisionScope) {
    const ref = lessonEventRef(event);
    const ids = calendars.get(ref.id) || new Set();
    ids.add(ref.calendar_id);
    calendars.set(ref.id, ids);
  }
  const collisions=new Set([...calendars].filter(([,values])=>values.size>1).map(([id])=>id));
  const batches=await boundedRead(targets,async(target,signal)=>{
    if(collisions.has(target.id))return [{calendar_event_id:target.id,record_collision:true}];
    const entries=await apiFetch("/lesson-records",{method:"POST",body:JSON.stringify({targets:[target]}),signal},context);
    // The API can return unrelated legacy rows. Only this verified target belongs to this read.
    return entries.filter(row=>row.calendar_event_id===target.id);
  },{isCurrent,onProgress});
  return batches.flat();
}
async function readPreviousEntries(dayEvents,rangeEvents,dayEntries,isCurrent,collisionScope) {
  const map=new Map(dayEntries.map(r=>[r.calendar_event_id,r]));
  const read=event=>attributedLessonRecord(map.get(event.id),lessonEventRef(event));
  const previous=precedingLegacyEvents(dayEvents,rangeEvents,read);
  const owners=[...new Set(dayEvents.map(read).filter(r=>r.record_storage==='d1_owner'&&r.attribution_status==='confirmed'&&r.owner_id).map(r=>r.owner_id))];
  const histories=await boundedRead(owners,(id,signal)=>apiFetch('/lesson-history/records?owner_id='+encodeURIComponent(id),{signal},null),{isCurrent});
  const byOwner=new Map(owners.map((id,i)=>[id,histories[i]]));
  for(const event of dayEvents){const current=read(event);if(current.record_storage==='d1_owner'&&current.attribution_status==='confirmed')previous.push(...precedingOwnerEvents(event,byOwner.get(current.owner_id)||[],rangeEvents));}
  // Re-read the selected predecessor against its live ref/owner; history names never establish identity.
  return readRecordEntries(previous,null,{isCurrent,collisionScope});
}


document.querySelector("#initialize-lesson-baselines").addEventListener("click",async event=>{
  const button=event.currentTarget,status=document.querySelector("#lesson-baseline-progress");
  button.disabled=true;
  const total={inspected:0,observed:0,historical:0,unavailable:0,collisions:0};let cursor="";
  try {
    while(true) {
      const result=await apiFetch("/lesson-baseline/initialize",{method:"POST",body:JSON.stringify({cursor})},null);
      for(const field of Object.keys(total))total[field]+=result[field];
      status.textContent=`比較用の観測を準備中：${total.inspected}件確認、${total.observed}件観測（所属未確認）`;
      if(result.retry_required)throw new Error("カレンダーの取得が中断されました。時間をおいて再試行してください");
      if(result.done){status.textContent=`${total.unavailable||total.collisions ? "比較用の観測は一部未完了です" : "比較用の観測を準備しました"}。${total.observed}件（所属未確認）、開始日前${total.historical}件、個別保留${result.held}件、取得不可${total.unavailable}件、ID重複${total.collisions}件。取得不可・重複は個別に確認してください。`;break;}
      if(result.next_cursor===cursor)throw new Error("準備の進捗を確認できません。再試行してください");
      cursor=result.next_cursor;
      await new Promise(resolve=>setTimeout(resolve,Math.max(1000,result.retry_after_ms||0)));
    }
  } catch(error){status.textContent=error.message+"。再試行しても、作成済みの観測値や旧記録を上書きしません。";}
  finally{button.disabled=false;}
});

attachRecordToasts(els.recordTbody);

const recordCarousel = attachRecordCarousel(els.recordTbody);


const recordProgressTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const recordNextLesson = attachRecordNextLesson(els.recordTbody, {
  today: tokyoDateKey,
  summary: document.getElementById("record-progress-summary"),
  formatStart: (start) => recordProgressTime.format(start),
  reveal(row) {
    if (window.matchMedia("(max-width: 640px)").matches) recordCarousel.reveal(row);
    else row.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
  },
  isActive: () => !window.frameElement?.inert && document.visibilityState === "visible"
    && !els.recordTbody.closest("[hidden]"),
});
setInterval(recordNextLesson.refresh, 30_000);
document.addEventListener("visibilitychange", recordNextLesson.refresh);
if (window.frameElement) {
  new MutationObserver(() => {
    if (!window.frameElement.inert) {
      recordNextLesson.opened();
      requestAnimationFrame(recordNextLesson.refresh);
    }
  }).observe(window.frameElement, { attributes: true, attributeFilter: ["inert"] });
}
