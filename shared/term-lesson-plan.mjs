import {lessonTitleKey} from './lesson-attribution.js';
import {isScheduledLesson, lessonEventKey, lessonEventRef, sameLessonEvent} from './lesson-plan.js';
import {recordDateRange} from '../tutor/record-date.js';

// 2026年度の冬期以降に始まる学期は、すべて回数別(第N回)に保存するのが標準。
// それより前の学期は予定ごとの保存のまま(特別な場合だけ設定で回数別にできる)。
export const NUMBERED_PLANS_FROM = '2026-12-01';
export function termUsesNumberedPlans(term, modes = {}) {
  const configured=modes?.[term?.id];
  if (typeof configured==='boolean') return configured;
  return /冬[期季]/.test(term?.label || '') || String(term?.start_date || '') >= NUMBERED_PLANS_FROM;
}

// 回数別に保存する授業記録の項目。授業予定(lesson_plan)は従来のterm_lesson_plansに、
// それ以外は同じ「学期・カレンダー・予定名・第N回」のキーでterm_lesson_fieldsに保存する。
export const TERM_LESSON_FIELDS = ['confirmation_test','homework','lesson_memo'];
export const termFieldSlot = (slot, field) => slot ? {term_id:slot.term_id, calendar_id:slot.calendar_id, title:slot.title, ordinal:slot.ordinal, field} : null;
const isPlanSlot = slot => !slot.field || slot.field === 'lesson_plan';
// 授業予定のキーは従来の4要素のまま(保存済みの下書き・状態と互換)。他の項目は末尾に項目名を加える。
export const termPlanKey = slot => JSON.stringify(isPlanSlot(slot)
  ? [slot.term_id, slot.calendar_id, slot.title, slot.ordinal]
  : [slot.term_id, slot.calendar_id, slot.title, slot.ordinal, slot.field]);

// Membership comes from start time in the configured JST term, not event creation
// order or Google Calendar's overlap filter. Event IDs locate today's row only.
export function termLessonPositions(term, events, excluded = []) {
  const positions = new Map(), groups = new Map();
  if (!term?.id) return positions;
  const [lower, upper] = recordDateRange(term.start_date, term.end_date).map(Date.parse);
  for (const event of events) {
    const ref = lessonEventRef(event), start = Date.parse(ref.start);
    if (!isScheduledLesson(ref, excluded) || event.recurrence || start < lower || start >= upper) continue;
    const title = lessonTitleKey(ref.title), group = JSON.stringify([ref.calendar_id, title]);
    if (!groups.has(group)) groups.set(group, {title, items:new Map(), conflict:false});
    const series = groups.get(group), key = lessonEventKey(ref), previous = series.items.get(key);
    if (previous && !sameLessonEvent(previous, ref)) series.conflict = true;
    series.items.set(key, ref);
  }
  for (const {title, items, conflict} of groups.values()) {
    const list = [...items.values()].sort((a,b) => Date.parse(a.start) - Date.parse(b.start));
    if (conflict || list.some((ref,i) => i > 0 && Date.parse(ref.start) < Date.parse(list[i-1].end))) continue;
    for (const [index, ref] of list.entries()) {
      const current = {term_id:Number(term.id), calendar_id:ref.calendar_id, title, ordinal:index+1};
      positions.set(lessonEventKey(ref), {ref,current,next:{...current,ordinal:index+2},nextRef:list[index+1]||null,total:list.length});
    }
  }
  return positions;
}

export function termPosition(positions, event) {
  const ref=lessonEventRef(event), pos=positions.get(lessonEventKey(ref));
  // A move between reading the daily list and reading the term must not show or
  // edit an ordinal against the inconsistent observation.
  return pos && sameLessonEvent(ref,pos.ref) ? pos : null;
}
