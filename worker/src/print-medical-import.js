import { MEDICAL_GRAMMAR_1000_KEY as KEY, MEDICAL_GRAMMAR_1000_TITLE as TITLE } from "../../shared/print-grammar-j.mjs";

import { readTextGrammarTest, prefixProblemTranslation } from "./print-fixed-grammar.js";

export const MEDICAL_BYTES = 65536;
const TTL = 10 * 60_000;
const labels = ["Grammar Review", "Vocabulary Review", "Exercise 1", "Exercise 2"];
const sizes = [30, 10, 5, 5];
const base64digest = /^[A-Za-z0-9_-]{43}$/;
const hexDigest = /^[a-f0-9]{64}$/;
const fail = (status, code) => Object.assign(new Error(code), {status, code});
const obj = (x, allowed) => x && Object.getPrototypeOf(x) === Object.prototype && Object.keys(x).every(k => allowed.includes(k));
const str = (x, max = 2000) => typeof x === "string" && x.length <= max && x.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(x);
const list = (x, max, maxText) => Array.isArray(x) && x.length <= max && x.every(v => str(v, maxText));
const nullableList = x => x?.length ? JSON.stringify(x) : null;
const sql = (db, source, ...bindings) => db.prepare(source).bind(...bindings);

export function medicalApprovalMatches(challenge, digest) {
  return base64digest.test(challenge ?? "") && hexDigest.test(digest ?? "");
}

export async function medicalDigest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...hash].map(x => x.toString(16).padStart(2, "0")).join("");
}

export async function readMedicalBody(request) {
  if (!request.body ||
      (request.headers.get("content-type") || "").split(";")[0].trim() !== "application/json") throw fail(415, "json_required");
  const reader = request.body.getReader(), chunks = [];
  let n = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > MEDICAL_BYTES) {
        await reader.cancel().catch(() => {});
        throw fail(413, "unit_too_large");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(n);
  let pos = 0;
  for (const x of chunks) { bytes.set(x, pos); pos += x.length; }
  return bytes;
}

export function validateMedicalUnit01(x) {
  const invalid = () => { throw fail(400, "invalid_medical_unit01"); };
  if (!obj(x, ["version","title","test","unitTitle","count","sections"]) ||
      x.version !== 2 || x.title !== TITLE || x.test !== "01" || x.unitTitle !== "Unit 01" || x.count !== 50 ||
      !Array.isArray(x.sections) || x.sections.length !== sizes.length) invalid();
  const sections = [], questions = [];
  for (const [i,s] of x.sections.entries()) {
    if (!obj(s, ["position","label","directions","questions","sharedOptions","sharedOptionsPlacement"]) ||
        s.position !== i+1 || s.label !== labels[i] || !str(s.directions) ||
        !Array.isArray(s.questions) || s.questions.length !== sizes[i]) invalid();
    if (i === 2 ? !list(s.sharedOptions,10,500) || !s.sharedOptions.length || s.sharedOptionsPlacement !== "after" :
                  s.sharedOptions != null || s.sharedOptionsPlacement != null) invalid();
    sections.push({p:s.position,label:s.label,directions:s.directions,shared:nullableList(s.sharedOptions),placement:s.sharedOptionsPlacement??null});
    for (const [j,q] of s.questions.entries()) {
      if (!obj(q, ["no","sourceLabel","kind","stem","options","optionLabels","answerLabel","answer","explanation","translation","questionType"]) ||
          q.no !== questions.length+1 || !str(q.sourceLabel,32) || !str(q.stem,5000) ||
          !str(q.answer,2000) || !str(q.explanation,4000) || !str(q.translation,5000) ||
          !list(q.options,10,1000) ||
          (i===0 ? !["choice","order","error_correction"].includes(q.kind) || !/^[A-E]$/.test(q.questionType??"") :
           i===1 ? q.kind!=="choice" || !/^[A-E]$/.test(q.questionType??"") : q.questionType != null || q.kind!=="fill")) invalid();
      if (q.kind === "choice") {
        if (q.options.length < 2 || !Number.isInteger(q.answerLabel) ||
            q.options[q.answerLabel-1] !== q.answer ||
            !list(q.optionLabels,10,32) || q.optionLabels.length !== q.options.length ||
            new Set(q.optionLabels).size !== q.optionLabels.length) invalid();
      } else if (q.options.length || q.optionLabels != null || q.answerLabel != null ||
          (q.kind === "order" && !/ +\/ +|①[\s\S]+②/.test(q.stem))) invalid();
      questions.push({s:s.position,p:j+1,no:q.no,label:q.sourceLabel,kind:q.kind,stem:q.stem,
        options:nullableList(q.options),labels:nullableList(q.optionLabels),key:q.answerLabel??null,
        answer:q.answer,explanation:q.explanation,translation:q.translation,type:q.questionType??null});
    }
  }
  return {sections,questions};
}

