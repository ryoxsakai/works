// Prints SQL to standard output; use a private file outside the repo and `umask 077`.
// This module never accesses a network, repository, or production database.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { validLastMinutePayload } from "../src/print-last-minute-vocab.js";

const quote = s => "'" + s.replaceAll("'", "''") + "'";
export function lastMinuteImportSql(data, mode) {
  if (!["stage", "check", "publish"].includes(mode)) throw Error("Unknown mode");
  if (!Array.isArray(data) || data.length !== 20) throw Error("Exactly 20 complete rounds are required.");
  const seen = new Set();
  const rows = data.map((item, i) => {
    if (!validLastMinutePayload(item) || seen.has(item.range)) throw Error(`Invalid or duplicate round at index ${i}.`);
    seen.add(item.range);
    const payload = JSON.stringify(item);
    const sha = createHash("sha256").update(payload).digest("hex");
    return { range: Number(item.range), payload, sha };
  }).sort((a, b) => a.range - b.range);
  const table = "fixed_last_minute_vocab_tests";
  if (mode === "stage") return rows.map(({range,payload,sha}) =>
    `INSERT INTO ${table}(range_no,payload,source_sha256,ready) VALUES (${range},${quote(payload)},${quote(sha)},0)
ON CONFLICT(range_no) DO UPDATE SET payload=excluded.payload, source_sha256=excluded.source_sha256
WHERE ${table}.ready=0 AND (${table}.source_sha256<>excluded.source_sha256 OR ${table}.payload<>excluded.payload);`).join("\n");
  const match = '(' + rows.map(({range,sha}) => `(range_no=${range} AND source_sha256=${quote(sha)})`).join(" OR ") + ')';
  if (mode === "check") return `SELECT count(*) AS total, sum(${match}) AS matched, sum(ready) AS ready FROM ${table};`;
  // A single statement only turns on this batch if the entire reviewed version is present.
  return `UPDATE ${table} SET ready=1 WHERE ready=0 AND (SELECT count(*) FROM ${table} WHERE ${match})=20;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, input] = process.argv.slice(2);
    if (!input || process.argv.length !== 4) throw Error("Usage: node last-minute-vocab-import.mjs stage|check|publish <private-rounds.json>");
    let data;
    try { data = JSON.parse(readFileSync(input, "utf8")); } catch { throw Error("Private input file could not be read as JSON."); }
    console.log(lastMinuteImportSql(data, mode));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
