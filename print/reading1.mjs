export const INTERPRETATION_SERIES = "basic-interpretation";
export const INTERPRETATION_BASIC_SERIES = "english-interpretation-basic";
export const INTERPRETATION_ROUNDS = new Map(Array.from({length:25}, (_, i) => [String(i+1).padStart(2,"0"), `第${i+1}回`]));
export const READING_SERIES = new Map([
  ["high-cloze", {label:"High空所補充", count:5, min:235, max:265, cloze:true}],
  ["high-match", {label:"High内容一致", count:5, min:470, max:530}],
  ["standard-cloze", {label:"Standard空所補充", count:5, min:235, max:265, cloze:true}],
  ["standard-match", {label:"Standard内容一致", count:5, min:375, max:425}],
  ["basic-cloze", {label:"Basic空所補充", count:5, min:235, max:265, cloze:true}],
  ["basic-match", {label:"Basic内容一致", count:4, min:280, max:320}],
  [INTERPRETATION_BASIC_SERIES, {label:"英文解釈 Basic", count:4, interpretation:true}],
  [INTERPRETATION_SERIES, {label:"英文解釈 Standard", count:4, interpretation:true}],
]);

export const READING_FOLDER = "テスト印刷・長文Ⅰデータ";
export const INTERPRETATION_BASIC_FILE = "works-reading1-english-basic-10.json";
export const INTERPRETATION_STANDARD_FILE = "works-reading1-english-standard-25.json";
export const INTERPRETATION_SVOC_FILE = "works-reading1-basic-interpretation-svoc-13.json";
export const INTERPRETATION_ANNOTATED_FILE = "works-reading1-basic-interpretation-subjects.json";
export const READING_MAX_BYTES = 180000;
export const READING_TITLES_FILE = "works-reading1-titles-ja.json";
export const READING_TITLES_MAX_BYTES = 20000;
export const readingFilename = series => `works-reading1-${series}.json`;
export const expositoryFilename = series => `works-reading1-${series}-expository.json`;
export const lexicalFilename = series => `works-reading1-${series}-lexical.json`;
const LEXICAL_SERIES = new Set(["high-cloze", "standard-cloze"]);
const DOMAINS = new Set(["humanities", "natural", "social"]);

