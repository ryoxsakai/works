export const READING_SERIES = new Map([
  ["high-cloze", {label:"High空所補充", count:5, min:235, max:265, cloze:true}],
  ["high-match", {label:"High内容一致", count:5, min:470, max:530}],
  ["standard-cloze", {label:"Standard空所補充", count:5, min:235, max:265, cloze:true}],
  ["standard-match", {label:"Standard内容一致", count:5, min:375, max:425}],
  ["basic-cloze", {label:"Basic空所補充", count:5, min:235, max:265, cloze:true}],
  ["basic-match", {label:"Basic内容一致", count:4, min:280, max:320}],
]);

export const READING_FOLDER = "テスト印刷・長文Ⅰデータ";
export const READING_MAX_BYTES = 180000;
export const READING_TITLES_FILE = "works-reading1-titles-ja.json";
export const READING_TITLES_MAX_BYTES = 20000;
export const readingFilename = series => `works-reading1-${series}.json`;
export const expositoryFilename = series => `works-reading1-${series}-expository.json`;
export const lexicalFilename = series => `works-reading1-${series}-lexical.json`;
const LEXICAL_SERIES = new Set(["high-cloze", "standard-cloze"]);
const DOMAINS = new Set(["humanities", "natural", "social"]);

export function selectReadingFile(files, series) {
  const editions = [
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

export function validateReadingPacket(series, packet, {requireExpository = false, requireEdition = null} = {}) {
  const rule = READING_SERIES.get(series);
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

export function readingBlocks(round, rule, { showTitle, isAnswer }) {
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
