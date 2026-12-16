const BOOK = "文法例文集";
const SCOPE = "print:grammar1-import";
const TTL = 15 * 60 * 1000;
const enc = new TextEncoder();
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const exact = (obj, keys) => obj && typeof obj === "object" && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k));
const integer = (x,a,b) => Number.isInteger(x) && x>=a && x<=b;
const clean = (x,n) => typeof x === "string" && x.length<=n && x.trim()===x && x.length && !/[\x00-\x1f<>]/u.test(x);
const digest = async x => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(x))), b=>b.toString(16).padStart(2,"0")).join("");
const validId = x => typeof x==="string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const intSpec = (min,max)=>({type:"integer",minimum:min,maximum:max});
const strSpec = max=>({type:"string",minLength:1,maxLength:max});
const objSpec = properties=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
const qSpec = objSpec({no:intSpec(1,999),question:strSpec(1000),choices:{type:"array",items:strSpec(180),minItems:4,maxItems:4,uniqueItems:true},answer:intSpec(1,4),translation:strSpec(1500),explanation:strSpec(1500)});
const tool = (name,description,props,write=false)=>({name,description,inputSchema:objSpec(props),annotations:{readOnlyHint:!write, destructiveHint:false, idempotentHint:true,openWorldHint:false}});
export const grammar1ImportTools = [
  tool("get_print_grammar1_catalog","文法Ⅰ「文法例文集」だけの章番号・題名・登録数と照合ハッシュを取得。",{}),
  tool("preview_print_grammar1_import","文法例文集への新しい章の追加を事前確認。既存章の上書き不可。合計100問まで。15分有効。問題には（　）を1個入力。",{
    chapters:{type:"array",minItems:1,maxItems:10,items:objSpec({chapter:intSpec(1,999),title:strSpec(100),questions:{type:"array",minItems:1,maxItems:100,items:qSpec}})}
  }),
  tool("apply_print_grammar1_import","確認済みの差分IDだけを一括登録し、登録後のカタログと照合ハッシュを取得。完全一致の再登録や同じ差分IDの再送は二重登録しない。",{
    preview_id:{type:"string",format:"uuid"},confirm:{type:"boolean",const:true}
  },true),
];

const PREVIEW_SQL = `CREATE TABLE IF NOT EXISTS mcp_print_grammar1_import_preview(
  id TEXT PRIMARY KEY, family_hash TEXT NOT NULL, expires INTEGER NOT NULL, snapshot TEXT NOT NULL, payload TEXT NOT NULL
)`;
const AUDIT_SQL = `CREATE TABLE IF NOT EXISTS mcp_print_grammar1_import_audit(
  id TEXT PRIMARY KEY, family_hash TEXT NOT NULL, guard INTEGER NOT NULL CHECK(guard=1),
  result_json TEXT NOT NULL, payload_hash TEXT NOT NULL, applied_at INTEGER NOT NULL
)`;