export function selectReadingFile(files, series) {
  const editions = series === INTERPRETATION_BASIC_SERIES ? [["basic", INTERPRETATION_BASIC_FILE]] :
    series === INTERPRETATION_SERIES ? [["standard", INTERPRETATION_STANDARD_FILE]] : [
    ...(LEXICAL_SERIES.has(series) ? [["lexical", lexicalFilename(series)]] : []),
    ["expository", expositoryFilename(series)],
    [null, readingFilename(series)],
  ];
  for (const [edition, filename] of editions) {
    const candidates = files.filter(file => file.name === filename);
    if (candidates.length > 1) throw new Error("教材データが重複しています。");
    if (candidates.length === 1) return { file: candidates[0], edition };
  }
  return { file: null, edition: null };
}
const nonEmpty = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const markers = text => Array.from(text.matchAll(/\[\[(\d+)\]\]/g), match => Number(match[1]));
export const readingWordCount = text => text.match(/[A-Za-z0-9]+(?:['’–-][A-Za-z0-9]+)*/g)?.length ?? 0;

const normalizeEnglish = text => text.replace(/\s+/g, " ").trim();
const groupingPairs = {")": "(", "]": "[", "}": "{"};
function validGrouping(marked, body) {
  const stack = [];
  for (const char of marked) {
    if ("([{".includes(char)) stack.push(char);
    else if (Object.hasOwn(groupingPairs, char) && stack.pop() !== groupingPairs[char]) return false;
  }
  return !stack.length && normalizeEnglish(marked.replace(/[()[\]{}]/g, "")) === normalizeEnglish(body);
}

function validSubjects(subjects, text, required) {
  if (subjects == null) return !required;
  if (!Array.isArray(subjects) || !subjects.length || subjects.length > 30) return false;
  let previousEnd = 0;
  const boundary = index => index <= 0 || index >= text.length ||
    !(/[\p{L}\p{N}’']/u.test(text[index - 1]) && /[\p{L}\p{N}’']/u.test(text[index]));
  return subjects.every(part => {
    const {start, end, label} = part ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < previousEnd ||
        end <= start || end > text.length || !/^S[′″]?$/u.test(label ?? "") ||
        !boundary(start) || !boundary(end)) return false;
    const span = text.slice(start, end);
    if (span.trim() !== span || !validGrouping(span, span.replace(/[()[\]{}]/g, ""))) return false;
    previousEnd = end;
    return true;
  });
}

export const INTERPRETATION_EXTRA_FILE = "works-reading1-basic-interpretation-02-10.json";

export function extendInterpretation(base, extra) {
  if (base?.rounds?.length !== 1 || extra?.version !== 1 || extra.series !== INTERPRETATION_SERIES ||
      !Array.isArray(extra.rounds) || extra.rounds.length !== 9)
    throw new Error("第2〜10回の追加教材を確認してください。");
  validateInterpretationPacket(extra, READING_SERIES.get(extra.series), "subjects", 1);
  return {...base, rounds:[...base.rounds, ...extra.rounds]};
}

// Roles are in source order. A clause can be an object or complement
// while its own subject and predicate remain independently marked.
function validRoles(roles, text) {
  if (!Array.isArray(roles) || !roles.length || roles.length > 100) return false;
  const stack = [];
  let previous = -1;
  let previousEnd = -1;
  for (const role of roles) {
    const {start, end, label} = role ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < previous ||
        end <= start || end > text.length || (start === previous && end > previousEnd) || !/^[SVOC][′″‴]?$/u.test(label ?? "")) return false;
    const span = text.slice(start,end);
    if (!span.trim() || span !== span.trim() ||
        /[\p{L}\p{N}’']$/u.test(text.slice(0,start)) && /^[\p{L}\p{N}’']/u.test(span) ||
        /[\p{L}\p{N}’']$/u.test(span) && /^[\p{L}\p{N}’']/u.test(text.slice(end))) return false;
    while (stack.length && start >= stack.at(-1)) stack.pop();
    if (stack.length >= 4 || end > stack.at(-1)) return false;
    stack.push(end);
    previous = start;
    previousEnd = end;
  }
  return roles.some(r => r.label === "V");
}

function validateInterpretationPacket(packet, rule, requireEdition, offset = 0, series = INTERPRETATION_SERIES) {
  const basic = series === INTERPRETATION_BASIC_SERIES;
  const usesRoles = basic || requireEdition === "standard" || requireEdition === "svoc";
  const count = basic ? 10 : requireEdition === "standard" ? INTERPRETATION_ROUNDS.size : requireEdition === "svoc" ? 13 : offset ? 9 : 1;
  if (packet?.version !== 1 || packet.series !== series ||
      (basic && (packet.edition !== "basic" || (requireEdition && requireEdition !== "basic"))) ||
      (requireEdition === "standard" && packet.edition !== "standard") ||
      !Array.isArray(packet.rounds) || packet.rounds.length !== count)
    throw new Error("英文解釈の公開回と教材データが一致しません。");
  packet.rounds.forEach((round, position) => {
    const index = position + offset;
    const first = index * rule.count + 1;
    if (round?.round !== index + 1 || !Array.isArray(round.questions) || round.questions.length !== rule.count)
      throw new Error(`第${index + 1}回：4問の英文解釈データが必要です。`);
    round.questions.forEach((q, j) => {
      if (q?.no !== first + j || !nonEmpty(q.body, 1200) || !nonEmpty(q.marked, 1500) ||
          !validGrouping(q.marked, q.body) || (usesRoles ? !validRoles(q.roles, q.marked) : !validSubjects(q.subjects, q.marked, requireEdition === "subjects")) ||
          !nonEmpty(q.translation, 800) ||
          !Array.isArray(q.points) || q.points.length < 1 || q.points.length > 4 ||
          !q.points.every(point => nonEmpty(point, 300)))
        throw new Error(`第${index + 1}回の問${j + 1}：英文・文型・構造記号・訳出・ポイントを確認してください。`);
    });
  });
  return packet;
}

export function validateReadingPacket(series, packet, {requireExpository = false, requireEdition = null} = {}) {
  const rule = READING_SERIES.get(series);
  if (rule?.interpretation) return validateInterpretationPacket(packet, rule, requireEdition, 0, series);
  if (!rule || packet?.version !== 1 || packet.series !== series || !Array.isArray(packet.rounds) || packet.rounds.length !== 10) {
    throw new Error("長文Ⅰの教材データは、同じ教材の第1回から第10回まで必要です。");
  }
  const domainCounts = new Map(Array.from(DOMAINS, field => [field, 0]));
  const lexical = packet.edition === "lexical";
  const expository = packet.edition === "expository" || lexical;
  if ((requireEdition && packet.edition !== requireEdition) || (requireExpository && !expository))
    throw new Error("指定の版の教材データではありません。");
  if (lexical && !LEXICAL_SERIES.has(series)) throw new Error("語彙重点版の対象教材ではありません。");
  for (const [i, round] of packet.rounds.entries()) {
    const fail = reason => { throw new Error(`第${i + 1}回：${reason}`); };
    if (round?.round !== i + 1 || !nonEmpty(round.title, 120) || !nonEmpty(round.passage, 6000) ||
        !nonEmpty(round.translation, 6000) || !Array.isArray(round.questions) || round.questions.length !== rule.count) {
      fail("本文・全訳・設問の構成が一致しません。");
    }
    if (expository) {
      if (!DOMAINS.has(round.domain) || !nonEmpty(round.titleJa, 100) || !/[ぁ-龯]/u.test(round.titleJa))
        fail("説明文の分野または邦題が登録されていません。");
      domainCounts.set(round.domain, domainCounts.get(round.domain) + 1);
    }
    for (const [j, q] of round.questions.entries()) {
      if (!q || (!rule.cloze && !nonEmpty(q.stem, 300)) || !Array.isArray(q.options) || q.options.length !== 4 ||
          !q.options.every(value => nonEmpty(value, 300)) ||
          new Set(q.options.map(value => value.trim().toLowerCase())).size !== 4 ||
          !Array.isArray(q.meanings) || q.meanings.length !== 4 || !q.meanings.every(value => nonEmpty(value, 350)) ||
          !Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3 || !nonEmpty(q.rationale, 850)) {
        fail(`問${j + 1}の選択肢・解答・解説を確認してください。`);
      }
    }
    if (lexical) {
      const kinds = round.questions.map(q => q.kind).sort().join(",");
      if (kinds !== "grammar,logic,vocabulary,vocabulary,vocabulary")
        fail("語彙3問・文法1問・論理1問が必要です。");
    }
    const expectedMarkers = rule.cloze ? [1, 2, 3, 4, 5] : [];
    if (String(markers(round.passage)) !== String(expectedMarkers) ||
        /\[\[|\]\]/.test(round.passage.replace(/\[\[\d+\]\]/g, ""))) fail("本文の空所番号が一致しません。");
    const completed = round.passage.replace(/\[\[(\d+)\]\]/g, (_, n) => {
      const q = round.questions[Number(n) - 1];
      return q.options[q.answer];
    });
    const length = readingWordCount(completed);
    if (length < rule.min || length > rule.max) fail(`本文の語数（${length}語）が目安の範囲外です。`);
  }
  if (expository && ![...domainCounts.values()].every(n => n >= 3 && n <= 4)) {
    throw new Error("説明文の3分野は各3〜4回が必要です。");
  }
  return packet;
}

export function attachReadingTitles(packet, titles) {
  const rows = titles?.version === 1 && titles?.series?.[packet.series];
  if (!Array.isArray(rows) || rows.length !== packet.rounds.length) return packet;
  return {
    ...packet,
    rounds: packet.rounds.map((round, index) => {
      const row = rows[index];
      return row?.title === round.title && nonEmpty(row.titleJa, 100) && /[ぁ-龯]/u.test(row.titleJa)
        ? { ...round, titleJa: row.titleJa }
        : round;
    }),
  };
}

const el = (tag, cls, text) => {
  const result = document.createElement(tag);
  if (cls) result.className = cls;
  if (text) result.textContent = text;
  return result;
};
const paragraphBlocks = text => text.trim().split(/\n\s*\n/);
const label = index => "ⓐⓑⓒⓓ"[index];

const englishSentences = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("en", { granularity: "sentence" })
  : null;
const nonterminalPeriod = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|Mt|No|Fig|vs)|\be\.g|\bi\.e|\b[A-Z])\.$/;

