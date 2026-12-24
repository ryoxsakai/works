import { validWord2Payload, validWord2Explanations, readFixedWord2, isWord2Range } from "./print-fixed-word2.js";
import { validLastMinutePayload } from "./print-last-minute-vocab.js";
import { isTextGrammarSeries, readTextGrammarTest } from "./print-fixed-grammar.js";
import { validateGrammar3, GRAMMAR3_BOOKS, GRAMMAR3_FOLDER, GRAMMAR3_LIMIT } from "../../print/grammar3.mjs";
import { validateReadingPacket, READING_SERIES, selectReadingFile, READING_FOLDER, READING_MAX_BYTES } from "../../print/reading1.mjs";

const encoder = new TextEncoder();
const hash = async text => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(text))), n=>n.toString(16).padStart(2,"0")).join("");
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const bad=message=>fail(400,message);
const integer=(v,min=1,max=2147483647)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const keys=(v,allowed,required=[])=>obj(v)&&Object.keys(v).every(k=>allowed.includes(k))&&required.every(k=>Object.hasOwn(v,k));
const txt=(v,max=12000)=>typeof v==="string"&&v.length<=max&&v.trim()&&!v.includes("\u0000");
const optional=(v,max)=>v===null||txt(v,max);
const json=JSON.stringify;
const query=(db,sql,bindings=[])=>bindings.length?db.prepare(sql).bind(...bindings):db.prepare(sql);
const rows=async(db,sql,params=[]) => (await query(db,sql,params).all()).results;
const uuid=v=>typeof v==="string"&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v);
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const round=n=>String(n).padStart(2,"0");
const MAX_BYTES=180000, TTL=15*60*1000, MAX_EDITS=20;
const kinds=["word1","grammar1","word2","grammar2","grammar3","reading1"];
const wordFields=["kind","headword","meaning","example","example_meaning"];
const gramFields=["type","question","choices","answer","explanation"];
const fixedFields=["stem","options","answer_label","answer_text","explanation","translation"];
const schema=(properties,required=Object.keys(properties))=>({type:"object",properties,required,additionalProperties:false});
const str={type:"string"}, num={type:"integer",minimum:1};
const targetSpec=schema({kind:{type:"string",enum:kinds},book_id:num,unit_id:num,no:num,sub_no:{type:"integer",minimum:0},series_key:str,test_no:num},["kind"]);
const tool=(name,description,properties,required,readonly=true)=>({
  name,description,inputSchema:schema(properties,required),
  annotations:{readOnlyHint:readonly,destructiveHint:name==="apply_print_changes",idempotentHint:readonly||name==="apply_print_changes",openWorldHint:false}
});
const editSpec=schema({target:targetSpec,expected_revision:str,operation:{type:"string",enum:["update","add"]},changes:{type:"object"}});
export const printManagementTools=[
 tool("list_print_catalog","テスト印刷の教材カタログ。D1教材の現在のID・範囲・公開状態と固定教材系列の対応を列挙。未取得のファイルについて公開状態は断定しない。",{kind:{type:"string",enum:kinds}},[]),
 tool("search_print_items","単語Ⅰ・文法Ⅰの指定教材内の検索とページ送り。現在の実データと各行のrevisionを返す。",{kind:{type:"string",enum:["word1","grammar1"]},book_id:num,unit_id:num,query:str,after_no:{type:"integer",minimum:0},after_sub_no:{type:"integer",minimum:0},limit:{type:"integer",minimum:1,maximum:50}},["kind"]),
 tool("get_print_item","正確な教材番号を取得。D1は編集用revision付き。単語Ⅱ・文法Ⅱのテスト全体、文法Ⅲ・長文Ⅰは特定の回を指定できる。存在しない追加先も同じIDで確認可能。",{target:targetSpec},["target"]),
 tool("preview_print_changes","D1の最大20対象を差分確認。行ごとのrevision必須。単語Ⅰ/文法Ⅰの既存教材への項目追加、単語Ⅱの固定テスト更新/追加、文法Ⅱの問題内容更新に対応。既存の章・テスト構造は変えない。",{edits:{type:"array",items:editSpec,minItems:1,maxItems:MAX_EDITS},reason:str},["edits","reason"],false),
 tool("apply_print_changes","確認済み差分を一括反映。競合・期限切れなら全件中止。同一IDは二重適用しない。",{preview_id:str,proposal_hash:str,confirm:{type:"boolean",const:true}},["preview_id","proposal_hash","confirm"],false),
 tool("get_print_change_history","変更IDと保存済みの差分・復元可能なスナップショットを読む（管理スコープのみ）。",{change_id:str},["change_id"]),
 tool("prepare_print_restore","一点以上の指定した履歴（同じ変更の全対象）から現在と照合して復元差分を確認。追加された項目の取り消しは登録直後と一致する場合のみ。",{change_id:str,reason:str},["change_id","reason"],false),
];
const READ=new Set(["list_print_catalog","search_print_items","get_print_item"]);
export const printManagementReadTools=printManagementTools.filter(tool=>READ.has(tool.name));
function authorize(env,auth,name){
  if(env.WORKS_PRINT_MANAGEMENT_ENABLED!=="true"||!auth?.fid||!env.ALLOWED_EMAIL||auth.email!==env.ALLOWED_EMAIL||
      !["print:read","print:manage"].includes(auth.scope)) fail(403,"専用のテスト印刷接続が必要です。");
  if(!READ.has(name)&&auth.scope!=="print:manage") fail(403,"編集と変更履歴には別途管理権限が必要です。");
}
function target(v,mutating=false){
 if(!obj(v)||!kinds.includes(v.kind)) bad("教材種別が不正です。");
 const kind=v.kind;
 const allowed=kind==="word1"?["kind","book_id","no","sub_no"]:kind==="grammar1"?["kind","unit_id","no"]:
    kind==="word2"?["kind","series_key","test_no"]:["kind","series_key","test_no",...(kind==="grammar2"?["no"]:[])];
 const required=kind==="word1"?["kind","book_id","no"]:kind==="grammar1"?["kind","unit_id","no"]:
    ["kind","series_key",...(["word2","grammar2"].includes(kind)?["test_no"]:[]),...(mutating&&kind==="grammar2"?["no"]:[])];
 if(!keys(v,allowed,required))bad("教材のID・番号を正確に指定してください。");
 if(v.book_id!==undefined&&!integer(v.book_id)||v.unit_id!==undefined&&!integer(v.unit_id)||v.no!==undefined&&!integer(v.no,1,999999)||
    v.sub_no!==undefined&&!integer(v.sub_no,0,9999)||v.test_no!==undefined&&!integer(v.test_no,1,50)) bad("教材番号の形式が不正です。");
 if(kind==="word1") return {kind,book_id:v.book_id,no:v.no,sub_no:v.sub_no??0};
 if(kind==="grammar1") return {kind,unit_id:v.unit_id,no:v.no};
 if(typeof v.series_key!=="string") bad("教材キーを指定してください。");
 if(kind==="word2"&&!isWord2Range(v.series_key,round(v.test_no))) bad("単語Ⅱの教材・回が不正です。");
 if(kind==="grammar2"&&!isTextGrammarSeries(v.series_key,v.test_no)) bad("文法Ⅱの教材・回が不正です。");
 if(kind==="grammar3"&&!GRAMMAR3_BOOKS.has(v.series_key)||kind==="reading1"&&!READING_SERIES.has(v.series_key)) bad("教材キーが不正です。");
 return {kind,series_key:v.series_key,...(v.test_no!==undefined?{test_no:v.test_no}:{}),...(v.no!==undefined?{no:v.no}:{})};
}
function word2Table(t){
 if(t.series_key==="target-finish") return {table:"fixed_target_finish_tests",where:"range_no=?",params:[t.test_no],hasHash:true};
 if(t.series_key==="last-minute-vocab") return {table:"fixed_last_minute_vocab_tests",where:"range_no=?",params:[t.test_no],hasHash:true};
 return {table:"fixed_word2_tests",where:"book_key=? AND range_no=?",params:[t.series_key,t.test_no],hasHash:false};
}
function snapshotSpec(t){
 if(t.kind==="word1") return {sql:`SELECT json_array(b.id,b.name,b.sort_order,
   (SELECT json_array(e.id,e.kind,e.headword,e.meaning,e.example,e.example_meaning) FROM word_entries e WHERE e.book_id=b.id AND e.no=? AND e.sub_no=?)) FROM word_books b WHERE b.id=?`, params:[t.no,t.sub_no,t.book_id]};
 if(t.kind==="grammar1") return {sql:`SELECT json_array(u.id,u.book_id,u.name,u.sort_order,
   (SELECT json_array(q.id,q.type,q.question,q.choices,q.answer,q.explanation) FROM grammar_questions q WHERE q.unit_id=u.id AND q.no=?)) FROM grammar_units u JOIN grammar_books b ON b.id=u.book_id WHERE u.id=?`,params:[t.no,t.unit_id]};
 if(t.kind==="word2"){
   const a=word2Table(t);
   return {sql:`SELECT json_array(payload,ready,${a.hasHash?"source_sha256":"NULL"}) FROM ${a.table} WHERE ${a.where}`,params:a.params};
 }
 if(t.kind==="grammar2"&&t.no!==undefined) {
   // Keep the structural metadata and shared option bank in the exact revision,
   // while writing only the allowed question fields.
   return {sql:`SELECT json_array(t.id,t.ready,t.expected_questions,t.series_title,s.id,s.position,s.directions,
     c.label,c.context,c.options,sf.source_heading,sf.shared_options,sf.shared_option_labels,sf.shared_placement,
     q.id,q.source_no,q.position,q.kind,q.stem,q.options,q.answer_label,q.answer_text,q.explanation,q.attribution,
     qf.source_label,qf.option_labels,qf.answer_labels,qt.question_type,tr.translation)
     FROM fixed_grammar_tests t JOIN fixed_grammar_questions q ON q.test_id=t.id
     JOIN fixed_grammar_sections s ON s.id=q.section_id AND s.test_id=t.id
     LEFT JOIN fixed_grammar_section_context c ON c.section_id=s.id
     LEFT JOIN fixed_grammar_section_format sf ON sf.section_id=s.id
     LEFT JOIN fixed_grammar_question_format qf ON qf.question_id=q.id
     LEFT JOIN fixed_grammar_question_types qt ON qt.question_id=q.id
     LEFT JOIN fixed_grammar_question_translations tr ON tr.question_id=q.id
     WHERE t.series_key=? AND t.test_no=? AND q.source_no=? AND t.ready=1`,params:[t.series_key,t.test_no,t.no]};
 }
 bad("この教材はD1の項目編集には対応していません。");
}
async function state(db,t){
 const spec=snapshotSpec(t);
 return (await query(db,`SELECT (${spec.sql}) AS snapshot`,spec.params).first()).snapshot??null;
}
const revision=(t,raw)=>hash(json([t,raw]));
function parseState(t,raw){
 if(raw===null)return null;
 const a=JSON.parse(raw);
 if(t.kind==="word1"||t.kind==="grammar1"){
   const row=a.at(-1);
   return {parent:{id:a[0],name:t.kind==="word1"?a[1]:a[2]},value:row===null?null:Object.fromEntries(["id",...(t.kind==="word1"?wordFields:gramFields)].map((k,i)=>[k,k==="choices"&&row[i]!==null?JSON.parse(row[i]):row[i]]))};
 }
 if(t.kind==="word2")return {value:a[1]===1?{payload:JSON.parse(a[0])}:null,ready:a[1]===1};
 return {section_id:a[4],kind:a[17],value:{id:a[14],stem:a[18],options:a[19]===null?[]:JSON.parse(a[19]),answer_label:a[20],answer_text:a[21],explanation:a[22],translation:a[28]},answer_labels:a[26]===null?null:JSON.parse(a[26]),question_type:a[27],source_label:a[24],option_labels:a[25]===null?null:JSON.parse(a[25])};
}
function values(parsed){const v=parsed?.value; if(!v)return null;const {id,...rest}=v;return rest;}
async function getD1(env,t){
 const raw=await state(env.DB,t), parsed=parseState(t,raw);
 if((t.kind==="word1"||t.kind==="grammar1")&&raw===null)fail(404,"教材の親IDがありません。");
 if(t.kind==="grammar2"&&!raw)fail(404,"公開済みの設問がありません。");
 if(t.kind==="word2"&&parsed&&!parsed.ready)fail(409,"非公開版はこの操作では扱いません。");
 const result={target:t,revision:await revision(t,raw),...parsed??{value:null}};
 if(t.kind==="word2"&&parsed?.ready){result.print_payload=await readFixedWord2(env,t.series_key,round(t.test_no));result.print_verified=result.print_payload!==null;}
 if(t.kind==="grammar2"){
  const test=await readTextGrammarTest(env,t.series_key,t.test_no);
  result.print_item=test?.sections.flatMap(s=>s.questions).find(q=>q.no===t.no)??null;
  result.print_verified=result.print_item!==null;
 }
 return result;
}
async function search(env,a){
 if(!keys(a,["kind","book_id","unit_id","query","after_no","after_sub_no","limit"],["kind"])||!["word1","grammar1"].includes(a.kind))bad("検索対象を指定してください。");
 const w=a.kind==="word1", id=w?a.book_id:a.unit_id;
 const after=a.after_no??0, sub=a.after_sub_no??0, limit=a.limit??20;
 if(!integer(id)||w&&a.unit_id!==undefined||!w&&(a.book_id!==undefined||a.after_sub_no!==undefined)||!integer(after,0,999999)||!integer(sub,0,9999)||!integer(limit,1,50)||
   a.query!==undefined&&(!txt(a.query,120)))bad("検索条件が不正です。");
 const filter=a.query??"";
 const found=await rows(env.DB,w?`SELECT no,sub_no FROM word_entries WHERE book_id=? AND (no>? OR (no=? AND sub_no>?)) AND
 (?='' OR instr(lower(headword),lower(?))>0 OR instr(meaning,?)>0) ORDER BY no,sub_no LIMIT ?`:
 `SELECT no FROM grammar_questions WHERE unit_id=? AND no>? AND
 (?='' OR instr(lower(question),lower(?))>0 OR instr(answer,?)>0 OR instr(coalesce(explanation,''),?)>0) ORDER BY no LIMIT ?`,
 w?[id,after,after,sub,filter,filter,filter,limit+1]:[id,after,filter,filter,filter,filter,limit+1]);
 const visible=found.slice(0,limit);
 const targets=visible.map(r=>target(w?{kind:a.kind,book_id:id,no:r.no,sub_no:r.sub_no}:{kind:a.kind,unit_id:id,no:r.no}));
 const snapshots=targets.length?await env.DB.batch(targets.map(t=>{const spec=snapshotSpec(t);return query(env.DB,`SELECT (${spec.sql}) AS snapshot`,spec.params);})):[];
 const items=await Promise.all(targets.map(async(t,i)=>{
  const raw=snapshots[i].results[0]?.snapshot??null;
  const parsed=parseState(t,raw);
  return {target:t,revision:await revision(t,raw),...parsed??{value:null}};
 }));
 const last=visible.at(-1);
 return {items,next:found.length>limit?{after_no:last.no,...(w?{after_sub_no:last.sub_no}:{})}:null};
}
async function catalog(env,a){
 if(!keys(a,["kind"])||a.kind!==undefined&&!kinds.includes(a.kind))bad("教材種別が不正です。");
 const out={};
 if(!a.kind||a.kind==="word1"){
  const books=await rows(env.DB,`SELECT b.id,b.name,COUNT(e.id) AS entry_count,MIN(e.no) AS min_no,MAX(e.no) AS max_no FROM word_books b LEFT JOIN word_entries e ON e.book_id=b.id GROUP BY b.id ORDER BY b.sort_order,b.id`);
  const units=await rows(env.DB,"SELECT book_id,section_no,first_no,last_no FROM word_book_sections ORDER BY book_id,section_no");
  out.word1=books.map(b=>({...b,units:units.filter(u=>u.book_id===b.id)}));
 }
 if(!a.kind||a.kind==="grammar1"){
  const books=await rows(env.DB,"SELECT id,name FROM grammar_books ORDER BY sort_order,id");
  const units=await rows(env.DB,"SELECT u.id,u.book_id,u.name,COUNT(q.id) AS question_count FROM grammar_units u LEFT JOIN grammar_questions q ON q.unit_id=u.id GROUP BY u.id ORDER BY u.sort_order,u.id");
  out.grammar1=books.map(b=>({...b,units:units.filter(u=>u.book_id===b.id)}));
 }
 if(!a.kind||a.kind==="word2")out.word2=await rows(env.DB,`SELECT book_key AS series_key, range_no AS test_no,ready FROM fixed_word2_tests
 UNION ALL SELECT 'target-finish',range_no,ready FROM fixed_target_finish_tests
 UNION ALL SELECT 'last-minute-vocab',range_no,ready FROM fixed_last_minute_vocab_tests ORDER BY series_key,test_no`);
 if(!a.kind||a.kind==="grammar2")out.grammar2=await rows(env.DB,"SELECT series_key,series_title,test_no,expected_questions,ready FROM fixed_grammar_tests ORDER BY series_key,test_no");
 if(!a.kind||a.kind==="grammar3")out.grammar3=[...GRAMMAR3_BOOKS].map(([series_key,[title]])=>({series_key,title,availability:"requires_read"}));
 if(!a.kind||a.kind==="reading1")out.reading1=[...READING_SERIES].map(([series_key,r])=>({series_key,title:r.label,availability:"requires_read"}));
 return out;
}
// Resolve only the currently selected private packet or the exact existing legacy
// archive filename. No arbitrary R2 key or caller-supplied filename is accepted.
async function legacyPacket(env,kind,series){
 if(!env.MATERIALS_DB||!env.MATERIALS_BUCKET)return null;
 const folderName=kind==="grammar3"?GRAMMAR3_FOLDER:READING_FOLDER;
 const folders=await rows(env.MATERIALS_DB,"SELECT id FROM material_folders WHERE parent_id IS NULL AND name=? LIMIT 2",[folderName]);
 if(folders.length!==1){if(folders.length)fail(409,"教材データのフォルダが重複しています。");return null;}
 const files=await rows(env.MATERIALS_DB,"SELECT id,name,object_key,size FROM material_files WHERE folder_id=?",[folders[0].id]);
 let file,edition=null;
 if(kind==="grammar3"){
  const candidates=files.filter(f=>f.name===GRAMMAR3_BOOKS.get(series)[1]); if(candidates.length>1)fail(409,"教材ファイルが重複しています。"); file=candidates[0];
 }else ({file,edition}=selectReadingFile(files,series));
 if(!file)return null;
 const max=kind==="grammar3"?GRAMMAR3_LIMIT:READING_MAX_BYTES;
 if(!uuid(file.id)||file.object_key!=="materials/"+file.id||!integer(file.size,1,max))fail(409,"教材ファイルの格納情報を確認できません。");
 const data=await env.MATERIALS_BUCKET.get(file.object_key);
 if(!data||!integer(data.size,1,max)||data.size!==file.size)fail(409,"教材ファイルのサイズを確認できません。");
 return {packet:await data.json(),edition,storage:"legacy_material_file"};
}
async function privatePacket(env,t){
 if(t.kind==="reading1"&&READING_SERIES.get(t.series_key).interpretation)return legacyPacket(env,t.kind,t.series_key);
 if(env.WORKS_PRIVATE_PRINT_PACKETS==="1"){
  const {readPrivatePrintPacket}=await import("./print-private-packets.js");
  const res=await readPrivatePrintPacket(new URL("https://works.lrnr.jp/api/print/private-packets/"+t.kind+"/"+t.series_key),env,(v,h,s)=>Response.json(v,{status:s,headers:h}),{});
  if(res.status===200)return {...await res.json(),storage:"private_packet"};
  if(res.status!==404)fail(503,"非公開教材を取得できません。");
 }
 return legacyPacket(env,t.kind,t.series_key);
}
async function get(env,t){
 if(t.kind==="grammar3"||t.kind==="reading1"){
  const data=await privatePacket(env,t);
  if(!data)fail(404,"教材を確認できません。");
  const units=t.kind==="grammar3"?validateGrammar3(data.packet):validateReadingPacket(t.series_key,data.packet,{requireEdition:data.edition}).rounds;
  const chosen=t.test_no===undefined?null:units.find(u=>t.kind==="grammar3"?u.id===round(t.test_no):u.round===t.test_no);
  if(t.test_no!==undefined&&!chosen)fail(404,"指定の回がありません。");
  return {target:t,edition:data.edition,storage:data.storage,editable:false,units:units.map(u=>({test_no:t.kind==="grammar3"?Number(u.id):u.round,title:u.title??null})),...(chosen?{unit:chosen}:{})};
 }
 if(t.kind==="grammar2"&&t.no===undefined){
  const test=await readTextGrammarTest(env,t.series_key,t.test_no);
  if(test){
   return {target:t,test,edit_target_hint:"Use get_print_item with the exact no of a question for its revision."};
  }
  if(t.series_key==="random-review-basic"){
   const data=await env.MATERIALS_BUCKET?.get("print-grammar2-random-review-basic-v1/Test"+round(t.test_no)+".json");
   if(data&&integer(data.size,1,2*1024*1024))return {target:t,editable:false,storage:"private_fixed_test",test:await data.json()};
  }
  fail(404,"公開済みのテストを確認できません。");
 }
 return getD1(env,t);
}

