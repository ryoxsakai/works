import { isWord2Range, readFixedWord2 } from "./print-fixed-word2.js";
import { isTextGrammarSeries, readTextGrammarTest } from "./print-fixed-grammar.js";

// テスト印刷(/print/)用のAPI。出題に使うデータを読み出すだけで、書き込みはしない。
// 本番データの投入はwrangler d1 executeでSQLを流す前提(worker/seed/README.md)。
// 問題の抽選・並べ替えは、プレビューと印刷・問題と解答で順番を揃えるため
// クライアント側でシード付き乱数を使って行う。ここでは条件に合う全件を返す。

const MAX_ROWS = 5000;
const MAX_FIXED_TEST_BYTES = 2 * 1024 * 1024;

async function readFixedTest(env, test, json, headers) {
  // This is reached only after the shared print API verifies the owner browser session.
  // Never expose a general R2 object path or a public URL for the source scans.
  const object = await env.MATERIALS_BUCKET?.get(`print-grammar2-random-review-basic-v1/Test${test}.json`);
  if (!object || object.size > MAX_FIXED_TEST_BYTES) {
    return json({ error: "このテストの原本を取得できませんでした。" }, headers, 503);
  }
  return new Response(object.body, { headers: {
    ...headers,
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  } });
}

async function readWordBooks(env) {
  const { results } = await env.DB.prepare(
    `SELECT b.id, b.name,
            COUNT(e.id) AS entry_count,
            SUM(CASE WHEN e.sub_no > 0 THEN 1 ELSE 0 END) AS derived_count,
            MIN(e.no) AS min_no,
            MAX(e.no) AS max_no
       FROM word_books b
       LEFT JOIN word_entries e ON e.book_id = b.id
      GROUP BY b.id
      ORDER BY b.sort_order, b.id`
  ).all();
  const { results: sections } = await env.DB.prepare(
    "SELECT book_id, section_no, first_no, last_no FROM word_book_sections ORDER BY book_id, section_no"
  ).all();
  return results.map(book => {
    const units = sections.filter(section => section.book_id === book.id)
      .map(({ section_no, first_no, last_no }) => ({ section_no, first_no, last_no }));
    return units.length ? { ...book, units } : book;
  });
}

// target: all(見出し語+派生語) / head(見出し語のみ) / derived(派生語のみ)
// kind:   all / word(単語のみ) / idiom(熟語のみ)
async function readWordEntries(env, bookId, params) {
  const from = Number.parseInt(params.get("from"), 10);
  const to = Number.parseInt(params.get("to"), 10);
  const target = params.get("target") || "all";
  const kind = params.get("kind") || "all";

  const where = ["book_id = ?"];
  const binds = [bookId];
  if (params.has("sections")) {
    const raw = params.get("sections");
    if (!/^[1-9]\d{0,3}(,[1-9]\d{0,3}){0,47}$/.test(raw)) {
      throw Object.assign(new Error("セクションの指定が正しくありません。"), { status: 400 });
    }
    const sections = [...new Set(raw.split(",").map(Number))].sort((a, b) => a - b);
    const { results: units } = await env.DB.prepare(
      "SELECT section_no, first_no, last_no FROM word_book_sections WHERE book_id = ? ORDER BY first_no"
    ).bind(bookId).all();
    const ranges = units.length
      ? units.filter(unit => sections.includes(unit.section_no)).map(unit => [unit.first_no, unit.last_no])
      : sections.map(number => [(number - 1) * 100 + 1, number * 100]);
    if (ranges.length !== sections.length) {
      throw Object.assign(new Error("この教材にないUnitが指定されています。"), { status: 400 });
    }
    const bounds = [];
    for (const [first, last] of ranges) {
      const prior = bounds.at(-1);
      if (prior && first <= prior[1] + 1) prior[1] = Math.max(prior[1], last);
      else bounds.push([first, last]);
    }
    where.push(`(${bounds.map(() => "(no BETWEEN ? AND ?)").join(" OR ")})`);
    binds.push(...bounds.flat());
  } else if (Number.isFinite(from)) {
    where.push("no >= ?");
    binds.push(from);
  }
  if (!params.has("sections") && Number.isFinite(to)) {
    where.push("no <= ?");
    binds.push(to);
  }
  if (target === "head") where.push("sub_no = 0");
  if (target === "derived") where.push("sub_no > 0");
  if (kind === "word" || kind === "idiom") {
    where.push("kind = ?");
    binds.push(kind);
  }

  const { results } = await env.DB.prepare(
    `SELECT id, no, sub_no, kind, headword, meaning, example, example_meaning
       FROM word_entries
      WHERE ${where.join(" AND ")}
      ORDER BY no, sub_no
      LIMIT ${MAX_ROWS}`
  )
    .bind(...binds)
    .all();
  return results;
}