export function spaceReadingSentences(paragraph) {
  if (!englishSentences) return paragraph;
  // A cloze placeholder can start a sentence. Match with an equal-length stand-in
  // so segment offsets still correspond to the unmodified passage.
  const analysisText = paragraph.replace(/\[\[\d+\]\]/g, token => "X".repeat(token.length));
  const segments = [...englishSentences.segment(analysisText)];
  return segments.map(({ index, segment }, i) => {
    const source = paragraph.slice(index, index + segment.length);
    if (i === segments.length - 1 || nonterminalPeriod.test(source.trimEnd())) return source;
    // Keep the first space visible in HTML and allow wrapping at the second.
    return source.replace(/\s+$/u, "\u00a0 ");
  }).join("");
}

function passageBlock(text, cloze, translated = false) {
  const p = el("p", translated ? "reading-translation" : "reading-passage");
  p.lang = translated ? "ja" : "en";
  const displayText = translated ? text : spaceReadingSentences(text);
  if (!cloze) { p.textContent = displayText; return p; }
  for (const part of displayText.split(/(\[\[\d+\]\])/g)) {
    const marker = /^\[\[(\d+)\]\]$/.exec(part);
    if (!marker) { p.append(part); continue; }
    const blank = el("span", "reading-blank", marker[1]);
    blank.setAttribute("aria-label", `空所${marker[1]}`);
    p.append(blank);
  }
  return p;
}

