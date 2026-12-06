export const LAST_MINUTE_BOOK = "last-minute-vocab";
export const isLastMinuteRange = (range) => typeof range === "string" && /^(?:0[1-9]|1[0-9]|20)$/.test(range);

const record = (value) => value && typeof value === "object" && !Array.isArray(value);
const bounded = (value, limit = 180) => typeof value === "string" && value.length <= limit
  && !/[\r\n\t]/.test(value);
const text = (value, limit) => bounded(value, limit) && value.trim().length > 0;
const labels = "ABCDEFGH";
const blanks = (s) => Array.from(s.matchAll(/\[\[([A-Za-z])\]\]/g), (m) => m[1]);
function plain(s, limit) {
  return text(s, limit) && !/\[\[|\]\]/.test(s);
}
function cloze(s) {
  return text(s, 160) && !/\[\[|\]\]/.test(s.replace(/\[\[[A-Za-z]\]\]/g, ""));
}

export function validLastMinutePayload(data) {
  if (!record(data) || data.book !== LAST_MINUTE_BOOK || !isLastMinuteRange(data.range)
    || !Array.isArray(data.items) || data.items.length !== 20
    || !Array.isArray(data.bank) || data.bank.length !== labels.length
    || !Array.from(data.bank).every((option, i) => record(option) && option.label === labels[i] && plain(option.text, 60))
    || new Set(data.bank.map((option) => option.text.trim())).size !== labels.length) return false;
  const keys = new Set();
  return Array.from(data.items).every((item, i) => {
    const n = i + 1;
    if (!record(item) || item.number !== n || !plain(item.answer, 120)
      || (item.note != null && !plain(item.note, 150))) return false;
    if (n <= 16 && ["third", "senses", "thirdNote", "translations"].some((key) => Object.hasOwn(item, key))) return false;
    if (n <= 4) {
      return item.kind === "gloss" && bounded(item.before, 130) && bounded(item.after, 130)
        && plain(item.focus, 70) && item.before.length + item.focus.length + item.after.length <= 160;
    }
    if (n <= 8) {
      if (item.kind !== "idiom" || !cloze(item.sentence) || !plain(item.prompt, 90)) return false;
      const initials = blanks(item.sentence);
      return initials.length > 0 && initials.length <= 5;
    }
    if (n <= 16) {
      if (item.kind !== "medical" || !plain(item.term, 70) || !/^[A-H]$/.test(item.answer) || keys.has(item.answer)) return false;
      keys.add(item.answer);
      return true;
    }
    if (item.kind !== "pair" || !cloze(item.first) || !cloze(item.second) || !/^[A-Za-z][a-z'-]*$/i.test(item.answer)) return false;
    const first = blanks(item.first), second = blanks(item.second);
    const initial = item.answer[0].toLowerCase();
    if (first.length !== 1 || second.length !== 1
      || first[0].toLowerCase() !== initial || second[0].toLowerCase() !== initial) return false;
    if (!Object.hasOwn(item, "third")) return !Object.hasOwn(item, "senses") && !Object.hasOwn(item, "thirdNote") && !Object.hasOwn(item, "translations");
    if (!cloze(item.third)) return false;
    const third = blanks(item.third);
    return third.length === 1 && third[0].toLowerCase() === initial
      && Array.isArray(item.senses) && item.senses.length === 3
      && Array.from(item.senses).every((sense) => plain(sense, 45))
      && (!Object.hasOwn(item, "thirdNote") || plain(item.thirdNote, 100))
      && (!Object.hasOwn(item, "translations") || (Array.isArray(item.translations)
        && item.translations.length === 3 && Array.from(item.translations).every((value) => plain(value, 120))));
  });
}

export async function readFixedLastMinuteVocab(env, range) {
  if (!isLastMinuteRange(range)) return null;
  const row = await env.DB.prepare(
    "SELECT payload FROM fixed_last_minute_vocab_tests WHERE range_no = ? AND ready = 1",
  ).bind(Number(range)).first();
  if (!row) return null;
  let data;
  try { data = JSON.parse(row.payload); } catch { return null; }
  if (data?.range !== range || !validLastMinutePayload(data)) return null;
  // The original Round 1 source inferred "do" from the first-letter hint.
  // Honor the reviewed key on older stored rows, without modifying the bank,
  // other questions, or a later editorial correction.
  const item = data.items[5];
  if (range === "01" && item.number === 6 && item.kind === "idiom"
      && item.sentence === "[[d]] with A" && item.prompt === "Aなしで済ます" && item.answer === "do") {
    item.answer = "dispense";
  }
  return data;
}
