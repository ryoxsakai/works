export const GRAMMAR3_FOLDER = "テスト印刷・文法Ⅲ";
export const GRAMMAR3_BOOKS = new Map([
  ["rapid", ["超特急英文法", "grammar3-review-v1.json"]],
  ["units", ["単元別演習", "grammar3-units-v1.json"]],
  ["1000", ["英文法・語法1000", "grammar3-1000-v1.json"]],
  ["medical1000", ["医学部の英文法・語法1000", "grammar3-medical1000-v1.json"]],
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
      const blanks = [...row.en.matchAll(/\{\{([A-Za-z])\}\}/g)];
      const keys = row.key.split(",").map(x => x.trim());
      if (!blanks.length || blanks.length !== keys.length ||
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
    else el.append(node("span", isAnswer ? "g3-key" : "g3-blank", isAnswer ? keys[i++] : token));
  }
  return el;
}

export function grammar3Body(unit, isAnswer) {
  const section = node("div", "g3-content");
  section.append(node("h2", null, isAnswer ? "1　語句挿入（各4点、計40点）" : "1　日本語に合うように、最初の文字を手がかりに空所に英語を書きなさい。（各4点）"));
  const list = node("ol", "g3-items");
  for (const row of unit.items) {
    const li = node("li");
    li.append(node("p", "g3-ja", row.ja), english(row, isAnswer));
    list.append(li);
  }
  section.append(list);
  section.append(node("h2", null, isAnswer ? "2　文整序（10点）" : "2　[　] 内の語句を並べ替えて、英文を完成させなさい。（10点）"));
  const order = node("p", "g3-order", isAnswer ? unit.orderKey : unit.order);
  order.lang = "en";
  section.append(order);
  if (!isAnswer) section.append(node("div", "g3-rule"), node("div", "g3-rule"));
  return section;
}