function choiceRows(list, lang, across = false) {
  const grid = el("div", across ? "reading-options reading-options-across" : "reading-options");
  grid.lang = lang;
  list.forEach((text, i) => {
    const row = el("div", "reading-option");
    row.append(el("span", "", label(i)), el("span", "", text));
    grid.append(row);
  });
  return grid;
}

function interpretationPassage(q, isAnswer) {
  const p = el("p", "reading-passage reading-interpretation-passage");
  p.lang = "en";
  const roles = q.roles ?? q.subjects;
  if (!isAnswer || !roles?.length) {
    p.textContent = isAnswer ? q.marked : spaceReadingSentences(q.body);
    return p;
  }
  let cursor = 0;
  // When nested roles start on the same word, keep their labels next to that word.
  const pending = [];
  function appendRange(parent, from, limit) {
    let offset = from;
    let height = 0;
    while (cursor < roles.length && roles[cursor].start < limit) {
      const {start, end, label} = roles[cursor++];
      parent.append(q.marked.slice(offset, start));
      const underline = el("u", "reading-interpretation-subject");
      const head = el("span", "reading-interpretation-subject-head");
      const sub = el("sub", "reading-interpretation-subject-label", label);
      sub.setAttribute("aria-hidden", "true");
      const next = Math.min(end, roles[cursor]?.start ?? end);
      const first = q.marked.slice(start, next).match(/^\S+/u)?.[0] ?? "";
      pending.push(sub);
      if (first) {
        head.append(...pending.splice(0), first);
        underline.append(head);
      }
      const inner = appendRange(underline, start + first.length, end);
      if (inner) {
        underline.style.textUnderlineOffset = (0.15 + 0.14 * inner) + "em";
        underline.style.textDecorationThickness = "0.6pt";
      }
      height = Math.max(height, inner + 1);
      parent.append(underline);
      offset = end;
    }
    parent.append(q.marked.slice(offset, limit));
    return height;
  }
  appendRange(p, 0, q.marked.length);
  return p;
}

