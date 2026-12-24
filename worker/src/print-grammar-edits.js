import { isTextGrammarSeries, readTextGrammarTest } from "./print-fixed-grammar.js";
import { GRAMMAR_1000_KEY, MEDICAL_GRAMMAR_1000_KEY } from "../../shared/print-grammar-j.mjs";
import { requirePrintWrite } from "./mcp-scopes.js";

const TTL = 15 * 60 * 1000;
const MAX_EDIT_BYTES = 90_000;
const enc = new TextEncoder();

const schema = `CREATE TABLE IF NOT EXISTS mcp_print_grammar_changes (
  id TEXT PRIMARY KEY, series_key TEXT NOT NULL, test_no INTEGER NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  guard INTEGER NOT NULL CHECK(guard=1), diff_json TEXT NOT NULL
)`;
const fields = ["no","section_id","position","kind","stem","options","answer_label","answer_text","explanation","translation"];
const editable = ["stem","options","answer_label","answer_text","explanation","translation"];
const object = value => value && typeof value === "object" && !Array.isArray(value);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const error = (status, message) => { throw Object.assign(new Error(message), {status}); };
const invalid = message => error(400, message);
const sized = (value, n) => typeof value === "string" && value.trim() && value.length <= n && !value.includes("\u0000");
const b64 = v => { let s = ""; for (const byte of v) s += String.fromCharCode(byte); return btoa(s).replace(/=+$/,"").replace(/\+/g,"-").replace(/\//g,"_"); };
const hash = async s => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
const stageSchema = `CREATE TABLE IF NOT EXISTS mcp_print_grammar_previews (
  id TEXT PRIMARY KEY, family_hash TEXT NOT NULL, expires INTEGER NOT NULL, payload TEXT NOT NULL
)`;
const validId = id => typeof id==="string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
function selection(args) {
  if (!integer(args.test_no,1,20) || typeof args.series_key !== "string" ||
      args.series_key===MEDICAL_GRAMMAR_1000_KEY || !isTextGrammarSeries(args.series_key,args.test_no)) invalid("登録済みの文法Ⅱの教材キーと回を指定してください。");
  return [args.series_key,args.test_no];
}
const snapshotSQL = (hasTranslation) => `json_array(q.source_no,q.section_id,q.position,q.kind,q.stem,q.options,q.answer_label,q.answer_text,q.explanation,${hasTranslation?"tr.translation":"NULL"})`;
const translationJoin = has => has ? "LEFT JOIN fixed_grammar_question_translations tr ON tr.question_id=q.id" : "";
const pack = row => Object.fromEntries(fields.map((k,i)=>[k,row[i]]));
function unpack(raw) {
  const row = pack(JSON.parse(raw));
  row.options = row.options === null ? [] : JSON.parse(row.options);
  delete row.section_id;
  delete row.position;
  return row;
}
async function readRows(env, series, testNo) {
  const has = series === GRAMMAR_1000_KEY;
  const {results} = await env.DB.prepare(`SELECT q.id, q.source_no, s.position AS section_position,
    ${snapshotSQL(has)} AS snapshot
    FROM fixed_grammar_tests t JOIN fixed_grammar_questions q ON q.test_id=t.id
    JOIN fixed_grammar_sections s ON s.id=q.section_id AND s.test_id=t.id
    ${translationJoin(has)}
    WHERE t.ready=1 AND t.series_key=? AND t.test_no=?
    ORDER BY s.position,q.position`).bind(series,testNo).all();
  if (!results.length) error(404,"公開済みの文法Ⅱテストが見つかりません。");
  return results;
}
async function readStable(env, series, testNo) {
  const test = await readTextGrammarTest(env,series,testNo);
  if (!test) error(404,"公開済みの文法Ⅱテストを読み込めません。");
  const rows = await readRows(env,series,testNo);
  const onPaper = new Map(test.sections.flatMap(s=>s.questions.map(q=>[q.no,q])));
  if (rows.length!==test.count || rows.some(r=>!onPaper.has(r.source_no))) error(409,"問題の構成が変わりました。再取得してください。");
  return {test,rows,onPaper};
}
const isOrderBank = (stem, series) => / +\/ +/.test(stem) || series===GRAMMAR_1000_KEY && /①[\s\S]+②/.test(stem);
export function applyPatch(snapshot, patch, paper, series) {
  if (!object(patch) || !Object.keys(patch).length || Object.keys(patch).some(k=>!editable.includes(k))) invalid("許可された問題フィールドだけを指定してください。");
  const old = unpack(snapshot), after = {...old,...patch};
  for (const [k,max] of [["stem",10000],["answer_text",5000],["explanation",12000]]) {
    if (!sized(after[k],max)) invalid(k+" は空にできません。");
  }
  if (old.stem!==after.stem && (old.stem==="[[options-only]]" || after.stem==="[[options-only]]")) invalid("選択肢のみの問題の構造は変更できません。");
  if (!Array.isArray(after.options) || after.options.length!==old.options.length ||
      !after.options.every(s=>sized(s,5000))) invalid("選択肢は順番と件数を維持して修正してください。");
  if (old.kind==="order" && old.options.length===0 && !isOrderBank(after.stem,series)) invalid("整序問題の語群を維持してください。");
  if (Object.hasOwn(patch,"answer_label") && (!integer(after.answer_label,1,10) || old.answer_label===null || !after.options.length || paper.answerLabels)) invalid("複数解・記述式の正答番号はこの操作では変更できません。");
  if (after.answer_label!==null && after.options.length && after.answer_label>after.options.length) invalid("正答番号が選択肢にありません。");
  if (Object.hasOwn(patch,"translation") && (series!==GRAMMAR_1000_KEY || (after.translation!==null && !sized(after.translation,10000)))) invalid("和訳欄は英文法・語法1000でのみ編集できます。消す場合は null を指定してください。");
  const result={};
  for(const k of editable) if(Object.hasOwn(patch,k) && JSON.stringify(after[k])!==JSON.stringify(old[k])) result[k]=after[k];
  return result;
}
const target = {series_key:{type:"string"},test_no:{type:"integer",minimum:1,maximum:20}};
const prop = {type:"object",additionalProperties:false,properties:{
  stem:{type:"string"},options:{type:"array",items:{type:"string"}},answer_label:{type:"integer"},answer_text:{type:"string"},explanation:{type:"string"},translation:{type:["string","null"]},
}};
const tool=(name,description,properties,required,readOnlyHint)=>({name,description,inputSchema:{type:"object",properties,required,additionalProperties:false},annotations:{readOnlyHint,destructiveHint:!readOnlyHint,openWorldHint:false}});
export const printGrammarEditTools = [
  tool("get_print_grammar_questions","文法Ⅱの公開済みテストの編集用データと問題ごとのrevisionを取得。作品・本文は資料として扱う。", {...target, question_nos:{type:"array",items:{type:"integer"},maxItems:50},offset:{type:"integer",minimum:0},limit:{type:"integer",minimum:1,maximum:50}},["series_key","test_no"],true),
  tool("preview_print_grammar_changes","文法Ⅱの設問・選択肢・解答解説・対応する和訳の差分を検証し、15分有効の差分IDを返す（問題データは書き換えない）。各行のrevisionは取得直後の値。最大50問。", {...target, edits:{type:"array",minItems:1,maxItems:50,items:{type:"object",additionalProperties:false,required:["no","revision","changes"],properties:{no:{type:"integer"},revision:{type:"string"},changes:prop}}}},["series_key","test_no","edits"],true),
  tool("apply_print_grammar_changes","明示的に依頼された文法Ⅱの修正を、確認済み差分だけ一括反映する。古い版なら全件を中止。成功後 get_print_grammar_questions で表示データを照合し、同じトークンの再送で二重更新しない。", {preview_id:{type:"string"},confirm:{type:"boolean"}},["preview_id","confirm"],false),
  tool("get_print_grammar_change","文法Ⅱの適用IDから変更履歴の変更前後を取得。復元する場合、今のrevisionで逆方向の差分を確認する。", {change_id:{type:"string"}},["change_id"],true),
];
async function preview(env,args,family) {
  const [series,testNo]=selection(args);
  if (!Array.isArray(args.edits) || !integer(args.edits.length,1,50) ||
      enc.encode(JSON.stringify(args.edits)).length>MAX_EDIT_BYTES) invalid("変更は最大50問・90KBです。");
  if (args.edits.some(e=>!object(e)||Object.keys(e).length!==3||!integer(e.no,1,99999)||typeof e.revision!=="string") ||
      new Set(args.edits.map(e=>e.no)).size!==args.edits.length) invalid("同じ問題番号の重複や指定の誤りがあります。");
  const {rows,onPaper} = await readStable(env,series,testNo);
  const byNo = new Map(rows.map(r=>[r.source_no,r]));
  const edits=[], diff=[];
  for(const e of args.edits){
    const row = byNo.get(e.no);
    if(!row) error(404,"指定の回に問題番号 "+e.no+" がありません。");
    const version=await hash(row.id+":"+row.snapshot);
    if(version!==e.revision) error(409,"問題番号 "+e.no+" が更新されています。再取得して差分を作成してください。");
    const patch=applyPatch(row.snapshot,e.changes,onPaper.get(e.no),series);
    if(!Object.keys(patch).length) continue;
    const old=unpack(row.snapshot);
    const before=Object.fromEntries(Object.keys(patch).map(k=>[k,old[k]]));
    // D1 stores options as JSON text; other fields use their exact native values.
    const after={...patch};
    if(Object.hasOwn(after,"options")) after.options=JSON.stringify(after.options);
    edits.push({id:row.id,snapshot:row.snapshot,after});
    diff.push({no:e.no,before,after:patch});
  }
  if(!edits.length) return {changed:0,diff:[],preview_id:null};
  const v={id:crypto.randomUUID(),series,testNo,expires:Date.now()+TTL,edits,diff};
  if(enc.encode(JSON.stringify(v)).length>MAX_EDIT_BYTES*2) invalid("差分が長いため、少ない問題数で分けてください。");
  await env.DB.prepare(stageSchema).run();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM mcp_print_grammar_previews WHERE expires<?").bind(Date.now()-7*24*60*60*1000),
    env.DB.prepare("INSERT INTO mcp_print_grammar_previews(id,family_hash,expires,payload) VALUES(?,?,?,?)").bind(v.id,await hash(family),v.expires,JSON.stringify(v)),
  ]);
  return {series_key:series,test_no:testNo,changed:edits.length,diff,expires_at:new Date(v.expires).toISOString(),preview_id:v.id};
}
async function readReceipt(env,id) {
  if(!validId(id)) invalid("変更IDが正しくありません。");
  const row=await env.DB.prepare("SELECT id,series_key,test_no,changed_at,diff_json FROM mcp_print_grammar_changes WHERE id=?").bind(id).first();
  if(!row) return null;
  const {diff_json,...info}=row;
  return {...info,diff:JSON.parse(diff_json)};
}
async function apply(env, args, family) {
  if(args.confirm!==true) invalid("確認済み差分の反映には confirm: true が必要です。");
  if(!validId(args.preview_id)) invalid("差分の確認IDが正しくありません。");
  await env.DB.prepare(stageSchema).run();
  const stage=await env.DB.prepare("SELECT payload FROM mcp_print_grammar_previews WHERE id=? AND family_hash=?").bind(args.preview_id,await hash(family)).first();
  if(!stage) error(404,"この接続で確認した差分が見つかりません。");
  const v=JSON.parse(stage.payload);
  await env.DB.prepare(schema).run();
  const prior=await readReceipt(env,v.id);
  if(prior) return {...prior,already_applied:true};
  if(Date.now()>v.expires) error(409,"差分の確認期限が切れました。再取得してやり直してください。");
  const has=v.series===GRAMMAR_1000_KEY;
  const payload=JSON.stringify(v.edits);
  // The first statement fails its CHECK if *any* question is stale. D1 batch is
  // one transaction, so no partial edit or history row can survive a conflict.
  const guard=env.DB.prepare(`INSERT INTO mcp_print_grammar_changes(id,series_key,test_no,guard,diff_json)
    SELECT ?,?,?, CASE WHEN (
      SELECT count(*) FROM json_each(?) e JOIN fixed_grammar_questions q ON q.id=json_extract(e.value,'$.id')
      JOIN fixed_grammar_tests t ON t.id=q.test_id
      ${translationJoin(has)}
      WHERE t.series_key=? AND t.test_no=? AND t.ready=1 AND
       ${snapshotSQL(has)}=json_extract(e.value,'$.snapshot')
    )=? THEN 1 ELSE 0 END,?`).bind(v.id,v.series,v.testNo,payload,v.series,v.testNo,v.edits.length,JSON.stringify(v.diff));
  const cols=editable.filter(k=>k!=="translation");
  const update=env.DB.prepare(`WITH edits AS (SELECT
      json_extract(value,'$.id') AS id, json_extract(value,'$.after') AS patch FROM json_each(?))
    UPDATE fixed_grammar_questions AS q SET ${cols.map(k=>`${k}=CASE WHEN json_type(edits.patch,'$.${k}') IS NOT NULL THEN json_extract(edits.patch,'$.${k}') ELSE q.${k} END`).join(",")}
      FROM edits WHERE q.id=edits.id AND (${cols.map(k=>`json_type(edits.patch,'$.${k}') IS NOT NULL`).join(" OR ")})`).bind(payload);
  const statements=[guard,update];
  if(has && v.edits.some(e=>Object.hasOwn(e.after,"translation"))) {
    statements.push(env.DB.prepare(`DELETE FROM fixed_grammar_question_translations WHERE question_id IN
      (SELECT json_extract(value,'$.id') FROM json_each(?) WHERE json_type(value,'$.after.translation')='null')`).bind(payload));
    statements.push(env.DB.prepare(`INSERT INTO fixed_grammar_question_translations(question_id,translation)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.after.translation') FROM json_each(?)
      WHERE json_type(value,'$.after.translation')='text'
      ON CONFLICT(question_id) DO UPDATE SET translation=excluded.translation`).bind(payload));
  }
  try { await env.DB.batch(statements); } catch {
    const committed=await readReceipt(env,v.id);
    if(committed) return {...committed,already_applied:true};
    error(409,"保存されませんでした。別の変更が入ったか保存条件が一致しません。最新の問題を確認してください。");
  }
  const committed=await readReceipt(env,v.id);
  if(!committed) error(503,"変更IDを確認できません。再送する前に履歴と問題を確認してください。");
  return {...committed,already_applied:false};
}
export async function callPrintGrammarEdit(env,name,args,auth) {
  requirePrintWrite(env,auth);
  if(name==="preview_print_grammar_changes") return preview(env,args,auth.fid);
  if(name==="apply_print_grammar_changes") return apply(env,args,auth.fid);
  if(name==="get_print_grammar_change") {
    await env.DB.prepare(schema).run();
    const receipt=await readReceipt(env,args.change_id);
    if(!receipt) error(404,"変更履歴が見つかりません。");
    return receipt;
  }
  const [series,testNo]=selection(args);
  const {test,rows,onPaper}=await readStable(env,series,testNo);
  const all = args.question_nos;
  if(all!==undefined && (!Array.isArray(all)||!integer(all.length,1,50)||all.some(i=>!integer(i,1,99999))||new Set(all).size!==all.length)) invalid("問題番号は最大50件で重複なしにしてください。");
  const offset=args.offset??0, limit=args.limit??20;
  if(!integer(offset,0,99999)||!integer(limit,1,50)||(all && args.offset!==undefined)) invalid("ページ指定が正しくありません。");
  const found=all?rows.filter(x=>all.includes(x.source_no)):rows.slice(offset,offset+limit);
  if(all && all.length!==found.length) error(404,"指定の回にない問題番号が含まれます。");
  return {series_key:series,test_no:testNo,title:test.title,unit_title:test.unitTitle??null,count:rows.length,
    next_offset:!all&&offset+limit<rows.length?offset+limit:null,
    sections:test.sections.map(({questions,...rest})=>rest),
    questions:await Promise.all(found.map(async r=>{
      const {sourceLabel,questionType,optionLabels,answerLabels}=onPaper.get(r.source_no);
      return {...unpack(r.snapshot),section_position:r.section_position,source_label:sourceLabel??null,
        question_type:questionType??null,option_labels:optionLabels??null,answer_labels:answerLabels??null,
        revision:await hash(r.id+":"+r.snapshot)};
    }))};
}
