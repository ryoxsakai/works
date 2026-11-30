// Offline generator: keep inputs and generated SQL in a private directory.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validLastMinutePayload } from "../src/print-last-minute-vocab.js";

const extensionKeys = ["third", "senses", "thirdNote"];
const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
const sha = (payload) => createHash("sha256").update(JSON.stringify(payload)).digest("hex");

function reviewedRounds(data, label) {
  if (!Array.isArray(data) || data.length !== 20) throw Error(`Exactly 20 ${label} rounds are required.`);
  const rounds = new Map();
  for (const [i, dataRound] of data.entries()) {
    if (!validLastMinutePayload(dataRound) || rounds.has(dataRound.range)) throw Error(`Invalid or duplicate ${label} round at index ${i}.`);
    rounds.set(dataRound.range, dataRound);
  }
  return rounds;
}

export function lastMinutePairRevisionSql(original, revised, mode) {
  if (!["check", "apply"].includes(mode)) throw Error("Unknown mode.");
  const before = reviewedRounds(original, "original");
  const after = reviewedRounds(revised, "revised");
  const rows = [...before.keys()].sort().map((range) => {
    const base = before.get(range), next = after.get(range), stripped = structuredClone(next);
    const additions = stripped.items.slice(16).map((item, i) => {
      if (Object.hasOwn(base.items[i + 16], "third") || !Object.hasOwn(item, "third")) {
        throw Error(`Round ${range} question ${i + 17} must change from two to three sentences.`);
      }
      return Object.fromEntries(extensionKeys.flatMap((key) => {
        if (!Object.hasOwn(item, key)) return [];
        const value = item[key];
        delete item[key];
        return [[key, value]];
      }));
    });
    if (!isDeepStrictEqual(base, stripped)) throw Error(`Original fields changed in round ${range}.`);
    // Reconstruct in the same key order as the stored rows and SQLite json_patch.
    const expected = {...base, items:base.items.map((item,i) => i < 16 ? item : {...item,...additions[i-16]})};
    return [Number(range),sha(base),sha(expected),JSON.stringify(additions)];
  });
  const values = (withData) => rows.map(([n,oldHash,newHash,patch]) =>
    `(${n},${quote(oldHash)},${quote(newHash)}${withData ? ","+quote(patch) : ""})`).join(",\n");
  const table = "fixed_last_minute_vocab_tests";
  if (mode === "check") return `WITH revisions(range_no,old_sha,new_sha) AS (VALUES\n${values(false)})
SELECT count(*) AS total, coalesce(sum(t.ready),0) AS ready,
  coalesce(sum(t.ready=1 AND t.source_sha256=r.old_sha),0) AS old_matches,
  coalesce(sum(t.ready=1 AND t.source_sha256=r.new_sha),0) AS new_matches
FROM ${table} t JOIN revisions r USING(range_no);`;
  // Materialize eligibility before mutating the same table read by the guard.
  // This one statement never changes partial/different batches or the old books.
  const paths = [16,17,18,19].map((i,j) =>
    `'$.items[${i}]', json_patch(json_extract(t.payload,'$.items[${i}]'),json_extract(r.patch,'$[${j}]'))`).join(",\n  ");
  return `WITH revisions(range_no,old_sha,new_sha,patch) AS MATERIALIZED (VALUES\n${values(true)}),
eligible AS MATERIALIZED (
  SELECT count(*) AS matching FROM ${table} current
  JOIN revisions source ON source.range_no=current.range_no
  WHERE current.ready=1 AND current.source_sha256=source.old_sha
)
UPDATE ${table} AS t SET
  payload=json_set(t.payload, ${paths}),
  source_sha256=r.new_sha
FROM revisions r
WHERE t.range_no=r.range_no AND (SELECT matching FROM eligible)=20;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, originalPath, revisedPath] = process.argv.slice(2);
    if (!originalPath || !revisedPath || process.argv.length !== 5) {
      throw Error("Usage: node last-minute-vocab-revise-pairs.mjs check|apply <original-private.json> <revised-private.json>");
    }
    let original, revised;
    try {
      original = JSON.parse(readFileSync(originalPath, "utf8"));
      revised = JSON.parse(readFileSync(revisedPath, "utf8"));
    } catch { throw Error("Both private files must contain JSON."); }
    console.log(lastMinutePairRevisionSql(original, revised, mode));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
