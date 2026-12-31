import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import worker from '../src/index.js';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const origin = 'https://example.invalid';
const sql = read('../migrations/0002_test_print.sql');
const wordSectionsSql = read('../migrations/word-book-sections.sql');
const seed = read('../seed/print_dummy.sql');
const fixedSql = read('../migrations/0003_fixed_grammar_tests.sql');
const namesSql = read('../migrations/0004_print_target_names.sql');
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
  db.exec(wordSectionsSql);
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


test('word Sections follow the original book number; disjoint selection includes derivatives and not intervening numbers', async () => {
  const {db,request} = fixture();
  db.exec(sql);
  db.exec(wordSectionsSql);
  db.exec(`INSERT INTO word_books (id, name) VALUES (5, 'Target 1900');
    INSERT INTO word_entries (book_id, no, sub_no, headword, meaning) VALUES
    (5,100,0,'w100','m'),(5,100,1,'d100','m'),(5,101,0,'w101','m'),(5,1800,0,'w1800','m'),
    (5,1801,0,'w1801','m'),(5,1900,0,'w1900','m'),(5,1901,0,'w1901','m');`);
  const entries = async query => (await (await request('word-books/5/entries?'+query)).json()).map(e=>e.headword);
  assert.deepEqual(await entries('sections=19,1,19'), ['w100','d100','w1801','w1900']);
  assert.deepEqual(await entries('sections=1,19&target=derived'), ['d100']);
  assert.deepEqual(await entries('sections=1,2&target=head'), ['w100','w101']);
  assert.deepEqual(await entries('from=100&to=101&target=head'), ['w100','w101']);
  assert.deepEqual(await entries('sections=19&from=2&to=2'), ['w1801','w1900']);
  for (const malformed of ['', '00','0','-1','1,+2','1,abc','10000', Array(49).fill(1).join(',')]) {
    assert.equal((await request('word-books/5/entries?sections='+malformed)).status,400,malformed);
  }
  db.close();
});

test('Target names change only for unique books matching the expected headword run, without changing entries or IDs', () => {
  const {db} = fixture();
  db.exec(sql);
  db.exec(`INSERT INTO word_books (id, name) VALUES
    (1, 'Target 1900'),(2, 'Target 1400'),(3, 'Target 1000（熟語）'),(4, '別の教材');
    WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1900)
    INSERT INTO word_entries (book_id,no,sub_no,headword,meaning)
      SELECT b.id, n.x, 0, 'w' || n.x, 'm' FROM word_books b, n WHERE b.id<=3
        AND n.x <= CASE b.id WHEN 1 THEN 1900 WHEN 2 THEN 1400 ELSE 1000 END;`);
  db.exec(namesSql);
  db.exec(namesSql);
  assert.deepEqual(db.prepare('SELECT name FROM word_books ORDER BY id').all().map(x=>x.name),
    ['英単語Target 1900','英単語Target 1400','英熟語Target 1000','別の教材']);
  assert.equal(db.prepare('SELECT count(*) n FROM word_entries').get().n,4300);
  db.exec(`UPDATE word_books SET name='Target 1900' WHERE id=1;
    INSERT INTO word_books (id, name) VALUES (5, '英単語Target 1900'),(6,'Target 1400');
    UPDATE word_books SET name='Target 1000' WHERE id=3;
    DELETE FROM word_entries WHERE book_id=3 AND no=1000;`);
  db.exec(namesSql);
  assert.deepEqual(db.prepare('SELECT name FROM word_books WHERE id IN (1,3,6) ORDER BY id').all().map(x=>x.name),
    ['Target 1900','Target 1000','Target 1400']);
  db.close();
});

