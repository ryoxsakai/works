// Pure display policy for the J originals. No mutation or regrading of the
// stored question, choices, source number, answer index or answer text.
const splitSlash = body => body.split(/\s+[\/／]\s+/).map(x => x.trim());
const legacyBank = /\[([^\[\]\n]+)\]|［([^［］\n]+)］|\(([^()\n]+)\)|（([^（）\n]+)）/g;

export function jInlineChoices(stem) {
  if (/\[word-bank\s+[^\]\n]*frame=(?:"parentheses"|“parentheses”)[^\]\n]*\]/.test(stem)) return true;
  return [...stem.matchAll(/\(([^()\n]+)\)|（([^（）\n]+)）/g)]
    .some(m => {
      const items = splitSlash(m[1] ?? m[2]);
      return items.length >= 2 && items.every(Boolean);
    });
}

export function jChoiceColumns(options, shared = false, series = "") {
  if (!options.length) return 1;
  const max = Math.max(...options.map(s => String(s).replace(/\[[^\]]*\]/g,"").length));
  if (shared) return max > 45 ? 1 : series === "j-grammar-c" && options.length === 5 && max <= 16 ? 3 : Math.min(2,options.length);
  if (max > 46) return 1;
  if (max > 16) return Math.min(2, options.length);
  if (options.length > 4) return series === "j-grammar-c" ? 3 : 2;
  return options.length === 3 ? 3 : Math.min(4,options.length);
}

// Recover only visible, unambiguous English fragments before/after an inline
// bank. Never derive anything from the answer or reorder a single option.
function englishPrefix(before) {
  let line = before.trimEnd().split(/\r?\n/).at(-1) || "";
  const jpEnd = Math.max(line.lastIndexOf("。"),line.lastIndexOf("？"),line.lastIndexOf("！"),line.lastIndexOf("」"));
  if (jpEnd >= 0) line = line.slice(jpEnd+1);
  line = line.trim();
  return /[A-Za-z]/.test(line) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\[\]<>【】]/u.test(line) ? line : "";
}
function englishSuffix(after) {
  let line = after.split(/\r?\n/)[0].trim();
  line = line.split(/[【〈《]|\[(?=[^\]]*[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/u)[0].trimEnd();
  return line && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\[\]<>【】]/u.test(line) ? line : "";
}

export function jOrderParts(stem, options) {
  const none = {prefix:"", suffix:"", replace:null, bankMatches:false};
  // An explicit word-bank is already formatted. Use its exact surrounding
  // surface text if it is the only bank; if it differs from the separate
  // options, preserve both instead of silently hiding conflicting source data.
  const explicit = [...stem.matchAll(/\[word-bank(?:\s+[^\]\r\n]*)?\]([\s\S]*?)\[\/word-bank\]/g)];
  if (explicit.length === 1) {
    const m = explicit[0];
    const body = m[1].trim();
    const items = /\n/.test(body) ? body.split(/\r?\n/).map(s=>s.trim()).filter(Boolean) : splitSlash(body);
    return {prefix:englishPrefix(stem.slice(0,m.index)),suffix:englishSuffix(stem.slice(m.index+m[0].length)),
      replace:null,bankMatches:options.length>0 && JSON.stringify(items)===JSON.stringify(options)};
  }
  if (explicit.length > 1) return none;
  const banks = [...stem.matchAll(legacyBank)].map(m => ({m,items:splitSlash(m[1]??m[2]??m[3]??m[4])}))
    .filter(x=>x.items.length>1 && x.items.every(Boolean));
  if (banks.length === 1) {
    const {m,items} = banks[0];
    const before=stem.slice(0,m.index), after=stem.slice(m.index+m[0].length);
    const matches = !options.length || JSON.stringify(items)===JSON.stringify(options);
    // Bracketed slash lists are already the source style. Keep arbitrary
    // authored text verbatim unless it is exactly the single inline bank.
    return {prefix:englishPrefix(before),suffix:englishSuffix(after),
      replace:matches ? {before,after,items} : null,bankMatches:matches};
  }
  if (banks.length || !options.length || options.some(option=>!option.trim())) return none;
  const missing = [...stem.matchAll(/[（(][ \t\u3000]*[）)]/g)];
  if (missing.length !== 1) return none;
  const m=missing[0], before=stem.slice(0,m.index), after=stem.slice(m.index+m[0].length);
  return {prefix:englishPrefix(before),suffix:englishSuffix(after),replace:{before,after,items:options},bankMatches:true};
}

