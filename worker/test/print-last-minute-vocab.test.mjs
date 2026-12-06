import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { word2Ranges, word2MaxScore } from "../../print/word2.mjs";
import worker from "../src/index.js";
import { validLastMinutePayload, readFixedLastMinuteVocab } from "../src/print-last-minute-vocab.js";
import { lastMinuteImportSql } from "../scripts/last-minute-vocab-import.mjs";
import { syntheticLastMinuteRound as round } from "./last-minute-vocab-fixture.mjs";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

test("new 20 named rounds and 100-point scoring leave existing book ranges unchanged", () => {
  assert.deepEqual(word2Ranges("last-minute-vocab"), Array.from({length:20}, (_,i) => ({
    value: String(i + 1).padStart(2, "0"), label: `第${i + 1}回`
  })));
  assert.equal(word2MaxScore(round("01")), 100);
  assert.equal(word2Ranges("target-head").length, 19);
  assert.equal(word2Ranges("target-derived").length, 19);
  assert.equal(word2Ranges("teppeki").length, 10);
  assert.equal(word2Ranges("teppeki")[9].label, "#46-50");
});

test("validates source shape, numbered sections, bank bijection, and both initial-letter hints", () => {
  assert.ok(validLastMinutePayload(round("01")));
  assert.ok(validLastMinutePayload(round("20")));
  const mixed = round("20");
  mixed.items[16].first = "([[T]]) starts the sample.";
  assert.ok(validLastMinutePayload(mixed));
  for (const change of [
    (x) => { x.items.length = 19; },
    (x) => { delete x.items[0]; },
    (x) => { x.items[0].focus = ""; },
    (x) => { x.items[0].number = 2; },
    (x) => { x.items[4].sentence = "A sentence without an initial."; },
    (x) => { x.items[4].sentence = "A sentence with [[n]] and [[bad]]."; },
    (x) => { x.items[8].answer = x.items[9].answer; },
    (x) => { x.bank[7].label = "B"; },
    (x) => { x.bank[7].text = x.bank[0].text; },
    (x) => { x.items[16].second = "This wrongly has a different [[q]]"; },
    (x) => { x.items[16].answer = "Token extra"; },
    (x) => { x.range = "21"; },
  ]) {
    const x = round("01"); change(x); assert.equal(validLastMinutePayload(x), false);
  }
});

test("migrate, import and publish idempotently without changing the existing Word II table", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(read("../migrations/0006_fixed_word2_tests.sql"));
    db.exec(`INSERT INTO fixed_word2_tests VALUES
      ('target-head',1,'{"synthetic":"original-a"}',1),
      ('target-derived',19,'{"synthetic":"original-b"}',1),
      ('teppeki',10,'{"synthetic":"original-c"}',0);`);
    const original = db.prepare("SELECT * FROM fixed_word2_tests ORDER BY book_key").all();
    for (const _ of [1,2]) db.exec(read("../migrations/0008_fixed_last_minute_vocab_tests.sql"));
    const rounds = word2Ranges("last-minute-vocab").map(({value}) => round(value));
    rounds[19].items[4].note = "合成: It's an apostrophe.";
    const stage = () => lastMinuteImportSql(rounds, "stage");
    const check = () => ({...db.prepare(lastMinuteImportSql(rounds, "check")).get()});
    const publish = () => db.exec(lastMinuteImportSql(rounds, "publish"));
    assert.throws(() => lastMinuteImportSql(rounds.slice(1), "stage"));
    assert.throws(() => lastMinuteImportSql([...rounds.slice(1), rounds.at(-1)], "stage"));
    db.exec(stage());
    db.exec(stage());
    assert.deepEqual(check(), {total:20,matched:20,ready:0});
    db.exec("DELETE FROM fixed_last_minute_vocab_tests WHERE range_no=13");
    publish();
    assert.equal(check().ready, 0);
    db.exec(stage());
    publish();
    publish();
    assert.deepEqual(check(), {total:20,matched:20,ready:20});
    const originalRound = db.prepare("SELECT payload FROM fixed_last_minute_vocab_tests WHERE range_no=20").get().payload;
    rounds[19].items[0].answer += "置換禁止";
    db.exec(stage());
    publish();
    assert.deepEqual(check(), {total:20,matched:19,ready:20});
    assert.equal(db.prepare("SELECT payload FROM fixed_last_minute_vocab_tests WHERE range_no=20").get().payload, originalRound);
    assert.deepEqual(db.prepare("SELECT * FROM fixed_word2_tests ORDER BY book_key").all(), original);
  } finally { db.close(); }
});

