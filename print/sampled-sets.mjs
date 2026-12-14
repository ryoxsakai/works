// A saved seed keeps the question and answer sheets in the same order.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickQuestions(pool, count, order, seed) {
  if (order === "seq" && count >= pool.length) return pool.slice();
  const rng = mulberry32(seed);
  const orderBy = pool.map((_, index) => index);
  for (let i = orderBy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [orderBy[i], orderBy[j]] = [orderBy[j], orderBy[i]];
  }
  const picks = orderBy.slice(0, count);
  if (order === "seq") picks.sort((a, b) => a - b);
  return picks.map((index) => pool[index]);
}

// The list comes from the textbook, not the order in which the checkboxes were clicked.
// Derive each seed from the group ID so adding/removing another group does not change it.
export function buildSampledSets(pool, { groups, groupOf, split, label, count, order, seed }) {
  if (!split) return [{ groupId: null, label, available: pool.length, questions: pickQuestions(pool, count, order, seed) }];
  const grouped = new Map(groups.map(group => [String(group.id), []]));
  for (const row of pool) grouped.get(String(groupOf(row)))?.push(row);
  return groups.map(({id, label}) => {
    const entries = grouped.get(String(id));
    const groupSeed = (seed ^ Math.imul(Number(id), 0x9e3779b1)) >>> 0;
    return { groupId: String(id), label, available: entries.length, questions: pickQuestions(entries, count, order, groupSeed) };
  });
}

// Callers pass units in book order. Only shorten unambiguous chapter selections.
export function grammarUnitLabel(units) {
  const names = units.map(unit => unit.name);
  if (names.length < 2) return names.join("");
  const ranges = [];
  for (const name of names) {
    const chapter = Number(/^第\s*(\d+)\s*章/.exec(name.trim().normalize("NFKC"))?.[1]);
    const last = ranges.at(-1);
    if (!Number.isSafeInteger(chapter) || chapter < 1 || (last && chapter <= last.end)) {
      return names.join("・");
    }
    if (last && chapter === last.end + 1) last.end = chapter;
    else ranges.push({ start: chapter, end: chapter });
  }
  return ranges.map(({ start, end }) => start === end ? `${start}章` : `${start}〜${end}章`).join("・");
}

// D1 returns no more than 5,000 rows or 100 unit IDs per request. Keep groups
// intact, and surface oversized individual units instead of sampling a clipped pool.
export function grammarUnitBatches(units) {
  const result = [];
  let size = 0;
  for (const unit of units) {
    const rows = Number(unit.question_count || 0);
    if (rows > 5000) throw new Error(`「${unit.name}」の題数が取得上限を超えています。`);
    if (!result.length || size + rows > 5000 || result.at(-1).length >= 100) {
      result.push([]);
      size = 0;
    }
    result.at(-1).push(unit.id);
    size += rows;
  }
  return result;
}
