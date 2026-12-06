// The numbered exercise PDFs have one A, B and C set for each of these units.
export const J_GRAMMAR_SERIES = new Map(
  ["A", "B", "C"].map(letter => [`j-grammar-${letter.toLowerCase()}`, `Jシリーズ英文法 ${letter}問題`]),
);
export const J_GRAMMAR_UNITS = new Map([
  "文型", "時制", "助動詞", "受動態", "不定詞", "動名詞", "分詞", "接続詞", "関係詞",
  "比較", "仮定法", "否定", "特殊構文", "名詞・冠詞", "代名詞", "形容詞・副詞", "前置詞",
].map((name, i) => {
  const no = String(i + 1).padStart(2, "0");
  return [no, `${no} ${name}`];
}));

export const GRAMMAR_1000_KEY = "grammar-1000";
export const GRAMMAR_1000_TITLE = "英文法・語法 1000";
export const GRAMMAR_1000_UNITS = new Map(Array.from({ length: 20 }, (_, index) => {
  const no = String(index + 1).padStart(2, "0");
  return [no, `Unit ${no}`];
}));

export const MEDICAL_GRAMMAR_1000_KEY = "grammar-1000-medical";
export const MEDICAL_GRAMMAR_1000_TITLE = "医学部の英文法・語法1000";
// Publish only validated and deployed units; a release must expand both together.
const MEDICAL_GRAMMAR_1000_UNITS = new Map([["01", "Unit 01"]]);
export function usesGrammar1000Format(series) {
  return series === GRAMMAR_1000_KEY || series === MEDICAL_GRAMMAR_1000_KEY;
}

export function fixedGrammarUnitLabels(series) {
  if (series === GRAMMAR_1000_KEY) return GRAMMAR_1000_UNITS;
  if (series === MEDICAL_GRAMMAR_1000_KEY) return MEDICAL_GRAMMAR_1000_UNITS;
  if (J_GRAMMAR_SERIES.has(series)) return J_GRAMMAR_UNITS;
  return null;
}
