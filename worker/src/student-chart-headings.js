const TABLE = "student_chart_headings";
const SCHEMA = `CREATE TABLE IF NOT EXISTS ${TABLE} (
  student_group TEXT NOT NULL,
  student_name TEXT NOT NULL,
  title TEXT,
  print_name TEXT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  PRIMARY KEY (student_group, student_name)
)`;
const defaults = () => ({ title: null, print_name: null, revision: 0 });
const fail = (status, message) => Object.assign(new Error(message), { status });
const invalid = () => fail(400, "生徒カルテの見出し設定を確認してください。");

function string(value, max) {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value) || value.length > max) throw invalid();
  return value.trim();
}
function selection(input) {
  const group = string(input?.group, 256), name = string(input?.name, 256);
  if (!group || !name) throw invalid();
  return [group, name];
}

async function read(db, key) {
  try {
    return await db.prepare(`SELECT title, print_name, revision FROM ${TABLE} WHERE student_group=? AND student_name=?`).bind(...key).first() || defaults();
  } catch (error) {
    // Fresh installation: reading is side-effect free. Create only on the first save.
    if (/no such table:\s*student_chart_headings\b/i.test(error.message)) return defaults();
    throw error;
  }
}

export async function handleChartHeadings(request, env, browserSession) {
  if (!browserSession || ["aud", "scope", "fid"].some(key => Object.hasOwn(browserSession, key))) throw fail(401, "browser session required");
  if (request.method === "GET") return read(env.DB, selection(Object.fromEntries(new URL(request.url).searchParams)));
  if (request.method !== "PUT") throw fail(405, "method not allowed");
  if (!env.ALLOWED_ORIGIN || request.headers.get("Origin") !== env.ALLOWED_ORIGIN
      || request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw fail(403, "same-origin JSON required");
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > 8192) throw fail(413, "input too large");
  let body;
  try { body = JSON.parse(raw); } catch { throw invalid(); }
  const key = selection(body);
  if (Object.keys(body).length !== 5 || !Number.isSafeInteger(body.revision) || body.revision < 0 || body.revision >= Number.MAX_SAFE_INTEGER) throw invalid();
  const title = body.title === null ? null : string(body.title, 72) || null;
  const printName = body.print_name === null ? null : string(body.print_name, 72) || null;
  if (body.revision === 0) await env.DB.prepare(SCHEMA).run();
  const row = body.revision === 0
    ? await env.DB.prepare(`INSERT INTO ${TABLE} (student_group, student_name, title, print_name, revision)
        VALUES (?,?,?,?,1) ON CONFLICT(student_group, student_name) DO NOTHING RETURNING title, print_name, revision`).bind(...key,title,printName).first()
    : await env.DB.prepare(`UPDATE ${TABLE} SET title=?, print_name=?, revision=revision+1
        WHERE student_group=? AND student_name=? AND revision=? RETURNING title, print_name, revision`).bind(title,printName,...key,body.revision).first();
  if (!row) throw fail(409, "別の端末で見出しが変更されています。");
  return row;
}