test("signed browser-only print endpoint: no unauthorized, missing, staged or corrupt payloads", async () => {
  const db = new DatabaseSync(":memory:");
  const origin = "https://example.invalid";
  const email = "teacher@example.invalid";
  const secret = "synthetic-print-fixture-secret";
  const env = {ALLOWED_EMAIL:email, ALLOWED_ORIGIN:origin, SESSION_SECRET:secret, DB:{
    prepare: (query) => ({bind: (...values) => ({first: async () => db.prepare(query).get(...values) ?? null})})
  }};
  const get = (n, auth={}, method="GET") => {
    const headers = {Origin: origin};
    if (auth) {
      const p=Buffer.from(JSON.stringify({email, exp:Date.now()+60000, ...auth})).toString("base64url");
      headers.Authorization="Bearer "+p+"."+createHmac("sha256",secret).update(p).digest("base64url");
    }
    return worker.fetch(new Request(`${origin}/api/print/word2/last-minute-vocab/${n}`,{headers,method}),env);
  };
  try {
    assert.equal((await get("01", null)).status,401);
    assert.equal((await get("01", {aud:"works-mcp"})).status,401);
    assert.equal((await get("01", {}, "POST")).status,405);
    assert.equal((await get("21")).status,404);
    assert.equal((await get("01")).status,503);
    db.exec(read("../migrations/0008_fixed_last_minute_vocab_tests.sql"));
    const add=db.prepare("INSERT INTO fixed_last_minute_vocab_tests VALUES (?,?,?,?)");
    add.run(1,JSON.stringify(round("01")),"a".repeat(64),0);
    add.run(2,JSON.stringify({...round("02"),items:[]}),"b".repeat(64),1);
    add.run(20,JSON.stringify(round("20")),"c".repeat(64),1);
    assert.equal((await get("01")).status,503);
    assert.equal((await get("02")).status,503);
    const response=await get("20");
    assert.equal(response.status,200);
    assert.equal(response.headers.get("Cache-Control"),"private, no-store");
    assert.deepEqual(await response.json(),round("20"));
  } finally { db.close(); }
});

test("third sentences retain native initial casing and require three ordered meanings", () => {
  const x = round("02");
  const item=x.items[16];
  Object.assign(item,{third:"[[T]] results were not yet available.",senses:["試験","検査","テスト"],thirdNote:"試験結果はまだ出ていなかった。"});
  assert.ok(validLastMinutePayload(x));
  for(const patch of [
    {third:"[[q]] results were not yet available."},
    {third:"[[t]] but also [[t]]."},
    {senses:["only two","not enough"]},
    {senses:["one","","three"]},
    {senses:["one","x".repeat(46),"three"]},
    {thirdNote:"x".repeat(101)},
  ]) {
    const copy=structuredClone(x);Object.assign(copy.items[16],patch);
    assert.equal(validLastMinutePayload(copy),false);
  }
  const complete = structuredClone(x);
  complete.items[16].translations = ["第一の文の訳。", "第二の文の訳。", item.thirdNote];
  assert.ok(validLastMinutePayload(complete));
  for (const translations of [[], ["一", "二"], ["一", "", "三"], ["一", "二", {}], ["一", "x".repeat(121), "三"]]) {
    const copy = structuredClone(complete);
    copy.items[16].translations = translations;
    assert.equal(validLastMinutePayload(copy), false);
  }
  complete.items[0].translations = ["一", "二", "三"];
  assert.equal(validLastMinutePayload(complete), false);
  const missing=structuredClone(x);delete missing.items[16].third;
  assert.equal(validLastMinutePayload(missing),false);
});

