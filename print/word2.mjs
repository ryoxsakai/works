export const WORD2_BOOKS = Object.freeze({
  "target-head": { title: "英単語Target 1900", edition: "見出し語", length: 19 },
  "target-derived": { title: "英単語Target 1900", edition: "派生語", length: 19 },
  teppeki: { title: "鉄壁", length: 10 },
});

export const WORD2_QUESTION_COUNT = 20;
export const WORD2_POINTS_PER_QUESTION = 5;

export function word2MaxScore(data) {
  return (WORD2_QUESTION_COUNT - (data.keys.excludeFromScoring?.length || 0)) * WORD2_POINTS_PER_QUESTION;
}

const NUMBERS = Array.from("①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳");
const LETTERS = Array.from("⒜⒝⒞⒟⒠⒡⒢⒣");
const CHOICE_GLOSS_LABELS = ["(a)", "(b)", "(c)", "(d)"];
const pad = (n) => String(n).padStart(2, "0");

export function word2Ranges(book) {
  if (!Object.hasOwn(WORD2_BOOKS, book)) return [];
  return Array.from({ length: WORD2_BOOKS[book].length }, (_, i) => ({
    value: pad(i + 1),
    label: book === "teppeki" ? `#${pad(i * 5 + 1)}-${pad(i * 5 + 5)}` : `Section ${pad(i + 1)}`,
  }));
}

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function item(label, ...content) {
  const el = node("div", "w2-item");
  el.append(node("span", "w2-label", label), ...content);
  return el;
}

function section(body, index, directions, answer) {
  const el = node("section", "w2-section");
  const title = node("h2", "w2-heading", `${index}. ${directions}`);
  if (!answer) title.append(node("span", "w2-points", `〔各${WORD2_POINTS_PER_QUESTION}点〕`));
  el.append(title);
  body.append(el);
  return el;
}

function grid(className, values, toNode) {
  const el = node("div", `w2-grid ${className}`);
  values.forEach((value, i) => el.append(toNode(value, i)));
  return el;
}

function contextLine([prefix, target, suffix, gapBefore, gapAfter]) {
  const el = node("span", "w2-text");
  el.append(prefix + (gapBefore ? " " : ""), node("u", "", target), (gapAfter ? " " : "") + suffix);
  return el;
}

function clozeText(text) {
  const el = node("span", "w2-text");
  const marker = /\(\s*([a-z]?)\s*\)/i.exec(text);
  if (!marker) {
    el.textContent = text;
    return el;
  }
  const blank = node("span", "w2-blank", `( ${marker[1]}　　　 )`);
  el.append(text.slice(0, marker.index), blank, text.slice(marker.index + marker[0].length));
  return el;
}

function answerCell(label, answer, explanation, details) {
  const box = node("div", "w2-text");
  box.append(node("strong", "", answer));
  if (explanation) box.append(node("div", "w2-note", explanation));
  if (details?.translation) {
    const translation = node("div", "w2-note w2-translation");
    translation.append(node("span", "w2-note-label", "和訳："), details.translation);
    box.append(translation);
  }
  if (details?.glosses?.length === CHOICE_GLOSS_LABELS.length) {
    const meanings = node("div", "w2-note w2-choice-glosses");
    details.glosses.forEach((gloss, i) =>
      meanings.append(node("span", "", `${CHOICE_GLOSS_LABELS[i]} ${gloss}`)));
    box.append(meanings);
  }
  return item(label, box);
}

function answers(body, data) {
  const { keys, explanations } = data;
  if (explanations) body.classList.add("w2-answers-detailed");
  const note = (n, fallback = "") => keys.notes?.[String(n)] || fallback;
  const section1 = section(body, 1, "単語の意味", true);
  section1.append(grid("w2-answer-four", data.matching, (word, i) => {
    const a = keys.matching.charCodeAt(i) - 97;
    if (a < 0) return answerCell(NUMBERS[i], "原本に正答なし", note(i + 1));
    return answerCell(NUMBERS[i], `${LETTERS[a]} ${data.meanings[a]}`, note(i + 1, word));
  }));
  const section2 = section(body, 2, "下線部の意味（解答例）", true);
  section2.append(grid("w2-two", data.context, (parts, i) =>
    answerCell(NUMBERS[i + 8], keys.context[i], note(i + 9, parts[1]),
      { translation: explanations?.contextJa?.[i] })));
  const section3 = section(body, 3, "頭文字つき空所", true);
  section3.append(grid("w2-two", data.initial, (prompt, i) => {
    const completed = prompt.replace(/\(\s*[a-z]\s*\)/i, () => keys.initial[i]);
    return answerCell(NUMBERS[i + 12], keys.initial[i], note(i + 13, completed));
  }));
  const section4 = section(body, 4, "空所補充", true);
  section4.append(grid("w2-one", data.choice, ([prompt, options], i) => {
    const a = keys.choice.charCodeAt(i) - 97;
    const details = explanations?.choiceJa?.[i];
    if (a < 0) return answerCell(NUMBERS[i + 16], "原本に正答なし", note(i + 17), details);
    const completed = prompt.replace(/\(\s*\)/, () => options[a]);
    return answerCell(NUMBERS[i + 16], `${LETTERS[a]} ${options[a]}`, note(i + 17, completed), details);
  }));
}

function questions(body, data) {
  const section1 = section(body, 1, data.directions[0]);
  section1.append(
    grid("w2-four", data.matching, (word, i) => item(NUMBERS[i], node("span", "w2-text", word))),
    grid("w2-four w2-meanings", data.meanings, (meaning, i) => item(LETTERS[i], node("span", "w2-text", meaning))),
  );
  section(body, 2, data.directions[1]).append(
    grid("w2-two", data.context, (parts, i) => item(NUMBERS[i + 8], contextLine(parts))),
  );
  section(body, 3, data.directions[2]).append(
    grid("w2-two", data.initial, (prompt, i) => item(NUMBERS[i + 12], clozeText(prompt))),
  );
  const section4 = section(body, 4, data.directions[3]);
  data.choice.forEach(([prompt, options], i) => {
    const row = node("div", "w2-choice-row");
    row.append(item(NUMBERS[i + 16], clozeText(prompt)),
      grid("w2-four w2-choice-options", options, (option, j) =>
        item(LETTERS[j], node("span", "w2-text", option))));
    section4.append(row);
  });
  const response = node("section", "w2-response");
  response.append(node("h2", "w2-answer-title", "解答欄"),
    grid("w2-slots", NUMBERS, (n) => item(n)));
  body.append(response);
}

export function fillWord2Sheet({ sheet, body }, data, isAnswer) {
  sheet.classList.add("word2-sheet");
  body.classList.add("w2-body", isAnswer ? "w2-answers" : "w2-questions");
  if (isAnswer) {
    const unscored = data.keys.excludeFromScoring?.length || 0;
    if (unscored) body.append(node("p", "w2-source-notice", `原本の不備による ${unscored} 問は採点対象外（${word2MaxScore(data)} 点満点）。`));
    answers(body, data);
  }
  else questions(body, data);
  sheet.append(body);
  return sheet;
}
