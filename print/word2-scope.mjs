export const WORD2_SCOPE_BOOK = "last-minute-vocab";
export const WORD2_SCOPE_FOLDER = "テスト印刷・医学部直前語彙";
export const WORD2_SCOPE_FILE = "medical-vocab-scope-v3.json";
export const WORD2_SCOPE_MAX_BYTES = 150000;
export const WORD2_SCOPE_GROUPS = Object.freeze([
  ["idioms", "イディオム"], ["polysemy", "多義語"], ["medical", "医系表現"],
]);

export function validateWord2Scope(packet) {
  const fail = () => { throw new Error("出題範囲の教材データを読み込めません。"); };
  const string = (value, max) => typeof value === "string" && value.trim().length > 0 &&
    value.length <= max && !/[\u0000-\u001f]/u.test(value);
  if (packet?.schema !== 1 || !Array.isArray(packet.groups) ||
      packet.groups.length !== WORD2_SCOPE_GROUPS.length) fail();
  let total = 0;
  return WORD2_SCOPE_GROUPS.map(([id, label], index) => {
    const group = packet.groups[index];
    if (group?.id !== id || !Array.isArray(group.entries) || !group.entries.length ||
        (total += group.entries.length) > 1200) fail();
    const seen = new Set();
    return {id, label, entries:group.entries.map(item => {
      if (!string(item?.term, 110) || typeof item.tested !== "boolean" ||
          !Array.isArray(item.meanings) || !item.meanings.length ||
          item.meanings.length > 24 || item.meanings.some(m => !string(m, 220))) fail();
      const key = item.term.trim().normalize("NFKC").toLowerCase();
      if (seen.has(key)) fail();
      seen.add(key);
      return {term:item.term, meanings:item.meanings, tested:item.tested};
    })};
  });
}

export function word2ScopeLayout(paper) {
  return paper === "A3" ? {paper:"A3", orientation:"landscape", columns:4} :
    {paper:"A4", orientation:"portrait", columns:2};
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function formatWord2ScopeMeanings(group, meanings) {
  return meanings.map((meaning, index) => {
    if (group !== "polysemy") return meaning;
    const ordinal = index < 20 ? 0x2460 + index : 0x3251 + (index - 20);
    return String.fromCodePoint(ordinal) + "\u00a0" + meaning;
  }).join(" ／ ");
}

// Rows are atomic and measured at actual paper width. Do not depend on the
// browser's varying multi-column print fragmentation or split a word's senses.
export function mountWord2Scope(groups, {columns, boldTested = true, createPage}) {
  let page, column;
  let columnIndex = columns;
  let pages = 0;
  const nextColumn = () => {
    if (columnIndex === columns) {
      page = createPage(++pages);
      columnIndex = 0;
    }
    column = page.children[columnIndex++];
  };
  nextColumn();
  for (const {id, label, entries} of groups) {
    let needsHeading = true;
    for (const {term, meanings, tested} of entries) {
      const row = element("p", "w2-scope-row");
      const headword = element("span", "w2-scope-headword");
      const box = element("span", "w2-scope-check");
      box.setAttribute("aria-hidden", "true");
      const word = element(tested && boldTested ? "strong" : "span", "w2-scope-term", term);
      headword.append(box, word);
      row.append(headword, element("span", "w2-scope-meanings", formatWord2ScopeMeanings(id, meanings)));
      const put = () => {
        const heading = needsHeading ? element("h2", "w2-scope-group", `${label} ${entries.length}`) : null;
        if (heading) column.append(heading);
        column.append(row);
        // Real unscaled column height is identical in preview and print.
        return heading;
      };
      const heading = put();
      if (column.scrollHeight > column.clientHeight) {
        row.remove();
        heading?.remove();
        nextColumn();
        put();
        if (column.scrollHeight > column.clientHeight)
          throw new Error("用紙に収まらない語彙項目があります。");
      }
      needsHeading = false;
    }
  }
  return pages;
}