// Capability is added only after the owner approves this exact packet on the
// same-origin form; no existing token or general Works write authorization applies.
export async function recordMedicalApproval(db, challenge, digest, now=Date.now()) {
  if (!medicalApprovalMatches(challenge,digest)) throw fail(400,"invalid_approval_reference");
  await db.batch([
    sql(db,`CREATE TABLE IF NOT EXISTS print_medical01_approvals (
      challenge TEXT PRIMARY KEY, digest TEXT NOT NULL, expires_at INTEGER NOT NULL)`),
    sql(db,`DELETE FROM print_medical01_approvals WHERE expires_at <= ?`,now),
    sql(db,`INSERT INTO print_medical01_approvals (challenge,digest,expires_at) VALUES(?,?,?)
       ON CONFLICT(challenge) DO NOTHING`,challenge,digest,now+TTL),
  ]);
  const row=await sql(db,"SELECT digest FROM print_medical01_approvals WHERE challenge=? AND expires_at>?",challenge,now).first();
  if(row?.digest!==digest)throw fail(409,"approval_conflict");
}

const receipt = (db, challenge, digest) => sql(db,`SELECT created_at AS createdAt FROM print_medical01_retained
  WHERE challenge=? AND digest=?`,challenge,digest).first().catch(()=>null);