function interpretationBlocks(round, {isAnswer}) {
  return round.questions.map((q, index) => {
    const group = el("section", "reading-interpretation-block");
    if (index === 0 && isAnswer) group.append(el("p", "reading-instructions",
      "()：句　[]：従属節　{}：並列の語句" +
      (round.questions[0]?.roles ? "　S 主語　V 動詞　O 目的語　C 補語　｜　′・″・‴ は節の深さ" :
        round.questions.some(question => question.subjects?.length) ? "　S・S′：主語（同じ文の次の主語はS′）" : "")));
    const row = el("div", "reading-question reading-interpretation-question");
    const content = el("div");
    content.append(interpretationPassage(q, isAnswer));
    if (isAnswer) {
      const translation = el("p", "reading-interpretation-translation");
      translation.append(el("strong", "", "訳出"), "　", q.translation);
      const points = el("div", "reading-interpretation-points");
      points.append(el("strong", "", "ポイント"));
      const list = el("ul");
      q.points.forEach(point => list.append(el("li", "", point)));
      points.append(list);
      content.append(translation, points);
    } else {
      const lines = el("div", "reading-interpretation-lines");
      lines.setAttribute("aria-label", "解答欄");
      for (let i = 0; i < 4; i++) lines.append(el("div", "reading-interpretation-line"));
      content.append(lines);
    }
    row.append(el("strong", "reading-number", `(${index + 1})`), content);
    group.append(row);
    return group;
  });
}

export function readingBlocks(round, rule, { showTitle, isAnswer }) {
  if (rule.interpretation) return interpretationBlocks(round, {isAnswer});
  const blocks = [];
  if (!isAnswer) {
    blocks.push(el("p", "reading-instructions", rule.cloze
      ? "次の英文を読み、空所 (1)〜(5) に入る最も適切なものを ⓐ〜ⓓ から1つずつ選びなさい。"
      : "次の英文を読み、各設問に対する最も適切な答えを ⓐ〜ⓓ から1つずつ選びなさい。"));
  }
  const printedTitle = isAnswer ? round.titleJa : round.title;
  const heading = showTitle && printedTitle ? el("h2", "reading-title", printedTitle) : null;
  if (heading) heading.lang = isAnswer ? "ja" : "en";
  const paragraphs = paragraphBlocks(isAnswer ? round.translation : round.passage);
  const first = el("div");
  if (heading) first.append(heading);
  if (isAnswer) first.append(el("h2", "reading-section-heading", "全訳"));
  first.append(passageBlock(paragraphs[0], !isAnswer && rule.cloze, isAnswer));
  blocks.push(first, ...paragraphs.slice(1).map(text => passageBlock(text, !isAnswer && rule.cloze, isAnswer)));

  round.questions.forEach((q, i) => {
    const row = el("div", "reading-question");
    const no = el("strong", "reading-number", `(${i + 1})`);
    const questionText = el("div");
    if (isAnswer) {
      const key = el("div", "reading-key");
      const word = el("span", "", q.options[q.answer]);
      word.lang = "en";
      key.append(el("strong", "", `正答 ${label(q.answer)}`), " ", word);
      questionText.append(key, choiceRows(q.meanings, "ja", rule.cloze));
      const grounds = el("p", "reading-rationale");
      grounds.append(el("strong", "", "根拠"), "　", q.rationale);
      questionText.append(grounds);
    } else {
      if (!rule.cloze) {
        const stem = el("p", "reading-stem", q.stem);
        stem.lang = "en";
        questionText.append(stem);
      }
      questionText.append(choiceRows(q.options, "en", rule.cloze));
    }
    row.append(no, questionText);
    if (isAnswer && i === 0) {
      const group = el("div");
      group.append(el("h2", "reading-section-heading reading-explanations-title", "解答・解説"), row);
      blocks.push(group);
    } else blocks.push(row);
  });
  return blocks;
}

