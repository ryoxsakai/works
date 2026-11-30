export function syntheticLastMinuteRound(range) {
  return {
    book: "last-minute-vocab",
    range,
    items: Array.from({length: 20}, (_, i) => {
      const number = i + 1;
      if (number <= 4) return { number, kind: "gloss", before: "The synthetic sample has ",
        focus: "a selected phrase", after: `; this is fixture round ${range} only.`, answer: "下線部の模擬解答" };
      if (number <= 8) return { number, kind: "idiom",
        sentence: "If this example works, please [[l]] [[m]] [[k]].", prompt: "うまくいったら知らせてください。",
        answer: "let me know", note: "模擬の補足。" };
      if (number <= 16) return { number, kind: "medical", term: `medical-label-${number}`, answer: "HGFEDCBA"[number - 9] };
      return { number, kind: "pair", first: "The simulation needs a [[t]] before running.", second: "Students may sit a [[t]] today.", answer: "test" };
    }),
    bank: [..."ABCDEFGH"].map((label, index) => ({ label, text: `用語の模擬選択肢 ${index + 1}` })),
  };
}