// The byte-for-byte snapshot includes row IDs and all user-visible fields. The
// identical query runs inside the D1 batch to catch edits made after preview.
const SNAPSHOT = `SELECT coalesce(json_group_array(json(b)), '[]') FROM (
  SELECT json_array(b.id,b.sort_order,json((
    SELECT coalesce(json_group_array(json(u)), '[]') FROM (
      SELECT json_array(u.id,u.sort_order,u.name,json((
        SELECT coalesce(json_group_array(json(q)), '[]') FROM (
          SELECT json_array(q.id,q.no,q.type,q.question,q.choices,q.answer,q.explanation) AS q
          FROM grammar_questions q WHERE q.unit_id=u.id ORDER BY q.no,q.id
        )
      ))) AS u FROM grammar_units u WHERE u.book_id=b.id ORDER BY u.sort_order,u.id
    )
  ))) AS b FROM grammar_books b WHERE b.name='文法例文集' ORDER BY b.id
)`;
const bound = (db,sql,...params)=>params.length ? db.prepare(sql).bind(...params) : db.prepare(sql);
async function ensure(db) {
  await db.batch([bound(db,PREVIEW_SQL),bound(db,AUDIT_SQL)]);
}
async function snapshot(db) {
  return (await bound(db,`SELECT (${SNAPSHOT}) AS snapshot`).first()).snapshot;
}
function current(raw) {
  const books=JSON.parse(raw);
  if (books.length!==1) fail(409,"対象の既存教材「文法例文集」を一意に確認できません。");
  return {id:books[0][0],chapters:books[0][2]};
}
const publicCatalog = async raw=>{
  const {id,chapters}=current(raw);
  return {book:BOOK,book_id:id,chapters:await Promise.all(chapters.map(async ([id,chapter,name,qs])=>({
    id,chapter,name,count:qs.length,content_hash:await digest(JSON.stringify(qs.map(q=>q.slice(1))))
  }))),catalog_hash:await digest(raw)};
};
function normalize(args) {
  if (!exact(args,["chapters"]) || !Array.isArray(args.chapters) || !integer(args.chapters.length,1,10))
    fail(400,"章を1〜10件指定してください。");
  let count=0;
  const chapters=args.chapters.map(c=>{
    if (!exact(c,["chapter","title","questions"]) || !integer(c.chapter,1,999) || !clean(c.title,100) ||
        /^第[0-9０-９]+章/.test(c.title) || !Array.isArray(c.questions) || !integer(c.questions.length,1,100) ||
        (count+=c.questions.length)>100) fail(400,"章番号・題名・問題数を確認してください（合計100問まで）。");
    const qs=c.questions.map(q=>{
      if (!exact(q,["no","question","choices","answer","translation","explanation"]) || !integer(q.no,1,999) ||
        !clean(q.question,1000) || (q.question.match(/（　）/gu)||[]).length!==1 ||
        !Array.isArray(q.choices) || q.choices.length!==4 || !q.choices.every(x=>clean(x,180)) ||
        new Set(q.choices.map(x=>x.normalize("NFKC").toLowerCase())).size!==4 ||
        !integer(q.answer,1,4) || !clean(q.translation,1500) || !clean(q.explanation,1500))
        fail(400,"問題番号・空所1個・異なる4択・正答・和訳・解説を確認してください。");
      return [q.no,"choice",q.question,JSON.stringify(q.choices),String(q.answer),`「${q.translation}」 ${q.explanation}`];
    }).sort((a,b)=>a[0]-b[0]);
    if (new Set(qs.map(q=>q[0])).size!==qs.length) fail(400,"同じ章に重複した問題番号があります。");
    return {chapter:c.chapter,name:`第${c.chapter}章 ${c.title}`,qs};
  }).sort((a,b)=>a.chapter-b.chapter);
  if (new Set(chapters.map(c=>c.chapter)).size!==chapters.length ||
    new Set(chapters.map(c=>c.name.split(" ").slice(1).join(" ").normalize("NFKC"))).size!==chapters.length ||
    enc.encode(JSON.stringify(chapters)).length>90_000) fail(400,"章番号・題名の重複、または90KBを超えています。");
  return chapters;
}
function compare(raw, chapters) {
  const existing=current(raw).chapters;
  return chapters.map(c=>{
    const title = s=>s.replace(/^第\s*[0-9０-９]+\s*章\s*/u,"").normalize("NFKC").trim();
    const same=existing.filter(([,order,name])=>order===c.chapter || title(name)===title(c.name) || Number(name.match(/^第\s*([0-9０-９]+)\s*章/u)?.[1]?.normalize("NFKC"))===c.chapter);
    if(!same.length) return {...c,action:"insert"};
    if(same.length===1 && same[0][1]===c.chapter && same[0][2]===c.name &&
       JSON.stringify(same[0][3].map(q=>q.slice(1)))===JSON.stringify(c.qs)) return {...c,action:"unchanged"};
    fail(409,`第${c.chapter}章と競合する登録があります。既存データは変更しません。`);
  });
}
async function preview(db, family, args) {
  const changes=normalize(args);
  const raw=await snapshot(db);
  const tasks=compare(raw,changes);
  const id=crypto.randomUUID(),expires=Date.now()+TTL;
  await db.batch([
    bound(db,"DELETE FROM mcp_print_grammar1_import_preview WHERE expires<=?",Date.now()),
    bound(db,"INSERT INTO mcp_print_grammar1_import_preview VALUES(?,?,?,?,?)",id,family,expires,raw,JSON.stringify(changes))
  ]);
  return {book:BOOK,preview_id:id,expires_at:new Date(expires).toISOString(),chapters:await summarize(tasks)};
}
const summarize = tasks=>Promise.all(tasks.map(async ({chapter,name,qs,action})=>({chapter,name,count:qs.length,action,content_hash:await digest(JSON.stringify(qs))})));
async function apply(db, family, args) {
  if (!exact(args,["preview_id","confirm"]) || !validId(args.preview_id) || args.confirm!==true) fail(400,"プレビューIDと confirm:true が必要です。");
  const id=args.preview_id;
  const existing=()=>bound(db,"SELECT result_json FROM mcp_print_grammar1_import_audit WHERE id=? AND family_hash=?",id,family).first();
  const previous=await existing();
  const result=async (receipt,replayed)=>({...JSON.parse(receipt.result_json),replayed,catalog:await publicCatalog(await snapshot(db))});
  if(previous) return result(previous,true);
  const p=await bound(db,"SELECT snapshot,payload,expires FROM mcp_print_grammar1_import_preview WHERE id=? AND family_hash=?",id,family).first();
  if(!p || p.expires<=Date.now()) {
    const concurrent=await existing();
    if(concurrent) return result(concurrent,true);
    fail(404,"この接続で利用できるプレビューがありません。");
  }
  const tasks=compare(p.snapshot,JSON.parse(p.payload));
  const bookId=current(p.snapshot).id;
  const receipt={result_json:JSON.stringify({book:BOOK,import_id:id,chapters:await summarize(tasks)})};
  const h=await digest(p.payload), now=Date.now();
  const batch=[bound(db,`INSERT INTO mcp_print_grammar1_import_audit(id,family_hash,guard,result_json,payload_hash,applied_at)
    SELECT ?,?,CASE WHEN (${SNAPSHOT})=? AND EXISTS(
      SELECT 1 FROM mcp_print_grammar1_import_preview WHERE id=? AND family_hash=? AND expires>?
    ) THEN 1 ELSE 0 END,?,?,?`,id,family,p.snapshot,id,family,now,receipt.result_json,h,now)];
  for(const c of tasks.filter(c=>c.action==="insert")){
    batch.push(bound(db,"INSERT INTO grammar_units(book_id,name,sort_order) VALUES(?,?,?)",bookId,c.name,c.chapter));
    batch.push(bound(db,`INSERT INTO grammar_questions(unit_id,no,type,question,choices,answer,explanation)
      SELECT u.id,json_extract(j.value,'$[0]'),'choice',json_extract(j.value,'$[2]'),json_extract(j.value,'$[3]'),json_extract(j.value,'$[4]'),json_extract(j.value,'$[5]')
      FROM grammar_units u JOIN json_each(?) j WHERE u.book_id=? AND u.sort_order=? AND u.name=?`,
      JSON.stringify(c.qs),bookId,c.chapter,c.name));
  }
  batch.push(bound(db,"DELETE FROM mcp_print_grammar1_import_preview WHERE id=? AND family_hash=?",id,family));
  try {await db.batch(batch);}
  catch(e){
    const concurrent=await existing();
    if(concurrent) return result(concurrent,true);
    if(await snapshot(db)!==p.snapshot || Date.now()>=p.expires) fail(409,"プレビュー後に登録内容が変わったか、有効期限が切れました。登録前からやり直してください。");
    fail(500,"登録を完了できませんでした。同じプレビューIDで照合してください。");
  }
  return result(receipt,false);
}
export async function callGrammar1Import(env,name,args,auth){
  if(env.PRINT_GRAMMAR1_IMPORT_ENABLED!=="true" || auth?.scope!==SCOPE || !auth.fid || !env.ALLOWED_EMAIL || auth.email!==env.ALLOWED_EMAIL)
    fail(403,"文法Ⅰの登録には専用の接続許可が必要です。");
  if(name==="get_print_grammar1_catalog"){
    if(!exact(args,[])) fail(400,"引数は指定しません。");
    return publicCatalog(await snapshot(env.DB));
  }
  if(name!=="preview_print_grammar1_import" && name!=="apply_print_grammar1_import") fail(404,"Unknown tool");
  const family=await digest(auth.email+":"+auth.fid);
  await ensure(env.DB);
  return name==="preview_print_grammar1_import" ? preview(env.DB,family,args) : apply(env.DB,family,args);
}