const target = "(SELECT id FROM fixed_grammar_tests WHERE series_key=? AND test_no=1)";
const result = (r, replayed) => ({series:KEY,unit:"01",count:50,importedAt:r.createdAt,replayed});
function decodePacket(bytes) {
  try { return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
  catch { throw fail(400,"invalid_medical_unit01"); }
}
async function confirmMedicalReadback(db, packet) {
  const visible=await readTextGrammarTest({DB:db},KEY,1);
  if(!visible || visible.test !== "01" || visible.title !== TITLE || visible.count !== 50 ||
      visible.sections.length !== packet.sections.length) throw fail(503,"unit_readback_mismatch");
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  for (const [i,source] of packet.sections.entries()) {
    const seen=visible.sections[i];
    if(seen.position!==source.position || seen.label!==source.label || seen.directions!==source.directions ||
        !eq(seen.sharedOptions??[],source.sharedOptions??[]) || seen.sharedOptionsPlacement!==source.sharedOptionsPlacement ||
        seen.questions.length!==source.questions.length) throw fail(503,"unit_readback_mismatch");
    for (const [j,q] of source.questions.entries()) {
      const observed=seen.questions[j];
      if(observed.no!==q.no || observed.sourceLabel!==q.sourceLabel || observed.kind!==q.kind ||
          observed.stem!==q.stem || !eq(observed.options,q.options) ||
          !eq(observed.optionLabels??[],q.optionLabels??[]) || observed.questionType!==q.questionType ||
          observed.answerLabel!==q.answerLabel || observed.answer!==q.answer ||
          observed.explanation!==prefixProblemTranslation(q.explanation,q.translation)) throw fail(503,"unit_readback_mismatch");
    }
  }
}


export async function importMedicalUnit01(db, bytes, challenge, now=Date.now()) {
  if (!base64digest.test(challenge ?? "")) throw fail(403,"approval_required");
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MEDICAL_BYTES) throw fail(413,"unit_too_large");
  const digest=await medicalDigest(bytes);
  const before=await receipt(db,challenge,digest);
  if(before) { await confirmMedicalReadback(db,decodePacket(bytes)); return result(before,true); }
  const approved=await sql(db,"SELECT expires_at FROM print_medical01_approvals WHERE challenge=? AND digest=? AND expires_at>?",challenge,digest,now).first().catch(()=>null);
  if(!approved)throw fail(403,"approval_required");
  const payload=decodePacket(bytes);
  const {sections,questions}=validateMedicalUnit01(payload);
  const sectionJson=JSON.stringify(sections), questionJson=JSON.stringify(questions);
  // A NOT NULL constraint makes an invalid or concurrently consumed approval
  // abort the entire D1 batch. Both the unique Unit 01 key and receipt prevent duplicates.
  const statements=[
    sql(db,`CREATE TABLE IF NOT EXISTS print_medical01_retained(
      challenge TEXT PRIMARY KEY, digest TEXT NOT NULL, created_at INTEGER NOT NULL,
      approval_expiry INTEGER NOT NULL, CHECK (approval_expiry > created_at))`),
    sql(db,"INSERT INTO fixed_grammar_tests (series_key,series_title,test_no,expected_questions,ready) VALUES(?,?,1,50,0)",KEY,TITLE),
    sql(db,`INSERT INTO fixed_grammar_sections(test_id,position,directions)
      SELECT ${target},j.value->>'$.p',j.value->>'$.directions' FROM json_each(?) j`,KEY,sectionJson),
    sql(db,`INSERT INTO fixed_grammar_section_format(section_id,source_heading,shared_options,shared_placement)
      SELECT s.id,j.value->>'$.label',j.value->>'$.shared',j.value->>'$.placement'
      FROM json_each(?) j JOIN fixed_grammar_sections s ON s.position=j.value->>'$.p'
      WHERE s.test_id=${target}`,sectionJson,KEY),
    sql(db,`INSERT INTO fixed_grammar_questions(test_id,section_id,position,source_no,kind,stem,options,answer_label,answer_text,explanation)
      SELECT s.test_id,s.id,j.value->>'$.p',j.value->>'$.no',j.value->>'$.kind',j.value->>'$.stem',
        j.value->>'$.options',j.value->>'$.key',j.value->>'$.answer',j.value->>'$.explanation'
      FROM json_each(?) j JOIN fixed_grammar_sections s ON s.position=j.value->>'$.s' WHERE s.test_id=${target}`,questionJson,KEY),
    ...[
      ["fixed_grammar_question_format(question_id,source_label,option_labels)","j.value->>'$.label',j.value->>'$.labels'",""],
      ["fixed_grammar_question_translations(question_id,translation)","j.value->>'$.translation'",""],
      ["fixed_grammar_question_types(question_id,question_type)","j.value->>'$.type'","AND j.value->>'$.type' IS NOT NULL"],
    ].map(([table,fields,suffix])=>sql(db,`INSERT INTO ${table} SELECT q.id,${fields}
      FROM json_each(?) j JOIN fixed_grammar_questions q ON q.source_no=j.value->>'$.no' WHERE q.test_id=${target} ${suffix}`,questionJson,KEY)),
    sql(db,`UPDATE fixed_grammar_tests SET ready=1 WHERE id=${target} AND expected_questions=50
      AND (SELECT count(*) FROM fixed_grammar_questions q JOIN fixed_grammar_question_format f ON q.id=f.question_id
      JOIN fixed_grammar_question_translations tr ON tr.question_id=q.id WHERE q.test_id=fixed_grammar_tests.id)=50`,KEY),
    sql(db,`INSERT INTO print_medical01_retained (challenge,digest,created_at,approval_expiry) VALUES(?,?,?,
      (SELECT expires_at FROM print_medical01_approvals WHERE challenge=? AND digest=? AND EXISTS (SELECT 1 FROM fixed_grammar_tests WHERE id=${target} AND ready=1)))`,challenge,digest,now,challenge,digest,KEY),
    sql(db,"DELETE FROM print_medical01_approvals WHERE challenge=? AND digest=?",challenge,digest),
  ];
  try { await db.batch(statements); }
  catch {
    const repeat=await receipt(db,challenge,digest);
    if(repeat){await confirmMedicalReadback(db,payload);return result(repeat,true);}
    throw fail(409,"unit_not_imported");
  }
  const after=await receipt(db,challenge,digest);
  if(!after)throw fail(503,"check_before_retry");
  await confirmMedicalReadback(db,payload);
  return result(after,false);
}