test("revises all 80 pairs in one statement, refuses mixed and mismatched bases, cannot change old fields, and is repeatable", async () => {
  const {lastMinutePairRevisionSql:revision} = await import("../scripts/last-minute-vocab-revise-pairs.mjs");
  const {createHash} = await import("node:crypto");
  const original = word2Ranges("last-minute-vocab").map(({value}) => round(value));
  const revised = structuredClone(original);
  for (const x of revised) for (const item of x.items.slice(16)) {
    item.third = "The reviewer's [[t]] was useful.";
    item.senses = ["テスト","試験","「検査」"];
    if(item.number%2===1) item.thirdNote = "第三文の訳。";
  }
  const changed = structuredClone(revised); changed[1].items[17].second += " X";
  assert.throws(()=>revision(original,changed,"apply"),/Original fields changed/);
  const partial = structuredClone(revised); delete partial[10].items[16].third; delete partial[10].items[16].senses; delete partial[10].items[16].thirdNote;
  assert.throws(()=>revision(original,partial,"apply"),/must change from two to three/);
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(read("../migrations/0008_fixed_last_minute_vocab_tests.sql"));
    db.exec(read("../migrations/0006_fixed_word2_tests.sql"));
    db.exec("INSERT INTO fixed_word2_tests VALUES ('teppeki',10,'{}',1);");
    db.exec(lastMinuteImportSql(original,"stage"));
    db.exec(lastMinuteImportSql(original,"publish"));
    const apply=()=>db.exec(revision(original,revised,"apply"));
    const check=()=>({...db.prepare(revision(original,revised,"check")).get()});
    assert.deepEqual(check(),{total:20,ready:20,old_matches:20,new_matches:0});
    const row20=db.prepare("SELECT source_sha256 FROM fixed_last_minute_vocab_tests WHERE range_no=20").get();
    db.exec("UPDATE fixed_last_minute_vocab_tests SET ready=0 WHERE range_no=20;");
    apply();
    assert.deepEqual(check(),{total:20,ready:19,old_matches:19,new_matches:0});
    db.prepare("UPDATE fixed_last_minute_vocab_tests SET ready=1,source_sha256=? WHERE range_no=20").run("f".repeat(64));
    apply();
    assert.deepEqual(check(),{total:20,ready:20,old_matches:19,new_matches:0});
    db.prepare("UPDATE fixed_last_minute_vocab_tests SET source_sha256=? WHERE range_no=20").run(row20.source_sha256);
    apply();apply();
    assert.deepEqual(check(),{total:20,ready:20,old_matches:0,new_matches:20});
    const rows=db.prepare("SELECT payload,source_sha256 FROM fixed_last_minute_vocab_tests ORDER BY range_no").all();
    for(const [i,row] of rows.entries()){
      assert.deepEqual(JSON.parse(row.payload),revised[i]);
      assert.equal(createHash("sha256").update(row.payload).digest("hex"),row.source_sha256);
    }
    assert.equal(db.prepare("SELECT count(*) n FROM fixed_word2_tests").get().n,1);
  } finally { db.close(); }
});


test("Round 1 fixes only the reviewed dispense with answer on the actual print read path", async () => {
  const match = round("01");
  Object.assign(match.items[5], {kind:"idiom",sentence:"[[d]] with A",prompt:"Aなしで済ます",answer:"do"});
  const variants = [
    ["01", match, "dispense"],
    ["01", {...match, items:match.items.map((x,i)=>i===5?{...x,answer:"keep an intentional revision"}:x)}, "keep an intentional revision"],
    ["01", {...match, items:match.items.map((x,i)=>i===5?{...x,sentence:"[[d]] with a different cue"}:x)}, "do"],
    ["02", {...match,range:"02"}, "do"],
  ];
  for(const [number, row, answer] of variants){
    const source = JSON.stringify(row);
    const env={DB:{prepare:()=>({bind:()=>({first:async()=>({payload:source})})})}};
    const printed=await readFixedLastMinuteVocab(env,number);
    assert.equal(printed.items[5].answer,answer);
    assert.deepEqual(printed,{...row,items:row.items.map((x,i)=>i===5?{...x,answer}:x)});
    assert.equal(JSON.parse(source).items[5].answer,row.items[5].answer);
  }
});
