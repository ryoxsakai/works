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
const fixedSql = read('../migrations/0003_fixed_grammar_tests.sql');
const email = 'teacher@example.invalid';
const secret = 'synthetic-test-print-session-only';
function fixture(extra = {}) {
  const db = new DatabaseSync(':memory:');
  const env = { ALLOWED_EMAIL: email, ALLOWED_ORIGIN: origin, SESSION_SECRET: secret, DB: {
    prepare(q) {
      const statement = db.prepare(q);
      return { all: async () => ({ results: statement.all() }), bind: (...args) => ({
        all: async () => ({ results: statement.all(...args) }),
        first: async () => statement.get(...args) ?? null,
      }) };
    }
  }, ...extra };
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


test('fixed Grammar II sheets use private, size-limited keys and are not readable without a browser session', async () => {
  const keys = [];
  const {db,request} = fixture({ MATERIALS_BUCKET: { async get(key) {
    keys.push(key);
    if (key.endsWith('Test10.json')) return null;
    if (key.endsWith('Test09.json')) return {size: 3 * 1024 * 1024, body: 'oversized fixture'};
    const data = JSON.stringify({version: 1, test: key.slice(-7,-5)});
    return {size: data.length, body: data};
  } } });
  const path = n => 'grammar2/random-review-basic/' + n;
  assert.equal((await request(path('01'), {auth: null})).status, 401);
  assert.equal((await request(path('01'), {auth: {scope: 'read', aud: 'mcp'}})).status, 401);
  assert.equal((await request(path('01'), {method: 'POST'})).status, 405);
  for (const n of ['00','11','1','%30%31','01/unknown']) assert.equal((await request(path(n))).status, 404);
  assert.deepEqual(keys, []);
  const valid = await request(path('01') + '?key=outside-private-prefix');
  assert.equal(valid.status, 200);
  assert.match(valid.headers.get('Content-Type'), /^application\/json/);
  assert.equal(valid.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(valid.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await valid.json(), {version: 1, test: '01'});
  assert.equal((await request(path('09'))).status, 503);
  assert.equal((await request(path('10'))).status, 503);
  assert.deepEqual(keys, ['01','09','10'].map(n => 'print-grammar2-random-review-basic-v1/Test' + n + '.json'));
  db.close();
});

test('fixed Grammar II reads ordered DB text with owner-only access; incomplete editions stay hidden', async () => {
  const {db,request} = fixture();
  const target = 'grammar2/random-review-basic/text/01';
  assert.equal((await request(target,{auth:null})).status,401);
  assert.equal((await request(target,{auth:{aud:'mcp'}})).status,401);
  assert.equal((await request(target,{method:'POST'})).status,405);
  assert.equal((await request(target)).status,503);
  db.exec(fixedSql);
  db.exec(fixedSql);
  db.exec(`INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready)
    VALUES(1,'random-review-basic','固定テスト',1,3,1),(2,'random-review-basic','未校正テスト',2,40,0);
    INSERT INTO fixed_grammar_sections(id,test_id,position,directions) VALUES(21,1,2,'下線部'),(11,1,1,'空所');
    INSERT INTO fixed_grammar_questions(test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation)
    VALUES(1,21,1,3,'error_choice','[u]an[/u] answer',NULL,1,'a','訂正の解説'),
     (1,11,2,2,'order','( ) ( )', '["second","first"]',NULL,'first second','語順の解説'),
     (1,11,1,1,'choice','( ) book', '["a","an","these","one"]',1,'a','冠詞の解説');
  `);
  const result=await request(target);
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  const data=await result.json();
  assert.deepEqual([data.version,data.test,data.count],[2,'01',3]);
  assert.deepEqual(data.sections.map(x=>x.directions),['空所','下線部']);
  const questions=data.sections.flatMap(x=>x.questions);
  assert.deepEqual(questions.map(x=>x.no),[1,2,3]);
  assert.deepEqual(questions.map(x=>x.options),[['a','an','these','one'],['second','first'],[]]);
  assert.deepEqual(questions.map(x=>x.answer),['a','first second','a']);
  assert.ok(questions.every(x=>x.explanation));
  assert.equal((await request('grammar2/random-review-basic/text/02')).status,503);
  db.exec('UPDATE fixed_grammar_questions SET source_no=6 WHERE source_no=3');
  assert.equal((await request(target)).status,503);
  db.close();
});