test('dummy cleanup deletes only exact unmodified seed collections and is repeatable', () => {
  const {db} = fixture();
  const cleanup = execFileSync(process.execPath,
    [fileURLToPath(new URL('../seed/build-print-dummy-cleanup.mjs', import.meta.url))], {encoding:'utf8'});
  db.exec(sql);
  db.exec(seed);
  db.exec(`INSERT INTO word_books (name) VALUES ('授業資料');
    INSERT INTO grammar_books (name) VALUES ('別の文法問題集');
    INSERT INTO word_entries (book_id,no,sub_no,headword,meaning) VALUES
      ((SELECT id FROM word_books WHERE name='授業資料'),1,0,'safe','m');
    UPDATE grammar_questions SET answer='保護' WHERE id=(SELECT MIN(id) FROM grammar_questions);`);
  db.exec(cleanup);
  db.exec(cleanup);
  assert.deepEqual(db.prepare('SELECT name FROM word_books').all().map(x=>x.name),['授業資料']);
  assert.equal(db.prepare('SELECT count(*) n FROM word_entries').get().n,1);
  assert.equal(db.prepare('SELECT count(*) n FROM grammar_questions').get().n,50);
  assert.equal(db.prepare("SELECT count(*) n FROM grammar_questions WHERE answer='保護'").get().n,1);
  db.exec('DELETE FROM grammar_questions;');
  db.exec(seed);
  db.exec(cleanup);
  assert.deepEqual(db.prepare('SELECT name FROM grammar_books').all().map(x=>x.name),['別の文法問題集']);
  assert.equal(db.prepare('SELECT count(*) n FROM grammar_questions').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM grammar_units').get().n,0);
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
  const advanced = 'grammar2/random-review-advanced/text/01';
  assert.equal((await request(target,{auth:null})).status,401);
  assert.equal((await request(advanced,{auth:null})).status,401);
  assert.equal((await request(advanced,{auth:{email:'other@example.invalid'}})).status,401);
  assert.equal((await request('grammar2/random-review-unknown/text/01')).status,404);
  assert.equal((await request('grammar2/random-review-advanced/01')).status,404);
  assert.equal((await request(target,{auth:{aud:'mcp'}})).status,401);
  assert.equal((await request(target,{method:'POST'})).status,405);
  assert.equal((await request(target)).status,503);
  db.exec(fixedSql);
  db.exec(fixedSql);
  db.exec(`INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready)
    VALUES(1,'random-review-basic','固定テスト',1,3,1),(2,'random-review-basic','未校正テスト',2,40,0),
      (3,'random-review-advanced','難関固定テスト',1,2,1),(4,'random-review-advanced','不足テスト',2,3,1),
      (5,'random-review-advanced','難関固定テスト',10,1,1);
    INSERT INTO fixed_grammar_sections(id,test_id,position,directions) VALUES(21,1,2,'下線部'),(11,1,1,'空所'),(31,3,1,'難関'),(41,4,1,'不足'),(51,5,1,'最終回');
    INSERT INTO fixed_grammar_questions(test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation)
    VALUES(1,21,1,3,'error_choice','[u]an[/u] answer',NULL,1,'a','訂正の解説'),
     (1,11,2,2,'order','( ) ( )', '["second","first"]',NULL,'first second','語順の解説'),
     (1,11,1,1,'choice','( ) book', '["a","an","these","one"]',1,'a','冠詞の解説'),
     (3,31,1,5,'fill','Advanced ( ) first',NULL,NULL,'a','難関問題の解説'),
     (3,31,2,8,'fill','Advanced ( ) second',NULL,NULL,'b','難関問題の解説'),
     (4,41,1,1,'fill','Incomplete',NULL,NULL,'a','不足の解説'),
     (5,51,1,100,'fill','Advanced ( ) final',NULL,NULL,'a','最終回の解説');
    UPDATE fixed_grammar_questions SET attribution='共有しない大学名';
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
  assert.ok(questions.every(x=>!Object.hasOwn(x,'attribution')));
  assert.equal(db.prepare("SELECT attribution FROM fixed_grammar_questions WHERE test_id=1 LIMIT 1").get().attribution,
    '共有しない大学名');
  const advancedResult=await request(advanced);
  assert.equal(advancedResult.status,200);
  const advancedData=await advancedResult.json();
  assert.deepEqual([advancedData.title,advancedData.test,advancedData.count],['難関固定テスト','01',2]);
  assert.deepEqual(advancedData.sections.flatMap(s=>s.questions.map(q=>q.no)),[5,8]);
  assert.doesNotMatch(JSON.stringify(advancedData),/attribution|共有しない大学名/);
  assert.equal((await request('grammar2/random-review-advanced/text/02')).status,503);
  assert.equal((await request('grammar2/random-review-advanced/text/10')).status,200);
  assert.equal((await request('grammar2/random-review-advanced/text/11')).status,404);
  assert.equal((await request('grammar2/random-review-basic/text/02')).status,503);
  db.exec('UPDATE fixed_grammar_questions SET source_no=9 WHERE source_no=5 AND test_id=3');
  assert.equal((await request(advanced)).status,503);
  db.exec('UPDATE fixed_grammar_questions SET source_no=6 WHERE source_no=3');
  assert.equal((await request(target)).status,503);
  db.close();
});

test('Grammar II Final editions have private, ordered, additive shared section context', async () => {
  const {db,request} = fixture();
  db.exec(fixedSql);
  const contextMigration = read('../migrations/0004_fixed_grammar_section_context.sql');
  db.exec(contextMigration);
  db.exec(contextMigration);
  const standard = 'grammar2/grammar-final-standard/text/09';
  const advanced = 'grammar2/grammar-final-advanced/text/10';
  assert.equal((await request(advanced,{auth:null})).status,401);
  assert.equal((await request(standard,{auth:{email:'other@example.invalid'}})).status,401);
  assert.equal((await request(advanced)).status,503);
  assert.equal((await request('grammar2/grammar-final-missing/text/10')).status,404);
  db.exec(`INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready)
    VALUES(1,'grammar-final-standard','標準テスト',9,4,1),(2,'grammar-final-advanced','難関テスト',10,2,1);
    INSERT INTO fixed_grammar_sections(id,test_id,position,directions) VALUES(1,1,1,'標準の指示'),(2,2,1,'共通の指示');
    INSERT INTO fixed_grammar_section_context VALUES(2,'会話 A','A: [451]
B: [452]','["hello","goodbye"]');
    INSERT INTO fixed_grammar_questions(test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation)
    VALUES(1,1,1,401,'choice','Find [[u:those words]].','["one","two"]',2,'two','解説'),
          (1,1,2,403,'error_choice','Find [[u2:the error]].',NULL,2,'is → are','根拠'),
          (1,1,3,404,'order','Turn ( page / the ).','[]',NULL,'Turn the page.','整序'),
          (1,1,4,405,'choice','[[options-only]]','["One","Two"]',1,'One','文の選択'),
          (2,2,1,451,'choice','空所 [451]',NULL,1,'hello','会話の根拠'),
          (2,2,2,452,'choice','空所 [452]',NULL,2,'goodbye','会話の根拠');`);
  const s = await (await request(standard)).json();
  assert.deepEqual(s.sections[0].questions.map(q=>[q.no,q.stem]),[[401,'Find [[u:those words]].'],[403,'Find [[u2:the error]].'],[404,'Turn ( page / the ).'],[405,'']]);
  assert.equal(s.sections[0].context,undefined);
  const r = await request(advanced);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'private, no-store');
  const a = await r.json();
  assert.equal(a.sections[0].label,'会話 A');
  assert.deepEqual(a.sections[0].sharedOptions,['hello','goodbye']);
  db.exec("UPDATE fixed_grammar_section_context SET options = '[\"hello\"]' WHERE section_id=2");
  assert.equal((await request(advanced)).status,503);
  assert.equal(a.sections[0].context,'A: [451]\nB: [452]');
  assert.deepEqual(a.sections[0].questions.map(q=>q.no),[451,452]);
  db.close();
});

test('Grammar II J series preserves resetting source labels, grouped banks and 17 unit names', async () => {
  const {db,request} = fixture();
  db.exec(fixedSql);
  const migration = read('../migrations/0005_fixed_grammar_print_format.sql');
  db.exec(migration);
  db.exec(migration);
  const j = 'grammar2/j-grammar-a/text/17';
  assert.equal((await request(j,{auth:null})).status,401);
  assert.equal((await request('grammar2/j-grammar-a/text/18')).status,404);
  assert.equal((await request('grammar2/random-review-basic/text/17')).status,404);
  assert.equal((await request('grammar2/j-grammar-d/text/17')).status,404);
  assert.equal((await request(j)).status,503);
  db.exec(`INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready)
    VALUES(1,'j-grammar-a','Jシリーズ英文法 A問題',17,3,1);
    INSERT INTO fixed_grammar_sections(id,test_id,position,directions)
    VALUES(1,1,1,'共通の語群から選ぶ。'),(2,1,2,'二つ選ぶ。');
    INSERT INTO fixed_grammar_section_format VALUES(1,'元の見出し','["One","Two"]','["a","b"]','after');
    INSERT INTO fixed_grammar_questions(id,test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation)
    VALUES(1,1,1,1,1,'choice','Pick ( ).','[]',1,'One','根拠'),
          (2,1,1,2,2,'fill','( ) and ( )','[]',NULL,'One and Two','根拠'),
          (3,1,2,1,3,'choice','[[options-only]]','["One","Two","Three"]',NULL,'One and Three','根拠');
    INSERT INTO fixed_grammar_question_format VALUES(1,'1',NULL,NULL),(2,'2-a',NULL,NULL),(3,'1','["a","b","c"]','[1,3]');`);
  const result=await request(j);
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  const b=await result.json();
  assert.deepEqual([b.title,b.unitTitle,b.count],['Jシリーズ英文法 A問題','17 前置詞',3]);
  assert.deepEqual(b.sections[0].sharedOptions,['One','Two']);
  assert.deepEqual(b.sections[0].sharedOptionLabels,['a','b']);
  assert.equal(b.sections[0].sharedOptionsPlacement,'after');
  assert.equal(b.sections[0].label,'元の見出し');
  assert.deepEqual(b.sections.flatMap(s=>s.questions.map(q=>[q.no,q.sourceLabel])),[[1,'1'],[2,'2-a'],[3,'1']]);
  assert.deepEqual(b.sections[1].questions[0].answerLabels,[1,3]);
  assert.equal(b.sections[1].questions[0].stem,'');
  db.exec('DELETE FROM fixed_grammar_question_format WHERE question_id=3');
  assert.equal((await request(j)).status,503);
  db.close();
});

test('Grammar II 1000 offers only Unit 01–20 and preserves original continuous source numbering', async () => {
  const {db,request} = fixture();
  db.exec(fixedSql);
  db.exec(read('../migrations/0005_fixed_grammar_print_format.sql'));
  db.exec(read('../migrations/0004_fixed_grammar_section_context.sql'));
  const typeMigration = read('../migrations/0007_fixed_grammar_question_types.sql');
  db.exec(typeMigration);
  db.exec(typeMigration);
  db.exec(read('../migrations/fixed-grammar-question-translations.sql'));
  const target='grammar2/grammar-1000/text/20';
  assert.equal((await request(target,{auth:null})).status,401);
  assert.equal((await request('grammar2/grammar-1000/text/21')).status,404);
  assert.equal((await request('grammar2/j-grammar-a/text/20')).status,404);
  assert.equal((await request(target)).status,503);
  db.exec(`INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready)
    VALUES(1,'grammar-1000','英文法・語法 1000',20,3,1);
    INSERT INTO fixed_grammar_sections(id,test_id,position,directions) VALUES(1,1,1,'語群から選ぶ。');
    INSERT INTO fixed_grammar_section_format VALUES(1,'Vocabulary Review','["one","two"]','["①","②"]','after');
    INSERT INTO fixed_grammar_section_context VALUES(1,NULL,'Context [999] and [1000].',NULL);
    INSERT INTO fixed_grammar_questions(id,test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation)
    VALUES(1,1,1,1,1,'choice','(A) Choose ( ).','[]',1,'one','理由'),(2,1,1,2,2,'choice','(B) Select ( ).','[]',2,'two','理由'),
          (3,1,1,3,3,'order','(C) (① up　② look).','[]',NULL,'look up','順序');
    INSERT INTO fixed_grammar_question_format VALUES(1,'998',NULL,NULL),(2,'999',NULL,NULL),(3,'1000',NULL,NULL);
    INSERT INTO fixed_grammar_question_types VALUES(1,'A'),(3,'C');
    INSERT INTO fixed_grammar_question_translations VALUES(1,'これは一つです。');`);
  assert.throws(() => db.exec("INSERT INTO fixed_grammar_question_types VALUES(2,'Z')"), /CHECK constraint/);
  const res=await request(target);
  assert.equal(res.status,200);
  assert.equal(res.headers.get('cache-control'),'private, no-store');
  const x=await res.json();
  assert.deepEqual([x.title,x.unitTitle,x.test],['英文法・語法 1000','Unit 20','20']);
  assert.deepEqual(x.sections[0].questions.map(q=>q.sourceLabel),['998','999','1000']);
  assert.deepEqual(x.sections[0].questions.map(q=>q.questionType ?? null),['A',null,'C']);
  assert.equal(x.sections[0].questions[0].stem, '(A) Choose ( ).');
  assert.equal(x.sections[0].questions[0].explanation, '「これは一つです。」\n理由');
  assert.equal(x.sections[0].questions[1].explanation, '理由');
  assert.deepEqual(x.sections[0].sharedOptionLabels,['①','②']);
  assert.equal(x.sections[0].sharedOptionsPlacement,'after');
  assert.equal(x.sections[0].context,'Context [999] and [1000].');
  db.close();
});

test('private packets inherit login, route allowlist, and no-store; unavailable and invalid data fail differently', async () => {
  const accesses = [];
  const expected = { version: 1, rounds: [{ synthetic: true }] };
  const bucket = { async get(key) {
    accesses.push(key);
    if (key.endsWith('works-reading1-high-cloze-lexical.json')) return { size: 42, json: async () => expected };
    if (key.endsWith('medical-vocab-scope-v3.json')) return { size: 150001, json: async () => { throw new Error('must not read oversized data'); } };
    return null;
  } };
  const target = 'private-packets/reading1/high-cloze';
  const off = fixture({ MATERIALS_BUCKET: bucket });
  assert.equal((await off.request(target)).status, 404);
  const on = fixture({ MATERIALS_BUCKET: bucket, WORKS_PRIVATE_PRINT_PACKETS: '1' });
  assert.equal((await on.request(target, { auth: null })).status, 401);
  assert.equal((await on.request(target, { method: 'POST' })).status, 405);
  assert.equal((await on.request(target + '?key=arbitrary')).status, 404);
  assert.equal((await on.request('private-packets/reading1/invented')).status, 404);
  assert.deepEqual(accesses, []);
  const ok = await on.request(target);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await ok.json(), { packet: expected, edition: 'lexical' });
  assert.deepEqual(accesses, ['print-private-v1/works-reading1-high-cloze-lexical.json']);
  assert.equal((await on.request('private-packets/grammar3/rapid')).status, 404);
  assert.equal((await on.request('private-packets/medical-vocab-scope')).status, 503);
});

test('Showa original Grammar II prediction rounds 01–10 are owner-only and count-validated', async () => {
  const {db, request}=fixture();
  db.exec(fixedSql);
  const key='showa-grammar-prediction';
  for(let round=1;round<=10;round++) {
    db.prepare('INSERT INTO fixed_grammar_tests(id,series_key,series_title,test_no,expected_questions,ready) VALUES(?,?,?,?,20,1)').run(round,key,'昭和医科文法予想問題演習',round);
    db.prepare('INSERT INTO fixed_grammar_sections(id,test_id,position,directions) VALUES(?,?,1,?)').run(round,round,'適切なものを選びなさい。');
    for(let no=1;no<=20;no++)db.prepare('INSERT INTO fixed_grammar_questions(test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation) VALUES(?,?,?,?,?,?,?,?,?,?)').run(round,round,no,no,'choice',`Synthetic question ${no} ( ).`,JSON.stringify(['one','two','three','four']),2,'two','合成テストの和訳。\n解説。');
  }
  const route=n=>`grammar2/${key}/text/${n}`;
  assert.equal((await request(route('01'),{auth:null})).status,401);
  assert.equal((await request(route('01'),{auth:{email:'other@example.invalid'}})).status,401);
  assert.equal((await request(route('01'),{method:'POST'})).status,405);
  for(let round=1;round<=10;round++){
    const no=String(round).padStart(2,'0');
    const result=await request(route(no));assert.equal(result.status,200);
    const payload=await result.json();assert.equal(payload.test,no);assert.equal(payload.count,20);
    assert.deepEqual(payload.sections[0].questions.map(q=>q.no),Array.from({length:20},(_,i)=>i+1));
    assert.ok(payload.sections[0].questions.every(q=>q.options[q.answerLabel-1]===q.answer));
  }
  assert.equal((await request(route('11'))).status,404);
  db.prepare('UPDATE fixed_grammar_tests SET ready=0 WHERE test_no=1').run();
  assert.equal((await request(route('01'))).status,503);
  db.prepare('DELETE FROM fixed_grammar_questions WHERE test_id=2 AND source_no=20').run();
  assert.equal((await request(route('02'))).status,503);
  db.close();
});