const PREVIEWS=`CREATE TABLE IF NOT EXISTS mcp_print_management_previews (id TEXT PRIMARY KEY,family TEXT NOT NULL,expires INTEGER NOT NULL,proposal_hash TEXT NOT NULL,payload TEXT NOT NULL)`;
const HISTORY=`CREATE TABLE IF NOT EXISTS mcp_print_management_history (id TEXT PRIMARY KEY,owner TEXT NOT NULL,family TEXT NOT NULL,proposal_hash TEXT NOT NULL,guard INTEGER NOT NULL CHECK(guard=1),payload TEXT NOT NULL,applied_at INTEGER NOT NULL)`;
const EFFECTS=`CREATE TABLE IF NOT EXISTS mcp_print_management_effects (change_id TEXT NOT NULL,ordinal INTEGER NOT NULL,target_json TEXT NOT NULL,before_snapshot TEXT,after_snapshot TEXT,guard INTEGER NOT NULL CHECK(guard=1),PRIMARY KEY(change_id,ordinal))`;
async function ensure(db){await db.batch([db.prepare(PREVIEWS),db.prepare(HISTORY),db.prepare(EFFECTS)]);}
const storage=(t,raw)=>{
 if(raw===null)return null;
 const a=JSON.parse(raw);
 if(t.kind==="word1"||t.kind==="grammar1") return a.at(-1)?.slice(1)??null;
 if(t.kind==="word2")return a;
 return [...a.slice(18,23),a[28]];
};
function wordChanges(old,changes){
 if(!keys(changes,wordFields)||!Object.keys(changes).length)bad("単語Ⅰの項目フィールドを指定してください。");
 const after={example:null,example_meaning:null,...old,...changes};
 if(!["word","idiom"].includes(after.kind)||!txt(after.headword,500)||!txt(after.meaning,3000)||!optional(after.example,3000)||!optional(after.example_meaning,3000))bad("単語・意味・用例を確認してください。");
 return wordFields.map(k=>after[k]);
}
function grammarChanges(old,changes){
 if(!keys(changes,gramFields)||!Object.keys(changes).length)bad("文法Ⅰの項目フィールドを指定してください。");
 const after={choices:null,explanation:null,...old,...changes};
 if(!["choice","order","error","fill"].includes(after.type)||!txt(after.question,12000)||!txt(after.answer,5000)||!optional(after.explanation,12000))bad("設問・正答・解説を確認してください。");
 if(old&&after.type!==old.type)bad("既存の問題形式はこの操作では変更しません。");
 if(after.choices!==null&&(!Array.isArray(after.choices)||after.choices.length<2||after.choices.length>20||!after.choices.every(v=>txt(v,2500))))bad("選択肢・語群が不正です。");
 if(after.type==="choice"&&(!after.choices||!(/^[1-9][0-9]*$/.test(after.answer))||Number(after.answer)>after.choices.length||new Set(after.choices.map(v=>v.trim().normalize("NFKC").toLowerCase())).size!==after.choices.length))bad("異なる選択肢と有効な正答番号を指定してください。");
 // A four-choice item stays four-choice, even when one choice is corrected.
 if(old&&after.type==="choice"&&old.choices?.length!==after.choices?.length)bad("選択肢の数は変更しません。");
 return gramFields.map(k=>k==="choices"&&after[k]!==null?json(after[k]):after[k]);
}
async function desired(env,t,raw,changes){
 const parsed=parseState(t,raw),old=values(parsed);
 if(t.kind==="word1")return wordChanges(old,changes);
 if(t.kind==="grammar1")return grammarChanges(old,changes);
 if(t.kind==="word2"){
  if(!keys(changes,["payload"],["payload"]))bad("単語Ⅱはテスト全体のpayloadを指定してください。");
  const data=changes.payload;
  const valid=t.series_key==="last-minute-vocab"?validLastMinutePayload(data):validWord2Payload(data);
  if(!valid||data.book!==t.series_key||data.range!==round(t.test_no)||
     t.series_key!=="last-minute-vocab"&&data.explanations!==undefined&&!validWord2Explanations(data.explanations))bad("単語Ⅱの教材・範囲・解答構成が一致しません。");
  const payload=json(data),meta=word2Table(t);
  return [payload,1,meta.hasHash?await hash(payload):null];
 }
 const test=await readTextGrammarTest(env,t.series_key,t.test_no);
 const paper=test?.sections.flatMap(s=>s.questions).find(q=>q.no===t.no);
 if(!paper)fail(409,"現在印刷可能な設問を確認できません。");
 const a=JSON.parse(raw),base=storage(t,raw);
 const helperSnapshot=json([a[15],a[4],a[16],a[17],...base]);
 // Same validation as the previously consented Grammar II editor, without
 // invoking its privileged route or manufacturing a different OAuth scope.
 const {applyPatch}=await import("./print-grammar-edits.js");
 const patch=applyPatch(helperSnapshot,changes,paper,t.series_key);
 for(const [i,k] of fixedFields.entries())if(Object.hasOwn(patch,k))base[i]=k==="options"?json(patch[k]):patch[k];
 return base;
}
function publicStored(t,a){
 if(a===null)return null;
 if(t.kind==="word2")return {payload:JSON.parse(a[0])};
 const fs=t.kind==="word1"?wordFields:t.kind==="grammar1"?gramFields:fixedFields;
 return Object.fromEntries(fs.map((k,i)=>[k,["choices","options"].includes(k)&&a[i]!==null?JSON.parse(a[i]):a[i]===null&&k==="options"?[]:a[i]]));
}
const diffFor=(t,before,after)=>({target:t,before:publicStored(t,storage(t,before)),after:publicStored(t,after),operation:storage(t,before)===null?"add":after===null?"restore_addition":"update"});
async function stage(db,family,reason,edits,restore_of=null){
 if(!edits.length)return {changed:0,diff:[],preview_id:null};
 const id=crypto.randomUUID(),expires=Date.now()+TTL;
 const diff=edits.map(e=>diffFor(e.target,e.before,e.after));
 const payload=json({reason,edits,diff,restore_of});
 if(encoder.encode(payload).length>MAX_BYTES*4)bad("差分が大きすぎます。分割してください。");
 const proposal_hash=await hash(payload);
 await ensure(db);
 await db.batch([query(db,"DELETE FROM mcp_print_management_previews WHERE expires<?",[Date.now()-7*24*3600*1000]),
  query(db,"INSERT INTO mcp_print_management_previews VALUES(?,?,?,?,?)",[id,family,expires,proposal_hash,payload])]);
 return {preview_id:id,proposal_hash,expires_at:new Date(expires).toISOString(),changed:edits.length,diff,restore_of};
}
async function preview(env,a,family){
 if(!keys(a,["edits","reason"],["edits","reason"])||!txt(a.reason,500)||!Array.isArray(a.edits)||!integer(a.edits.length,1,MAX_EDITS)||encoder.encode(json(a.edits)).length>MAX_BYTES)bad("最大20件・180KBの対象と変更理由を指定してください。");
 const edits=[],seen=new Set();
 for(const e of a.edits){
  if(!keys(e,["target","expected_revision","operation","changes"],["target","expected_revision","operation","changes"])||!hex(e.expected_revision)||!["update","add"].includes(e.operation))bad("対象・revision・変更種別が不正です。");
  const t=target(e.target,true);
  if(["grammar3","reading1"].includes(t.kind))bad("この教材は非公開ファイルです。D1の原子的編集の対象外です。");
  const key=json(t);if(seen.has(key))bad("対象が重複しています。");seen.add(key);
  const before=await state(env.DB,t),parsed=parseState(t,before),prior=storage(t,before);
  if((t.kind==="word1"||t.kind==="grammar1")&&before===null)fail(404,"追加先の教材がありません。");
  if(t.kind==="word2"&&parsed&&!parsed.ready)fail(409,"非公開版は編集しません。");
  if(await revision(t,before)!==e.expected_revision)fail(409,"取得した版が変更されています。再取得してください。");
  if(e.operation==="add"&&prior!==null||e.operation==="update"&&prior===null)fail(409,"既存項目と追加/修正の指定が一致しません。");
  if(t.kind==="grammar2"&&e.operation==="add")bad("文法Ⅱのテスト構造は変更できません。");
  const after=await desired(env,t,before,e.changes);
  if(json(prior)===json(after))continue;
  edits.push({target:t,before,after});
 }
 return stage(env.DB,family,a.reason,edits);
}
function mutations(db,e){
 const t=e.target,before=e.before,after=e.after,old=before===null?null:JSON.parse(before);
 if(t.kind==="word1"||t.kind==="grammar1"){
  const w=t.kind==="word1",table=w?"word_entries":"grammar_questions",cols=w?wordFields:gramFields, id=old?.at(-1)?.[0];
  if(after===null)return [query(db,`DELETE FROM ${table} WHERE id=?`,[id])]; // Only prepared undo of exact added row.
  if(id!==undefined)return [query(db,`UPDATE ${table} SET ${cols.map(k=>k+"=?").join(",")} WHERE id=?`,[...after,id])];
  const ids=w?["book_id","no","sub_no"]:["unit_id","no"],vals=w?[t.book_id,t.no,t.sub_no]:[t.unit_id,t.no];
  return [query(db,`INSERT INTO ${table} (${[...ids,...cols].join(",")}) VALUES(${[...vals,...after].map(()=>"?").join(",")})`,[...vals,...after])];
 }
 if(t.kind==="word2"){
  const m=word2Table(t), cols=["payload","ready",...(m.hasHash?["source_sha256"]:[])];
  if(after===null)return [query(db,`DELETE FROM ${m.table} WHERE ${m.where}`,m.params)];
  const vals=m.hasHash?after:after.slice(0,2);
  if(before!==null)return [query(db,`UPDATE ${m.table} SET ${cols.map(k=>k+"=?").join(",")} WHERE ${m.where}`,[...vals,...m.params])];
  const ids=m.hasHash?["range_no"]:["book_key","range_no"];
  return [query(db,`INSERT INTO ${m.table}(${[...ids,...cols].join(",")}) VALUES(${[...m.params,...vals].map(()=>"?").join(",")})`,[...m.params,...vals])];
 }
 const id=old[14];
 const statements=[query(db,`UPDATE fixed_grammar_questions SET ${fixedFields.slice(0,5).map(k=>k+"=?").join(",")} WHERE id=?`,[...after.slice(0,5),id])];
 if(after[5]!==old[28]){
  statements.push(after[5]===null?query(db,"DELETE FROM fixed_grammar_question_translations WHERE question_id=?",[id]):
    query(db,`INSERT INTO fixed_grammar_question_translations(question_id,translation) VALUES (?,?) ON CONFLICT(question_id) DO UPDATE SET translation=excluded.translation`,[id,after[5]]));
 }
 return statements;
}
async function receipt(db,id,owner){
 const row=await query(db,"SELECT id,family,proposal_hash,payload,applied_at FROM mcp_print_management_history WHERE id=? AND owner=?",[id,owner]).first();
 if(!row)return null;
 const data=JSON.parse(row.payload);
 return {id:row.id,family:row.family,proposal_hash:row.proposal_hash,applied_at:row.applied_at,reason:data.reason,diff:data.diff,restore_of:data.restore_of};
}
async function apply(env,a,owner,family){
 if(!keys(a,["preview_id","proposal_hash","confirm"],["preview_id","proposal_hash","confirm"])||!uuid(a.preview_id)||!hex(a.proposal_hash)||a.confirm!==true)bad("確認済みID・差分ハッシュ・confirm:trueが必要です。");
 const db=env.DB,id=a.preview_id;
 await ensure(db);
 const readApplied=async()=>{
  const h=await receipt(db,id,owner);
  if(!h)return null;
  if(h.family!==family||h.proposal_hash!==a.proposal_hash)fail(409,"別の接続または差分です。");
  const {family:_,...out}=h;return out;
 };
 const prior=await readApplied();if(prior)return {...prior,replayed:true};
 const p=await query(db,"SELECT payload,expires,proposal_hash FROM mcp_print_management_previews WHERE id=? AND family=?",[id,family]).first();
 if(!p||p.expires<=Date.now()||p.proposal_hash!==a.proposal_hash||await hash(p.payload)!==a.proposal_hash)fail(409,"差分を確認できないか期限切れです。");
 const data=JSON.parse(p.payload),now=Date.now();
 const batch=[query(db,`INSERT INTO mcp_print_management_history VALUES(?,?,?,?,CASE WHEN EXISTS(
  SELECT 1 FROM mcp_print_management_previews WHERE id=? AND family=? AND proposal_hash=? AND expires>? AND payload=?
 ) THEN 1 ELSE 0 END,?,?)`,[id,owner,family,a.proposal_hash,id,family,a.proposal_hash,now,p.payload,p.payload,now])];
 // Each exact snapshot guard participates in the same D1 transaction. A CHECK
 // failure or SQL constraint aborts every item and the history/receipt.
 for(const [ordinal,e] of data.edits.entries()){
  const spec=snapshotSpec(e.target);
  batch.push(query(db,`INSERT INTO mcp_print_management_effects
    VALUES(?,?,?,?,NULL,CASE WHEN (${spec.sql}) IS ? THEN 1 ELSE 0 END)`,[id,ordinal,json(e.target),e.before,...spec.params,e.before]));
  batch.push(...mutations(db,e));
  batch.push(query(db,`UPDATE mcp_print_management_effects SET after_snapshot=(${spec.sql}) WHERE change_id=? AND ordinal=?`,[...spec.params,id,ordinal]));
 }
 try{await db.batch(batch);}catch(err){
  const other=await readApplied();if(other)return {...other,replayed:true};
  fail(409,"全件中止しました。別の修正または保存条件との競合です。最新を再取得してください。");
 }
 const done=await readApplied();if(!done)fail(503,"保存結果を確認できません。再送前に履歴を照合してください。");
 return {...done,replayed:false};
}
async function history(db,a,owner){
 if(!keys(a,["change_id"],["change_id"])||!uuid(a.change_id))bad("変更IDが不正です。");
 await ensure(db);
 const h=await receipt(db,a.change_id,owner);
 if(!h)fail(404,"変更履歴がありません。");
 const effects=await rows(db,"SELECT ordinal,target_json,before_snapshot,after_snapshot FROM mcp_print_management_effects WHERE change_id=? ORDER BY ordinal",[a.change_id]);
 const verification=await Promise.all(effects.map(async r=>{
  const t=target(JSON.parse(r.target_json),true),current=await state(db,t);
  return {target:t,revision:await revision(t,current),matches_applied:current===r.after_snapshot};
 }));
 const {family:_,...out}=h;
 return {...out,verification};
}
async function restore(env,a,owner,family){
 if(!keys(a,["change_id","reason"],["change_id","reason"])||!uuid(a.change_id)||!txt(a.reason,500))bad("復元対象の変更IDと理由が必要です。");
 const db=env.DB;await ensure(db);
 const h=await receipt(db,a.change_id,owner);
 if(!h)fail(404,"変更履歴がありません。");
 const effects=await rows(db,"SELECT ordinal,target_json,before_snapshot,after_snapshot FROM mcp_print_management_effects WHERE change_id=? ORDER BY ordinal",[a.change_id]);
 if(!effects.length||effects.length!==h.diff.length||effects.some((r,i)=>r.ordinal!==i))fail(409,"復元に必要な変更前後の値がありません。");
 const edits=[];
 for(const r of effects){
  const t=target(JSON.parse(r.target_json),true),current=await state(db,t);
  if(current!==r.after_snapshot)fail(409,"変更後に更新されています。復元は全件中止しました。");
  const after=storage(t,r.before_snapshot);
  // A later rollback may be undone using the retained original bytes, but a
  // restore is never reconstructed from a hash or from a missing history row.
  edits.push({target:t,before:current,after});
 }
 return stage(db,family,a.reason,edits,a.change_id);
}
export async function callPrintManagement(env,name,args,auth){
 if(!printManagementTools.some(t=>t.name===name))fail(404,"Unknown print tool");
 authorize(env,auth,name);
 if(!obj(args))bad("引数が不正です。");
 if(name==="list_print_catalog")return catalog(env,args);
 if(name==="search_print_items")return search(env,args);
 if(name==="get_print_item"){
  if(!keys(args,["target"],["target"]))bad("対象を指定してください。");
  return get(env,target(args.target));
 }
 const owner=auth.email,family=await hash(owner+":"+auth.fid);
 if(name==="preview_print_changes")return preview(env,args,family);
 if(name==="apply_print_changes")return apply(env,args,owner,family);
 if(name==="get_print_change_history")return history(env.DB,args,owner);
 if(name==="prepare_print_restore")return restore(env,args,owner,family);
}
