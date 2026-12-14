export const GRAMMAR3_FOLDER = "テスト印刷・文法Ⅲ";
export const GRAMMAR3_BOOKS = new Map([
  ["rapid", ["超特急英文法", "grammar3-review-v1.json"]],
  ["units", ["単元別演習", "grammar3-units-v1.json"]],
  ["1000", ["英文法・語法1000", "grammar3-1000-v1.json"]],
  ["medical1000", ["医学部の英文法・語法1000", "grammar3-medical1000-v2.json"]],
]);
export const GRAMMAR3_TOTAL = 50;
export const GRAMMAR3_LIMIT = 200000;

export function validateGrammar3(packet) {
  const string = (s, max) => typeof s === "string" && s.trim().length > 0 && s.length <= max;
  const invalid = () => { throw new Error("文法Ⅲの教材データが不正です。"); };
  if (packet?.version !== 1 || !Array.isArray(packet.units) || !packet.units.length || packet.units.length > 50) invalid();
  const ids = new Set();
  for (const unit of packet.units) {
    if (!unit || !/^\d{2}$/.test(unit.id) || ids.has(unit.id) || !string(unit.title, 100) ||
        !string(unit.order, 600) || !/^[^\[\]]*\[[^\[\]]+\][^\[\]]*$/.test(unit.order) ||
        !string(unit.orderKey, 600) || !Array.isArray(unit.items) || unit.items.length !== 10) invalid();
    ids.add(unit.id);
    for (const row of unit.items) {
      if (!row || !string(row.ja, 400) || !string(row.en, 500) || !string(row.key, 100)) invalid();
      if (row.options != null && (!Array.isArray(row.options) || row.options.length < 2 || row.options.length > 6 ||
          row.options.some(value => !string(value, 100)) || !row.options.includes(row.key))) invalid();
      if (row.source != null && (typeof row.source !== "string" || row.source.length > 40)) invalid();
      const blanks = [...row.en.matchAll(/\{\{([A-Za-z])\}\}/g)];
      const keys = row.key.split(",").map(x => x.trim());
      if ((row.blankSpaces != null && (!Array.isArray(row.blankSpaces) || row.blankSpaces.length !== blanks.length ||
          row.blankSpaces.some(n => !Number.isInteger(n) || n < 4 || n > 36))) ||
          !blanks.length || blanks.length !== keys.length ||
          blanks.some((b, i) => b[1].toLowerCase() !== keys[i][0]?.toLowerCase()) ||
          /[{}]/.test(row.en.replace(/\{\{[A-Za-z]\}\}/g, ""))) invalid();
    }
  }
  return packet.units;
}

function node(tag, name, value) {
  const el = document.createElement(tag);
  if (name) el.className = name;
  if (value != null) el.textContent = value;
  return el;
}

function english(row, isAnswer) {
  const el = node("p", "g3-en");
  el.lang = "en";
  const keys = row.key.split(",").map(x => x.trim());
  let i = 0;
  for (const [j, token] of row.en.split(/\{\{([A-Za-z])\}\}/).entries()) {
    if (j % 2 === 0) el.append(token);
    else {
      if (isAnswer) el.append(node("span", "g3-key", keys[i]));
      else {
        const blank = node("span", "g3-blank");
        const entry = node("span", "g3-blank-entry", row.options ? "\u00a0" : token);
        entry.style.setProperty("--g3-blank-width", `${Math.max(18, Math.min(41, 8 + (row.blankSpaces?.[i] ?? 10) * 1.15))}mm`);
        blank.append("(", entry, ")");
        el.append(blank);
      }
      i++;
    }
  }
  return el;
}

export function grammar3Body(unit, isAnswer) {
  const section = node("div", "g3-content");
  const hasOptions = unit.items.some(row => row.options);
  if (isAnswer) section.classList.add("g3-answer-content");
  section.append(node("h2", null, isAnswer ? "1　語句挿入（各4点、計40点）" : hasOptions ? "1　空所に入る語句を選び、空所に書きなさい。（各4点）" : "1　日本語に合うように、最初の文字を手がかりに空所に英語を書きなさい。（各4点）"));
  const list = node("ol", "g3-items");
  for (const row of unit.items) {
    const li = node("li");
    if (!row.options || isAnswer) li.append(node("p", "g3-ja", row.ja));
    li.append(english(row, isAnswer));
    if (row.options && !isAnswer) {
      const opts = node("div", "g3-options");
      opts.lang = "en";
      for (const [index, option] of row.options.entries()) {
        opts.append(node("span", null, `(${String.fromCharCode(97 + index)}) ${option}`));
      }
      li.append(opts);
    }
    if (row.source) li.lastElementChild.append(node("small", "g3-source", `〈${row.source}〉`));
    list.append(li);
  }
  section.append(list);
  section.append(node("h2", null, isAnswer ? "2　文整序（10点）" : "2　[　] 内の語句を並べ替えて、英文を完成させなさい。（10点）"));
  const order = node("p", "g3-order", isAnswer ? unit.orderKey : unit.order);
  order.lang = "en";
  section.append(order);
  if (!isAnswer) {
    const [_, prefix, suffix] = unit.order.match(/^([^[]*)\[[^\]]+\](.*)$/);
    const line = node("div", "g3-order-write");
    line.lang = "en";
    if (prefix.trim()) line.append(node("span", null, prefix.trim()));
    const ruled = node("span", "g3-order-rule");
    ruled.setAttribute("aria-hidden", "true");
    line.append(ruled);
    if (suffix.trim()) line.append(node("span", "g3-order-suffix", suffix.trim()));
    section.append(line);
  }
  return section;
}
