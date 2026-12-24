export const materialUuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// File identity stays stable while the immutable byte version changes.
// Neither an arbitrary bucket key nor another file's version can be addressed.
export function isCanonicalMaterialPdfKey(id, key) {
  if (typeof id !== "string" || !materialUuid.test(id) || typeof key !== "string") return false;
  const base = "materials/" + id;
  if (key === base) return true;
  const prefix = base + "/versions/";
  return key.startsWith(prefix) && materialUuid.test(key.slice(prefix.length));
}