async function readGrammarBooks(env) {
  const [{ results: books }, { results: units }] = await Promise.all([
    env.DB.prepare("SELECT id, name FROM grammar_books ORDER BY sort_order, id").all(),
    env.DB.prepare(
      `SELECT u.id, u.book_id, u.name, COUNT(q.id) AS question_count
         FROM grammar_units u
         LEFT JOIN grammar_questions q ON q.unit_id = u.id
        GROUP BY u.id
        ORDER BY u.sort_order, u.id`
    ).all(),
  ]);
  return books.map((b) => ({ ...b, units: units.filter((u) => u.book_id === b.id) }));
}

async function readGrammarQuestions(env, params) {
  // D1 allows at most 100 bound parameters per statement.
  const unitIds = [...new Set((params.get("unit_ids") || "")
    .split(",")
    .filter((s) => /^\d+$/.test(s))
    .map(Number)
    .filter((id) => id > 0 && Number.isSafeInteger(id)))];
  if (unitIds.length > 100) throw Object.assign(new Error("単元は100件まで選択できます。"), { status: 400 });
  if (unitIds.length === 0) return [];

  const placeholders = unitIds.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT q.id, q.unit_id, u.name AS unit_name, q.no, q.type,
            q.question, q.choices, q.answer, q.explanation
       FROM grammar_questions q
       JOIN grammar_units u ON u.id = q.unit_id
      WHERE q.unit_id IN (${placeholders})
      ORDER BY u.sort_order, u.id, q.no
      LIMIT ${MAX_ROWS}`
  )
    .bind(...unitIds)
    .all();

  return results.map((q) => {
    let choices = null;
    if (q.choices) {
      try {
        choices = JSON.parse(q.choices);
      } catch {
        choices = null;
      }
    }
    return { ...q, choices };
  });
}

// 該当するルートならResponseを、そうでなければnullを返す。
export async function handlePrintRoutes(url, request, env, json, headers) {
  if (request.method !== "GET" || !url.pathname.startsWith("/api/print/")) return null;
  if (url.pathname.startsWith("/api/print/private-packets/")) {
    const { readPrivatePrintPacket } = await import("./print-private-packets.js");
    return readPrivatePrintPacket(url, env, json, headers);
  }

  if (url.pathname === "/api/print/word-books") {
    return json(await readWordBooks(env), headers);
  }

  const entriesMatch = url.pathname.match(/^\/api\/print\/word-books\/(\d+)\/entries$/);
  if (entriesMatch) {
    return json(await readWordEntries(env, Number(entriesMatch[1]), url.searchParams), headers);
  }

  if (url.pathname === "/api/print/grammar-books") {
    return json(await readGrammarBooks(env), headers);
  }

  if (url.pathname === "/api/print/grammar-questions") {
    return json(await readGrammarQuestions(env, url.searchParams), headers);
  }

  const word2 = url.pathname.match(/^\/api\/print\/word2\/([a-z-]+)\/(\d{2})$/);
  if (word2 && isWord2Range(word2[1], word2[2])) {
    const test = await readFixedWord2(env, word2[1], word2[2]);
    return json(test ?? { error: "この範囲の確認テストはまだ利用できません。" }, headers, test ? 200 : 503);
  }

  if (url.pathname === "/api/print/grammar2/medical-availability") {
    const {results}=await env.DB.prepare("SELECT test_no FROM fixed_grammar_tests WHERE series_key='grammar-1000-medical' AND ready=1 AND test_no BETWEEN 1 AND 20 ORDER BY test_no").all();
    const units=results.map(row=>String(row.test_no).padStart(2,"0"));
    return json({unit01:units.includes("01"),units},headers);
  }

  const textTest = url.pathname.match(/^\/api\/print\/grammar2\/([a-z0-9-]+)\/text\/(0[1-9]|1[0-9]|20)$/);
  if (textTest && isTextGrammarSeries(textTest[1], Number(textTest[2]))) {
    const test = await readTextGrammarTest(env, textTest[1], Number(textTest[2]));
    if (test) return json(test, headers);
    return json({ error: "この回のテキストデータはまだ利用できません。" }, headers, 503);
  }

  const fixed = url.pathname.match(/^\/api\/print\/grammar2\/random-review-basic\/(0[1-9]|10)$/);
  if (fixed) return await readFixedTest(env, fixed[1], json, headers);

  return null;
}
