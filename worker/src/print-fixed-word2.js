import { LAST_MINUTE_BOOK, isLastMinuteRange, readFixedLastMinuteVocab } from "./print-last-minute-vocab.js";

const FINISH_BOOK = "target-finish";
const maxRange = new Map([["target-head", 19], ["target-derived", 19], ["teppeki", 10], [FINISH_BOOK, 20]]);
const text = (s) => typeof s === "string" && s.trim().length > 0;
const sized = (arr, n, check) => Array.isArray(arr) && arr.length === n && arr.every(check);

export function isWord2Range(book, range) {
  if (book === LAST_MINUTE_BOOK) return isLastMinuteRange(range);
  return /^\d{2}$/.test(range) && Number(range) > 0 && Number(range) <= maxRange.get(book);
}

export function validWord2Explanations(explanations) {
  const bounded = (value) => text(value) && value.length <= 160;
  return !!explanations && sized(explanations.contextJa, 4, bounded)
    && sized(explanations.choiceJa, 4, (row) => !!row && bounded(row.translation)
      && sized(row.glosses, 4, bounded));
}

export function validWord2Payload(data) {
  if (!data || typeof data !== "object" || !data.keys || !maxRange.has(data.book) || !isWord2Range(data.book, data.range)) return false;
  const { keys } = data;
  if (data.book === FINISH_BOOK && (!sized(data.wordNumbers, 20, n => Number.isInteger(n) && n >= 1 && n <= 1900)
    || new Set(data.wordNumbers).size !== 20 || !validWord2Explanations(data.explanations)
    || keys.excludeFromScoring?.length || !/^[a-h]{8}$/.test(keys.matching)
    || new Set(keys.matching).size !== 8 || !/^[a-d]{4}$/.test(keys.choice))) return false;
  return sized(data.directions, 4, text) && sized(data.matching, 8, text) && sized(data.meanings, 8, text)
    && sized(data.context, 4, (arr) => Array.isArray(arr) && arr.length === 5
      && typeof arr[0] === "string" && text(arr[1]) && typeof arr[2] === "string"
      && typeof arr[3] === "boolean" && typeof arr[4] === "boolean")
    && sized(data.initial, 4, text) && sized(data.choice, 4, (arr) =>
      Array.isArray(arr) && arr.length === 2 && text(arr[0]) && sized(arr[1], 4, text))
    && typeof keys.matching === "string" && /^[a-h-]{8}$/.test(keys.matching) && [...keys.matching].every((key,i) => key !== "-" || text(keys.notes?.[String(i+1)]))
    && sized(keys.context, 4, text) && sized(keys.initial, 4, text)
    && typeof keys.choice === "string" && /^[a-d-]{4}$/.test(keys.choice) && [...keys.choice].every((key,i) => key !== "-" || text(keys.notes?.[String(i+17)]))
    && (keys.excludeFromScoring == null || (Array.isArray(keys.excludeFromScoring)
      && new Set(keys.excludeFromScoring).size === keys.excludeFromScoring.length
      && keys.excludeFromScoring.every((n) => Number.isInteger(n) && n >= 1 && n <= 20 && text(keys.notes?.[n]))))
    && [...keys.matching, " ", " ", " ", " ", " ", " ", " ", " ", ...keys.choice]
      .every((key, i) => key !== "-" || keys.excludeFromScoring?.includes(i + 1))
    && (keys.notes == null || (typeof keys.notes === "object" && !Array.isArray(keys.notes)
      && Object.entries(keys.notes).every(([num, note]) => /^(?:[1-9]|1[0-9]|20)$/.test(num) && text(note))));
}

export async function readFixedWord2(env, book, range) {
  if (!isWord2Range(book, range)) return null;
  if (book === LAST_MINUTE_BOOK) return readFixedLastMinuteVocab(env, range);
  const query = book === FINISH_BOOK
    ? env.DB.prepare("SELECT payload FROM fixed_target_finish_tests WHERE range_no = ? AND ready = 1").bind(Number(range))
    : env.DB.prepare("SELECT payload FROM fixed_word2_tests WHERE book_key = ? AND range_no = ? AND ready = 1").bind(book, Number(range));
  const row = await query.first();
  if (!row) return null;
  const data = JSON.parse(row.payload);
  if (data.book !== book || data.range !== range || !validWord2Payload(data)) return null;
  if (!validWord2Explanations(data.explanations)) delete data.explanations;
  return data;
}
