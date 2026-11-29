import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';
import worker from '../src/index.js';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const origin = 'https://example.invalid';
const sql = read('../migrations/0002_test_print.sql');
const seed = read('../seed/print_dummy.sql');
const email = 'teacher@example.invalid';
const secret = 'synthetic-test-print-session-only';
function fixture() {
  const db = new DatabaseSync(':memory:');
  const env = { ALLOWED_EMAIL: email, ALLOWED_ORIGIN: origin, SESSION_SECRET: secret, DB: {
    prepare(q) {
      const statement = db.prepare(q);
      return { all: async () => ({ results: statement.all() }), bind: (...args) => ({
        all: async () => ({ results: statement.all(...args) }),
      }) };
    }
  } };
  function request(path, {method='GET', auth={}}={}) {
    const headers = { Origin: origin };
    if (auth !== null) {
      const body = Buffer.from(JSON.stringify({ email, exp: Date.now()+60000, ...auth })).toString('base64url');
      const sig = createHmac('sha256', secret).update(body).digest('base64url');
      headers.Authorization = 'Bearer '+body+'.'+sig;
    }
    return worker.fetch(new Request(origin+'/api/print/'+path, { method, headers }), env);
  }
  return { db, request };
}

test('print migration and seed are additive, repeatable and leave edited or unrelated records alone', () => {
  const {db} = fixture();
  db.exec("CREATE TABLE existing_data (value TEXT); INSERT INTO existing_data VALUES ('unchanged');");
  db.exec(sql);
  db.exec(sql);
  db.exec(seed);
  db.exec("INSERT INTO word_books (name) VALUES ('授業資料'); UPDATE word_entries SET meaning='確認済み' WHERE no=1 AND sub_no=0;");
  db.exec(seed);
  assert.equal(db.prepare('SELECT value FROM existing_data').get().value, 'unchanged');
  assert.equal(db.prepare('SELECT count(*) n FROM word_books').get().n, 2);
  assert.deepEqual({...db.prepare("SELECT count(*) n, sum(sub_no>0) derived FROM word_entries").get()}, {n:50,derived:7});
  assert.equal(db.prepare("SELECT meaning FROM word_entries WHERE no=1 AND sub_no=0").get().meaning, '確認済み');
  assert.equal(db.prepare('SELECT count(*) n FROM grammar_units').get().n, 5);
  assert.equal(db.prepare('SELECT count(*) n FROM grammar_questions').get().n, 50);
  db.close();
});

test('Worker API uses the browser session, exposes only GET, and reads the intended study selections', async () => {
  const {db,request} = fixture();
  assert.equal((await request('word-books',{auth:null})).status,401);
  assert.equal((await request('word-books',{auth:{email:'other@example.invalid'}})).status,401);
  assert.equal((await request('word-books',{auth:{aud:'mcp'}})).status,401);
  assert.equal((await request('word-books',{method:'POST'})).status,405);
  assert.equal((await request('missing')).status,404);
  const unready = await request('word-books');
  assert.equal(unready.status,503);
  assert.doesNotMatch(JSON.stringify(await unready.json()),/no such table/i);
  db.exec(sql);
  db.exec(seed);
  const words = await request('word-books');
  assert.equal(words.headers.get('Cache-Control'),'private, no-store');
  const [book] = await words.json();
  assert.equal(book.entry_count,50);
  assert.equal(book.derived_count,7);
  const entries = await (await request('word-books/'+book.id+'/entries?from=1&to=2&target=derived')).json();
  assert.deepEqual(entries.map(e=>e.headword),['decision','improvement']);
  const [grammar] = await (await request('grammar-books')).json();
  assert.equal(grammar.units.length,5);
  const entries2 = await (await request('grammar-questions?unit_ids='+grammar.units.map(u=>u.id).join(','))).json();
  assert.equal(entries2.length,50);
  assert.deepEqual(new Set(entries2.map(q=>q.type)),new Set(['choice','order','error','fill']));
  assert.equal((await request('grammar-questions?unit_ids='+Array.from({length:101},(_,i)=>i+1).join(','))).status,400);
  db.close();
});
