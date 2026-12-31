import { usesGrammar1000Format, fixedGrammarUnitLabels } from "../../shared/print-grammar-j.mjs";

// Browser session gating is applied by the parent /api/print router.
const ordinarySeries = new Set(["random-review-basic", "random-review-advanced", "showa-grammar-prediction"]);
const contextualSeries = new Set(["grammar-final-standard", "grammar-final-advanced"]);

export function isTextGrammarSeries(key, number) {
  const units = fixedGrammarUnitLabels(key);
  if (units) return units.has(String(number).padStart(2, "0"));
  return (ordinarySeries.has(key) || contextualSeries.has(key)) && Number.isInteger(number) && number >= 1 && number <= 10;
}

function stringList(raw) {
  if (raw == null) return null;
  const value = JSON.parse(raw);
  if (!Array.isArray(value) || !value.length || !value.every(x => typeof x === "string" && x.trim())) throw new Error("Invalid fixed list");
  return value;
}

export function prefixProblemTranslation(explanation, translation) {
  const text = typeof translation === "string" ? translation.trim().replace(/^「([\s\S]*)」$/, "$1") : "";
  if (!text) return explanation;
  const prefix = `「${text}」`;
  return explanation?.trim() ? `${prefix}\n${explanation}` : prefix;
}

export async function readTextGrammarTest(env, seriesKey, number) {
  if (!isTextGrammarSeries(seriesKey, number)) return null;
  const units = fixedGrammarUnitLabels(seriesKey);
  const withFormat = Boolean(units);
  const test = await env.DB.prepare(`
    SELECT id, series_title, test_no, expected_questions
      FROM fixed_grammar_tests
     WHERE series_key = ? AND test_no = ? AND ready = 1
  `).bind(seriesKey, number).first();
  if (!test) return null;
  const hasQuestionTypes = usesGrammar1000Format(seriesKey);
  const withContext = contextualSeries.has(seriesKey) || hasQuestionTypes;
  const { results } = await env.DB.prepare(`
    SELECT s.position AS section_position, s.directions,
           q.position, q.source_no, q.kind, q.stem, q.options,
           q.answer_label, q.answer_text, q.explanation
           ${withContext ? ", c.label AS section_label, c.context AS section_context" : ""}
           ${withContext && !withFormat ? ", c.options AS shared_options" : ""}
           ${withFormat ? ", sformat.source_heading, sformat.shared_options, sformat.shared_option_labels, sformat.shared_placement, qformat.source_label, qformat.option_labels, qformat.answer_labels" : ""}
           ${hasQuestionTypes ? ", qt.question_type, tr.translation" : ""}
      FROM fixed_grammar_sections s
      LEFT JOIN fixed_grammar_questions q ON q.section_id = s.id AND q.test_id = s.test_id
      ${withContext ? "LEFT JOIN fixed_grammar_section_context c ON c.section_id = s.id" : ""}
      ${withFormat ? "LEFT JOIN fixed_grammar_section_format sformat ON sformat.section_id = s.id LEFT JOIN fixed_grammar_question_format qformat ON qformat.question_id = q.id" : ""}
      ${hasQuestionTypes ? "LEFT JOIN fixed_grammar_question_types qt ON qt.question_id = q.id LEFT JOIN fixed_grammar_question_translations tr ON tr.question_id = q.id" : ""}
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
      const shared = stringList(row.shared_options);
      if (shared) section.sharedOptions = shared;
      if (withFormat) {
        if (row.source_heading) section.label = row.source_heading;
        const labels = stringList(row.shared_option_labels);
        if (labels && labels.length !== shared?.length) return null;
        if (labels) section.sharedOptionLabels = labels;
        if (shared && row.shared_placement === "after") section.sharedOptionsPlacement = "after";
      }
      sections.push(section);
    }
    if (row.position !== section.questions.length + 1) return null;
    const options = row.options == null ? [] : JSON.parse(row.options);
    if (!Array.isArray(options) || !options.every(value => typeof value === "string")) return null;
    const optionLabels = withFormat ? stringList(row.option_labels) : null;
    if (optionLabels && optionLabels.length !== options.length) return null;
    const bank = options.length ? options : section.sharedOptions;
    const answerLabels = withFormat && row.answer_labels != null ? JSON.parse(row.answer_labels) : null;
    if (answerLabels && (!Array.isArray(answerLabels) || !answerLabels.length ||
        !answerLabels.every(index => Number.isInteger(index) && index > 0 && bank?.[index - 1]))) return null;
    if (row.kind === "choice" && row.answer_label && !bank?.[row.answer_label - 1]) return null;
    if (row.kind === "choice" && !row.answer_label && !withFormat) return null;
    if (withFormat && !row.source_label) return null;
    const inlineOrderBank = / +\/ +/.test(row.stem) ||
      (usesGrammar1000Format(seriesKey) && /①[\s\S]+②/.test(row.stem));
    if (row.kind === "order" && options.length < 2 &&
        !(options.length === 0 && (contextualSeries.has(seriesKey) || withFormat) && inlineOrderBank)) return null;
    const optionsOnly = row.stem === "[[options-only]]";
    if (optionsOnly && (!(contextualSeries.has(seriesKey) || withFormat) || row.kind !== "choice" || options.length < 2)) return null;
    section.questions.push({
      no:row.source_no, kind:row.kind, stem:optionsOnly ? "" : row.stem, options,
      answerLabel:row.answer_label, answer:row.answer_text, explanation:hasQuestionTypes ? prefixProblemTranslation(row.explanation, row.translation) : row.explanation,
      ...(withFormat ? {sourceLabel:row.source_label} : {}),
      ...(hasQuestionTypes && /^[A-E]$/.test(row.question_type ?? "") ? {questionType:row.question_type} : {}),
      ...(optionLabels ? {optionLabels} : {}),
      ...(answerLabels ? {answerLabels} : {}),
    });
  }
  return {
    version:2, title:test.series_title, test:String(test.test_no).padStart(2,"0"),
    count:test.expected_questions, sections,
    ...(withFormat ? {unitTitle:units.get(String(number).padStart(2, "0"))} : {}),
  };
}
