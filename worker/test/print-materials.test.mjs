import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { materialFixture } from "./material-library-fixture.mjs";
import worker from "../src/index.js";

test("only the authenticated owner can list and fetch eligible private material PDFs", async t => {
  const { mf, env, token, bucket } = await materialFixture();
  t.after(() => mf.dispose());
  env.ALLOWED_ORIGIN = "https://works.example.test";
  env.MATERIALS_BUCKET = bucket;
  const db = env.MATERIALS_DB;
  const folder = crypto.randomUUID();
  const archive = crypto.randomUUID();
  const orphan = crypto.randomUUID();
  const child = crypto.randomUUID();
  const rootPdf = crypto.randomUUID();
  const text = crypto.randomUUID();
  const badMagic = crypto.randomUUID();
  const privateFile = crypto.randomUUID();
  const external = crypto.randomUUID();
  const payload = new TextEncoder().encode("%PDF-1.7\n\x00test bytes\n%%EOF");
  await db.batch([
    ...[[folder, "配布教材", null], [child, "子フォルダ", folder], [orphan, "孤立", crypto.randomUUID()],
      [archive, "テスト印刷・医学部直前語彙", null]].map(row =>
      db.prepare("INSERT INTO material_folders(id,name,parent_id) VALUES(?,?,?)").bind(...row)),
    ...[
      [rootPdf, null, "資料.PDF", "application/pdf"],
      [text, null, "ノート.txt", "text/plain"],
      [badMagic, folder, "偽.pdf", "application/pdf"],
      [privateFile, orphan, "非公開.pdf", "application/pdf"],
      [external, folder, "外部.pdf", "application/pdf", "https://onedrive.invalid/example"],
      ...["v1", "v2-backup", "v2", "v3"].map(k =>
        [crypto.randomUUID(), archive, "medical-vocab-scope-" + k + ".json", "application/json"]),
    ].map(([id, parent, name, mime, objectKey]) =>
      db.prepare("INSERT INTO material_files(id,folder_id,name,object_key,mime_type,size) VALUES(?,?,?,?,?,?)")
        .bind(id, parent, name, objectKey ?? "materials/" + id, mime, payload.byteLength)),
  ]);
  await bucket.put("materials/" + rootPdf, payload);
  await bucket.put("materials/" + badMagic, "not a PDF");
  await bucket.put("materials/" + privateFile, payload);

  const signed = info => {
    const p = Buffer.from(JSON.stringify({ email: env.ALLOWED_EMAIL, exp: Date.now()+60000, ...info })).toString("base64url");
    return p + "." + createHmac("sha256", env.SESSION_SECRET).update(p).digest("base64url");
  };
  const call = (path, auth=token, host=env.ALLOWED_ORIGIN, method="GET") => worker.fetch(
    new Request(host + "/api/print-materials/" + path, { method, headers: auth ? { Authorization:"Bearer " + auth } : {} }), env);
  assert.equal((await call("catalog", null)).status, 401);
  assert.equal((await call("pdf?id=" + rootPdf, signed({ email:"another@example.test" }))).status, 401);
  const scoped = signed({ aud:"works-mcp", scope:"schedule:read" });
  assert.equal((await call("catalog", scoped)).status, 401);
  assert.equal((await call("pdf?id=" + rootPdf, scoped)).status, 401);
  assert.equal((await call("catalog", token, "https://alternate.example.test")).status, 403);
  assert.equal((await call("catalog", token, env.ALLOWED_ORIGIN, "POST")).status, 405);
  const catalog = await call("catalog");
  assert.equal(catalog.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await catalog.json(), {
    folders: [{ id:folder, name:"配布教材" }],
    files: [{ id:rootPdf, name:"資料.PDF", size:payload.byteLength }],
  });
  assert.deepEqual(await (await call("catalog?folder=" + folder)).json(), {
    folders: [{ id:child, name:"子フォルダ" }],
    files: [{ id:badMagic, name:"偽.pdf", size:payload.byteLength }],
  });
  for (const id of [orphan, archive]) assert.equal((await call("catalog?folder=" + id)).status, 404);
  for (const [k, id] of Object.entries({text, badMagic, privateFile, external})) { const r = await call("pdf?id=" + id); assert.equal(r.status, 404, k + ": " + await r.text()); }
  assert.equal((await call("pdf?id=" + rootPdf + "&id=" + rootPdf)).status, 400);
  const pdf = await call("pdf?id=" + rootPdf);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("Content-Type"), "application/pdf");
  assert.equal(pdf.headers.get("Cache-Control"), "private, no-store");
  assert.equal(pdf.headers.get("Content-Length"), String(payload.length));
  assert.match(pdf.headers.get("Content-Disposition"), /filename\*=UTF-8''%E8%B3%87%E6%96%99\.PDF$/);
  assert.deepEqual(new Uint8Array(await pdf.arrayBuffer()), payload);
});
