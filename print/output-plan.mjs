// Fixed tests can select either part independently. Sampled tests always keep
// their question pages and use the same selected rows/seed for the answer pages.
export function normalizePrintOutput(settings, { fixed = false, qr = false, changed = "" } = {}) {
  if (settings.outputOrder !== "paired") settings.outputOrder = "grouped";
  if (typeof settings.withAnswer !== "boolean") settings.withAnswer = !qr;
  if (fixed) {
    if (qr || typeof settings.withQuestion !== "boolean") settings.withQuestion = true;
    if (!settings.withQuestion && !settings.withAnswer) {
      // A print job must always have a part selected. Switching either checkbox
      // off when it is the last one automatically selects the other part.
      if (changed === "withQuestion") settings.withAnswer = true;
      else settings.withQuestion = true;
    }
  } else {
    // A corrupted/obsolete saved setting must not expose an answer-only mode
    // for sampled tests.
    delete settings.withQuestion;
  }
  return settings;
}

export function printOutputPlan(sets, settings, { qr = false } = {}) {
  // QR rendering deliberately retains the existing question-first validation
  // path; a WTEST2 answer-only QR strips the question frames after verification.
  const withQuestion = qr || settings.withQuestion !== false;
  const parts = [...(withQuestion ? [false] : []), ...(settings.withAnswer ? [true] : [])];
  if (!qr && settings.outputOrder === "paired" && parts.length === 2) {
    return sets.flatMap(set => parts.map(isAnswer => ({ set, isAnswer })));
  }
  return parts.flatMap(isAnswer => sets.map(set => ({ set, isAnswer })));
}

export function printOutputLabel(settings, explanation = false, setCount = 1, { qr = false } = {}) {
  const withQuestion = qr || settings.withQuestion !== false;
  const answer = explanation ? "解答・解説" : "解答";
  if (!settings.withAnswer) return "問題のみ";
  if (!withQuestion) return answer + "のみ";
  return "問題＋" + answer + (!qr && settings.outputOrder === "paired" && setCount > 1 ? "・1セットずつ" : "");
}
