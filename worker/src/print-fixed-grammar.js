// Browser session gating is applied by the parent /api/print router.
const ordinarySeries = new Set(["random-review-basic", "random-review-advanced"]);
const contextualSeries = new Set(["grammar-final-standard", "grammar-final-advanced"]);

export function isTextGrammarSeries(key) {
  return ordinarySeries.has(key) || contextualSeries.has(key);
}

export async function readTextGrammarTest(env, seriesKey, number) {
  if (!isTextGrammarSeries(seriesKey)) return null;
  const test = await env.DB.prepare(`
    SELECT id, series_title, test_no, expected_questions
      FROM fixed_grammar_tests
     WHERE series_key = ? AND test_no = ? AND ready = 1
  `).bind(seriesKey, number).first();
  if (!test) return null;
  const withContext = contextualSeries.has(seriesKey);
  const { results } = await env.DB.prepare(`
    SELECT s.position AS section_position, s.directions,
           q.position, q.source_no, q.kind, q.stem, q.options,
           q.answer_label, q.answer_text, q.explanation
           ${withContext ? ", c.label AS section_label, c.context AS section_context, c.options AS shared_options" : ""}
      FROM fixed_grammar_sections s
      LEFT JOIN fixed_grammar_questions q ON q.section_id = s.id AND q.test_id = s.test_id
      ${withContext ? "LEFT JOIN fixed_grammar_section_context c ON c.section_id = s.id" : ""}
     WHERE s.test_id = ?
     ORDER BY s.position, q.position
  `).bind(test.id).all();
  if (results.length !== test.expected_questions) return null;
  const sections = [];
  let prevNo = null;
  for (const row of results) {
    if (row.source_no == null || (prevNo !== null && row.source_no <= prevNo)) return null;
    // The basic catalog's original numbering is contiguous. Other series may skip labels.
    if (seriesKey === "random-review-basic" && prevNo !== null && row.source_no !== prevNo + 1) return null;
    prevNo = row.source_no;
    let section = sections.at(-1);
    if (!section || section.position !== row.section_position) {
      if (row.section_position !== sections.length + 1) return null;
      section = {position:row.section_position, directions:row.directions, questions:[]};
      if (row.section_context) section.context = row.section_context;
      if (row.section_label) section.label = row.section_label;
      if (row.shared_options != null) {
        const sharedOptions = JSON.parse(row.shared_options);
        if (!Array.isArray(sharedOptions) || !sharedOptions.length ||
            !sharedOptions.every(value => typeof value === "string" && value.trim())) return null;
        section.sharedOptions = sharedOptions;
      }
      sections.push(section);
    }
    if (row.position !== section.questions.length + 1) return null;
    const options = row.options == null ? [] : JSON.parse(row.options);
    if (!Array.isArray(options) || !options.every(value => typeof value === "string")) return null;
    if (row.kind === "choice" && (!row.answer_label || !(options.length ? options : section.sharedOptions)?.[row.answer_label - 1])) return null;
    if (row.kind === "order" && options.length < 2 &&
        !(options.length === 0 && contextualSeries.has(seriesKey) && /\([^()]+ +\/ +[^()]+\)/.test(row.stem))) return null;
    const optionsOnly = row.stem === "[[options-only]]";
    if (optionsOnly && (!contextualSeries.has(seriesKey) || row.kind !== "choice" || options.length < 2)) return null;
    section.questions.push({
      no:row.source_no, kind:row.kind, stem:optionsOnly ? "" : row.stem, options,
      answerLabel:row.answer_label, answer:row.answer_text, explanation:row.explanation,
    });
  }
  return {
    version:2, title:test.series_title, test:String(test.test_no).padStart(2,"0"),
    count:test.expected_questions, sections,
  };
}