// The source also puts a choice inside a second quoted dialogue turn. Only
// allow an actually opened reply quote immediately after a closed first turn,
// followed by a closing quote after the slot. No arbitrary detached blanks.
function quotedReplySlot(before, after) {
  const hasReply = /”[ \t\r\n]*“[^“”\r\n]*$/u.test(before);
  const closesReply = /^[^“”\r\n]*”/u.test(after);
  const asciiReply = /"[^"\r\n]*"[ \t\r\n]*"[^"\r\n]*$/u.test(before);
  const asciiClose = /^[^"\r\n]*"/u.test(after);
  return hasReply && closesReply || asciiReply && asciiClose;
}

// A/B's single inline select can be restored from a separately stored options
// array when the direction explicitly calls for selecting inside parentheses.
// The original of B Chapters 13–17 also uses two exact general directions for
// inline selections. Never interpret a shared bank, labelled options, C,
// multiple blanks, or an independently positioned sentence as this form.
export function jInlineChoiceParts(question, directions, series, {unit, sharedOptions} = {}) {
  if (!["j-grammar-a","j-grammar-b"].includes(series) || question.kind !== "choice" ||
      question.combination || question.optionLabels?.length || sharedOptions?.length ||
      ![2,3].includes(question.options.length) || question.options.some(option=>!option.trim()) ||
      jInlineChoices(question.stem)) return null;
  const explicit = /(?:[（(][ \t\u3000]*[）)]|括弧)\s*内(?:から|の)[^。\n]{0,50}(?:選び|選択)/u.test(directions || "");
  const normalized = String(directions ?? "").normalize("NFKC").replace(/\s+/g,"").replace(/[。. ]$/u,"");
  const generic = series === "j-grammar-b" && /^1[3-7]$/.test(String(unit)) &&
    ["適切なものを選びなさい","適切なものを選びなさい。指示のあるものはそれに従って答えなさい"].includes(normalized);
  if (!explicit && !generic) return null;
  const fields = [...question.stem.matchAll(/[（(][ \t\u3000]*[）)]/g)];
  if (fields.length !== 1 || /\[(?:blank|word-bank)(?=[\s/\]])/.test(question.stem)) return null;
  const field = fields[0];
  const before = question.stem.slice(0,field.index), after = question.stem.slice(field.index+field[0].length);
  if (!explicit && (
    // A single empty parenthesis inside an English sentence, not a detached
    // answer box or another labelled/boxed blank or separate slash list.
    /[（(](?:[ \t\u3000]+[A-Za-z][ \t\u3000]*|[A-Za-z][ \t\u3000]+|[A-Z])[）)]/u.test(question.stem) ||
    [...question.stem.matchAll(legacyBank)].some(m=>splitSlash(m[1]??m[2]??m[3]??m[4]).length>1) ||
    ((!englishPrefix(before) || /[.!?][”"]?$/.test(before.trimEnd())) && !/[A-Za-z]/.test(englishSuffix(after)) && !quotedReplySlot(before,after))
  )) return null;
  return {before,after};
}

// A chapter may ask the learner to identify the grammatical role of each
// already numbered underline. The source prints a separate response blank for
// every such label. Only recognize that explicit direction and actual labels;
// never assume the number of blanks or derive labels from the correct answers.
export function jRoleResponseLabels(directions, labels) {
  const normalized = String(directions ?? "").normalize("NFKC").replace(/\s+/g,"");
  if (!/下線部が[SVOCM](?:[、,・][SVOCM]){1,4}のいずれ(?:か)?であるか答えなさい/u.test(normalized) ||
      labels.length < 2 || labels.length > 10 ||
      !labels.every(label=>/^[①-⑩]$/.test(label)) ||
      new Set(labels).size !== labels.length) return null;
  return labels;
}

export function jPrintedNo(label) {
  return /^0+\d+$/.test(label) && Number.isSafeInteger(Number(label)) ? String(Number(label)) : label;
}

export function jSharedMatchingResponse(question, directions, series, sharedOptions) {
  // B's original matching grid has one response parenthesis on each question,
  // separate from the shared bank below. Require the actual shared-bank metadata.
  return series === "j-grammar-b" && ["fill","choice"].includes(question.kind) &&
    !question.options.length && Array.isArray(sharedOptions) && sharedOptions.length >= 2 &&
    /同じ文型のものを選びなさい/u.test(String(directions ?? "").replace(/\s+/g,""));
}

// Used only if the source-format fields do not already declare labels.
export function jDefaultOptionLabels(question, series) {
  return series === "j-grammar-c" && question.kind === "choice" &&
    [4,5].includes(question.options.length) ? Array.from({length:question.options.length},(_,i)=>String.fromCharCode(97+i)) : null;
}

// Other explicit A-pattern instructions have dedicated answer shapes in the
// original. Match the whole task phrase, not merely "文型" or "和訳".
export function jPatternTranslation(directions) {
  const d=String(directions ?? "").normalize("NFKC").replace(/\s+/g,"");
  return /(?:下線部の)?英文の文型を答え[、,]和訳しなさい/u.test(d);
}

export function jComplementResponse(directions, underlineCount) {
  const d=String(directions ?? "").normalize("NFKC").replace(/\s+/g,"");
  return underlineCount===1 && /英文の下線部が補語ならC[、,]目的語ならOと答えなさい/u.test(d);
}

// Some original C prompts ask learners to fill existing slots from a separate
// bracketed word bank. The stored order kind preserves grading, but a second
// detached full-width answer line is not present in the source.
export function jBankSlotPrompt(question, series) {
  if (series !== "j-grammar-c" || question.kind !== "order" || question.options.length) return false;
  const lines = question.stem.trim().split(/\r?\n/);
  if (lines.length < 3) return false;
  const direction = lines[0].normalize("NFKC").replace(/\s+/g, "");
  if (!/^〈空所に\[\]内の語\(句\)を入れて英文を完成させなさい(?:。ただし[1-9]語不要)?。?〉$/u.test(direction)) return false;
  const bank = lines.at(-1).normalize("NFKC").match(/^\[([^\[\]]+)\]$/u);
  if (!bank || splitSlash(bank[1]).filter(Boolean).length < 2) return false;
  const body = lines.slice(1,-1).join("\n").normalize("NFKC");
  return [...body.matchAll(/\([ \t]*\)/g)].length >= 2 && /[A-Za-z]/.test(body);
}

// Original A/B correction tables have a handwritten parenthesis on the right,
// not an additional generic "symbol/correction" answer line. Keep the special
// three labelled slots in A02 separate from the single-response instructions.
export function jCorrectionResponse(question,directions,series,unit,labels) {
  if (question.options.length) return null;
  const d=String(directions ?? "").normalize("NFKC").replace(/\s+/g,"");
  // In these two chapters the original uses the same right-hand response
  // though the stored kind is fill. Match exact source forms, not all fills.
  if (question.kind==="fill" && series==="j-grammar-a") {
    const wordChange=/^0?7$/.test(String(unit)) && question.no>=1 && question.no<=4 &&
      d.endsWith("日本文に合うように、()内の語を変化させなさい。") &&
      [...question.stem.normalize("NFKC").matchAll(/\([a-z]+\)/g)].length===1;
    const prepCheck=String(unit)==="17" && [22,23,38,39,40,41].includes(question.no) &&
      /次の英文の下線部が正しければ[○〇]を、間違っていれば正しい答えを書きなさい。$/u.test(d) &&
      /\[\[u:[^\]]+\]\]/u.test(question.stem);
    return wordChange || prepCheck ? {labels:[]} : null;
  }
  if (question.kind !== "error_correction") return null;
  const first=series==="j-grammar-a" && /^0?1$/.test(String(unit)) &&
    d.endsWith("下線部のうち誤っているものを選んで正しく直しなさい。誤りがなければ○と答えなさい。");
  const check=(series==="j-grammar-a" && /^0?[23]$/.test(String(unit)) || series==="j-grammar-b" && /^0?2$/.test(String(unit))) &&
    d.endsWith("次の英文の下線部が正しければ○を、間違っていれば正しい答えを書きなさい。");
  if (!first && !check) return null;
  if (series==="j-grammar-a" && /^0?2$/.test(String(unit)) && question.no===50) {
    return labels.length===3 && labels.every((label,i)=>label==="("+String.fromCharCode(97+i)+")")
      ? {labels} : null;
  }
  return {labels:[]};
}

// B answers store the Japanese translation in leading quotation marks, followed
// by a separate explanatory line. Only join the first translation/commentary
// boundary; retain internal quoted dialogue and subsequent paragraph breaks.
export function jCompactBExplanation(explanation, series) {
  if (series !== "j-grammar-b" || typeof explanation !== "string") return explanation;
  return explanation.replace(/^(「[\s\S]*?」)[ \t]*\r?\n[ \t]*(?=\S)/u, "$1　");
}
