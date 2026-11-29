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
