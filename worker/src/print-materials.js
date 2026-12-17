import { markPrintArchiveFolders } from "./print-archive-folders.js";

const prefix = "/api/print-materials/";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const pdfMime = "application/pdf";

function printable(row) {
  return row && uuid.test(row.id) && row.object_key === "materials/" + row.id && /\.pdf$/i.test(row.name) &&
    [pdfMime, "application/octet-stream"].includes(row.mime_type?.split(";")[0].trim().toLowerCase());
}

// Missing parents, cycles, and internal print archives cannot be traversed.
function visibleFolder(id, byId) {
  const visited = new Set();
  while (id !== null) {
    const row = byId.get(id);
    if (!row || visited.has(id) || row.print_internal_archive || row.archived) return false;
    visited.add(id);
    id = row.parent_id ?? null;
  }
  return true;
}

export async function handlePrintMaterials(request, env, dependencies) {
  const { db, bucket, readFolders, readFiles, headers } = dependencies;
  const url = new URL(request.url);
  const responseHeaders = { ...headers, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const error = (status, message, extra) => Response.json({ error: message }, {
    status, headers: { ...responseHeaders, ...extra },
  });
  if (url.origin !== env.ALLOWED_ORIGIN || url.protocol !== "https:")
    return error(403, "invalid_target");
  if (request.method !== "GET") return error(405, "GET required", { Allow: "GET" });
  const isCatalog = url.pathname === prefix + "catalog";
  if (!isCatalog && url.pathname !== prefix + "pdf") return error(404, "not_found");
  const key = isCatalog ? "folder" : "id";
  const params = [...url.searchParams];
  const id = url.searchParams.get(key);
  if (params.length > 1 || params.some(([k]) => k !== key) ||
      (id !== null && !uuid.test(id)) || (!isCatalog && !id))
    return error(400, "invalid_request");

  const folders = await markPrintArchiveFolders(await readFolders(), db);
  const byId = new Map(folders.map(row => [row.id, row]));
  if (isCatalog) {
    if (!visibleFolder(id, byId)) return error(404, "not_found");
    const files = await readFiles(id);
    return Response.json({
      folders: folders.filter(row => (row.parent_id ?? null) === id && uuid.test(row.id) && visibleFolder(row.id, byId))
        .map(({ id, name }) => ({ id, name })),
      files: files.filter(printable).map(({ id, name, size }) => ({ id, name, size: Number(size) || 0 })),
    }, { headers: responseHeaders });
  }
  const row = await db.prepare("SELECT id, name, mime_type, folder_id, object_key FROM material_files WHERE id = ?")
    .bind(id).first();
  // Only the canonical material object is eligible, never an arbitrary storage key.
  if (!printable(row) || !visibleFolder(row.folder_id ?? null, byId))
    return error(404, "not_found");

  // Material object keys are immutable. Verify the signature before streaming;
  // never serve non-PDF bytes as application/pdf just because the filename matches.
  const head = await bucket.get(row.object_key, { range: { offset: 0, length: 5 } });
  const initialBytes = head?.body;
  if (!initialBytes || new TextDecoder().decode(await new Response(initialBytes).arrayBuffer()) !== "%PDF-")
    return error(404, "not_found");
  const object = await bucket.get(row.object_key, { onlyIf: { etagMatches: head.etag } });
  const body = object?.body;
  if (!body) return error(404, "not_found");
  let disposition = 'attachment; filename="material.pdf"';
  try {
    const name = encodeURIComponent(row.name).replace(/['()*]/g, c =>
      "%" + c.charCodeAt(0).toString(16).toUpperCase());
    disposition += "; filename*=UTF-8''" + name;
  } catch {
    // A malformed legacy display name must not alter the verified PDF bytes.
  }
  return new Response(body, { headers: {
    ...responseHeaders, "Content-Type": pdfMime, "Content-Disposition": disposition,
    ...(Number.isSafeInteger(object.size) ? { "Content-Length": String(object.size) } : {}),
  } });
}
