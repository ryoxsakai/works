const reading = ["high","standard","basic"].flatMap(level =>
  ["cloze","match"].flatMap(type => ["","-expository"].map(edition =>
    `works-reading1-${level}-${type}${edition}.json`)));
const filenameSets = new Map([
  ["テスト印刷・医学部直前語彙", [
    "medical-vocab-scope-v1.json","medical-vocab-scope-v2-backup.json","medical-vocab-scope-v2.json","medical-vocab-scope-v3.json",
  ]],
  ["テスト印刷・文法Ⅲ", [
    "grammar3-1000-v1.json","grammar3-medical1000-v1.json","grammar3-medical1000-v2.json",
    "grammar3-review-v1.json","grammar3-units-v1.json",
  ]],
  ["テスト印刷・長文Ⅰデータ", [
    ...reading,"works-reading1-high-cloze-lexical.json","works-reading1-standard-cloze-lexical.json",
    "works-reading1-high-cloze-pre-review.json","works-reading1-high-cloze-preproof.json",
    "works-reading1-high-match-expository-preproof.json","works-reading1-titles-ja.json",
  ]],
].map(([folder, names]) => [folder, new Set(names)]));

export async function markPrintArchiveFolders(folders, db) {
  return Promise.all(folders.map(async folder => {
    const allowed = filenameSets.get(folder.name);
    if (!allowed || folder.parent_id !== null || Number(folder.folder_count) !== 0 ||
        Number(folder.file_count) !== allowed.size ||
        folders.filter(f => f.parent_id === null && f.name === folder.name).length !== 1) return folder;
    try {
      const {results} = await db.prepare(
        "SELECT name FROM material_files WHERE folder_id = ? LIMIT ?"
      ).bind(folder.id, allowed.size + 1).all();
      const names = new Set(results.map(file => file.name));
      if (results.length !== allowed.size || names.size !== allowed.size ||
          [...names].some(name => !allowed.has(name))) return folder;
      return {...folder, print_internal_archive:true};
    } catch {
      // A classification failure must not prevent loading the regular material listing.
      return folder;
    }
  }));
}

// Old loaded clients compare all expected row fields, including presentation-only metadata.
// Use only DB-acknowledged rows; request data never changes the durable mutation result.
export function adaptPrintArchiveFolderAck(body, result) {
  if (body?.op !== "folder_update" || !Array.isArray(result?.affected) ||
      !Array.isArray(body.expected?.folders)) return result;
  const decoratedIds = new Set(body.expected.folders
    .filter(row => row?.print_internal_archive === true)
    .map(row => row.id));
  if (!decoratedIds.size) return result;
  return {...result, affected:result.affected.map(row => decoratedIds.has(row.id)
    ? {...row, print_internal_archive:true} : row)};
}
