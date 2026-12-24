// Only reached after the normal browser-session gate in worker/src/index.js.
const ROOT = "/api/print/private-packets/";
const PREFIX = "print-private-v1/";
const grammar = new Map([
  ["rapid", "grammar3-review-v1.json"], ["units", "grammar3-units-v1.json"],
  ["1000", "grammar3-1000-v1.json"], ["medical1000", "grammar3-medical1000-v2.json"],
]);
const reading = new Set(["high-cloze","high-match","standard-cloze","standard-match","basic-cloze","basic-match"]);

function candidates(id) {
  if (id === "medical-vocab-scope") return [["medical-vocab-scope-v3.json", null, 150000]];
  if (id === "reading1-titles") return [["works-reading1-titles-ja.json", null, 20000]];
  const [mode, series, ...extra] = id.split("/");
  if (extra.length) return [];
  if (mode === "grammar3" && grammar.has(series)) return [[grammar.get(series), null, 200000]];
  if (mode !== "reading1" || !reading.has(series)) return [];
  const editions = series === "high-cloze" || series === "standard-cloze"
    ? ["lexical", "expository", null] : ["expository", null];
  return editions.map(edition => [
    "works-reading1-" + series + (edition ? "-" + edition : "") + ".json", edition, 180000,
  ]);
}

export async function readBasePrivatePrintPacket(url, env, json, headers) {
  const respond = (data, status) => json(data, {...headers, "Cache-Control":"private, no-store"}, status);
  if (env.WORKS_PRIVATE_PRINT_PACKETS !== "1") return respond({error:"Not found"}, 404);
  const known = candidates(url.pathname.slice(ROOT.length));
  if (!url.pathname.startsWith(ROOT) || url.search || url.hash || !known.length)
    return respond({error:"Not found"}, 404);
  if (!env.MATERIALS_BUCKET) throw new Error("Private print packet storage is not configured");
  for (const [filename, edition, max] of known) {
    const object = await env.MATERIALS_BUCKET.get(PREFIX + filename);
    if (!object) continue;
    if (!Number.isSafeInteger(object.size) || object.size < 1 || object.size > max)
      throw new Error("Invalid private print packet size");
    const packet = await object.json();
    if (packet === null || typeof packet !== "object") throw new Error("Invalid private print packet");
    return respond({packet, edition}, 200);
  }
  return respond({error:"Not found"}, 404);
}

// Keep the established browser API and its private cache policy. The managed
// pointer is authoritative only after explicit, atomic activation.
export async function readPrivatePrintPacket(url, env, json, headers) {
  if (url.pathname.startsWith(ROOT) && !url.search && !url.hash &&
      env.WORKS_PRINT_MANAGEMENT_ENABLED === "true") {
    const {readManagedPacketOverlay}=await import("./print-packet-management.js");
    try {
      const overlay=await readManagedPacketOverlay(env,url.pathname.slice(ROOT.length));
      if(overlay) return json(overlay,{...headers,"Cache-Control":"private, no-store"},200);
    } catch(e) {
      if(e.status===409)return json({error:e.message},{...headers,"Cache-Control":"private, no-store"},409);
      throw e;
    }
  }
  return readBasePrivatePrintPacket(url,env,json,headers);
}
