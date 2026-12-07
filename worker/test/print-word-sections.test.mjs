import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { handlePrintRoutes } from "../src/print.js";

test("source-defined units select exact numbers without changing older books", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0002_test_print.sql", import.meta.url), "utf8"));
  const migration = readFileSync(new URL("../migrations/word-book-sections.sql", import.meta.url), "utf8");
  db.exec(migration);
  db.exec(migration);
  db.exec(`
    INSERT INTO word_books (id, name, sort_order) VALUES (1, '既存', -10), (2, '新規教材', 0);
    INSERT INTO word_book_sections VALUES (2,1,1,120),(2,2,121,240),(2,3,241,399);
    INSERT INTO word_entries (book_id,no,headword,meaning) VALUES
      (1,100,'a','甲'), (1,101,'b','乙'), (2,100,'a','甲'), (2,120,'b','乙'),
      (2,121,'c','丙'), (2,240,'d','丁'), (2,241,'e','戊');
  `);
  const env = { DB: { prepare(sql) {
    const statement = db.prepare(sql);
    const all = (...args) => ({ results: statement.all(...args).map(row => ({ ...row })) });
    return { all, bind: (...args) => ({ all: () => all(...args) }) };
  } } };
  const get = async path => {
    const url = new URL(path, "https://example.test/api/print/");
    return (await handlePrintRoutes(url, new Request(url), env, body => Response.json(body), {})).json();
  };
  const books = await get("word-books");
  assert.deepEqual(books.map(book => book.name), ["既存", "新規教材"]);
  assert.equal(books[0].units, undefined);
  assert.deepEqual(books[1].units[1], { section_no: 2, first_no: 121, last_no: 240 });
  const numbers = async (book, query) => (await get(`word-books/${book}/entries?${query}`)).map(row => row.no);
  assert.deepEqual(await numbers(1,"sections=1"), [100]);
  assert.deepEqual(await numbers(2,"sections=1,3"), [100,120,241]);
  assert.deepEqual(await numbers(2,"sections=2,1,2"), [100,120,121,240]);
  assert.deepEqual(await numbers(2,"from=120&to=121"), [120,121]);
  await assert.rejects(numbers(2,"sections=4"), {status: 400});
  db.close();
});
