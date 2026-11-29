// B問題のみ。原データは変えず、二つの3択を印刷時に組み合わせる。
export function combineJGrammarBChoices(series, question) {
  if (series !== "j-grammar-b" || !["fill", "choice"].includes(question.kind) ||
      question.options.length || typeof question.answer !== "string" || question.answerLabel != null || question.answerLabels?.length) return question;

  const groups = Array.from(question.stem.matchAll(/\(([^()]*)\)|（([^（）]*)）/g),
    match => ({ match, options: (match[1] ?? match[2]).split(/[\/／]/).map(value => value.trim()) }))
    .filter(group => group.options.length > 1);
  if (groups.length !== 2 || groups.some(({ options }) =>
    options.length !== 3 || options.includes("") || new Set(options).size !== 3)) return question;

  const [first, second] = groups.map(group => group.options);
  const answers = question.answer.split(/\s*[;；,，、\/／]\s*/);
  if (answers.length !== 2) return question;
  const firstIndex = first.indexOf(answers[0].trim());
  const secondIndex = second.indexOf(answers[1].trim());
  if (firstIndex < 0 || secondIndex < 0) return question;

  let stem = question.stem;
  for (const { match } of groups.reverse()) {
    stem = stem.slice(0, match.index) + "( )" + stem.slice(match.index + match[0].length);
  }
  return {
    ...question,
    kind: "choice",
    stem,
    options: first.flatMap(left => second.map(right => left + " / " + right)),
    answerLabel: firstIndex * second.length + secondIndex + 1,
    answer: first[firstIndex] + " / " + second[secondIndex],
    combination: true,
  };
}
