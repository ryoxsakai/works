import {PRIVATE_MED_SCHOOLS,goalCategories} from "../../shared/student-planning-catalog.js";

const READ="students:read", MANAGE="students:manage", TTL=15*60*1000;
const fail=(statusCode,message)=>{throw Object.assign(new Error(message),{status:statusCode});};
const obj=v=>v&&typeof v==="object"&&!Array.isArray(v);
const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
const id=v=>Number.isSafeInteger(v)&&v>0;
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const enc=new TextEncoder();
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s))),b=>b.toString(16).padStart(2,"0")).join("");}
function checkKeys(args,allowed,required=[]){if(!obj(args)||Object.keys(args).some(k=>!allowed.includes(k))||required.some(k=>!own(args,k)))fail(400,"Invalid argument fields.");}
function boundedText(s,max,allowEmpty=false){if(typeof s!=="string"||s.length>max||s.includes("\0")||(!allowEmpty&&!s.trim()))fail(400,"Invalid text.");return s;}
function profileKey(s){boundedText(s,200);if(s!==s.trim())fail(400,"Use the exact profile key returned by search.");return s;}
function token(s){if(typeof s!=="string"||!/^[a-f0-9]{64}$/.test(s))fail(400,"Invalid revision.");return s;}
function uid(s){if(typeof s!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s))fail(400,"Invalid history or preview ID.");return s;}
function authorize(env,auth,write=false){
  if(env.WORKS_STUDENT_MANAGEMENT_ENABLED!=="true"||!auth?.fid||!(auth.scope===MANAGE||(!write&&auth.scope===READ))
    ||typeof auth.email!=="string"||auth.email.toLowerCase()!==String(env.ALLOWED_EMAIL||"").toLowerCase())
    fail(403,"Fresh owner students:read or students:manage grant required.");
}

// The current Tutor UI stores these resources under an exact shared name key,
// not the historical students.id. Use only existing keys from these tables or
// the registered student's calendar tag. Never infer a person from a nickname.
const canonicalStudentKey="trim(CASE WHEN coalesce(calendar_tag,'')<>'' THEN calendar_tag ELSE name END)";
const knownKeysSQL=`SELECT ${canonicalStudentKey} AS profile_key FROM students
  UNION SELECT name FROM student_prefs UNION SELECT name FROM goals
  UNION SELECT name FROM candidate_schools UNION SELECT name FROM student_materials`;
const identityRows=`SELECT id,name,calendar_tag,${canonicalStudentKey} AS profile_key FROM students
  WHERE ${canonicalStudentKey}=?1 OR trim(name)=?1 ORDER BY id LIMIT 101`;
const goalsRows="SELECT id,category,text,completed,sort_order,created_at FROM goals WHERE name=?1 ORDER BY id LIMIT 501";
const schoolsRows="SELECT id,school_name,school_type,rank,created_at FROM candidate_schools WHERE name=?1 ORDER BY id LIMIT 501";
const materialsRows=`SELECT sm.id AS link_id,sm.material_id,sm.sort_order,m.name AS material_name,
  c.id AS chapter_id,c.name AS chapter_name,c.sort_order AS chapter_order,
  p.completed,p.updated_at,CASE WHEN p.name IS NULL THEN 0 ELSE 1 END AS progress_exists
  FROM student_materials sm LEFT JOIN materials m ON m.id=sm.material_id
  LEFT JOIN material_chapters c ON c.material_id=sm.material_id
  LEFT JOIN chapter_progress p ON p.chapter_id=c.id AND p.name=sm.name
  WHERE sm.name=?1 ORDER BY sm.id,c.id LIMIT 3001`;
const jsonRows=(sql,fields)=>`json(coalesce((SELECT json_group_array(json_object(${fields.map(k=>"'"+k+"',"+k).join(",")})) FROM (${sql})),'[]'))`;
const prefSQL="(SELECT json_object('print_name',print_name,'memo',memo,'updated_at',updated_at) FROM student_prefs WHERE name=?1)";
const fields={identity:["id","name","calendar_tag","profile_key"],goals:["id","category","text","completed","sort_order","created_at"],
  schools:["id","school_name","school_type","rank","created_at"],materials:["link_id","material_id","sort_order","material_name","chapter_id","chapter_name","chapter_order","completed","updated_at","progress_exists"]};
const snapshotSQL=`SELECT json_object('identity',${jsonRows(identityRows,fields.identity)},
  'preference',json(${prefSQL}),'goals',${jsonRows(goalsRows,fields.goals)},'schools',${jsonRows(schoolsRows,fields.schools)},
  'materials',${jsonRows(materialsRows,fields.materials)}) AS snapshot`;
async function snapshot(env,key){
  const row=await env.DB.prepare(snapshotSQL).bind(key).first();
  if(!row?.snapshot)fail(503,"Could not read student profile.");
  const data=JSON.parse(row.snapshot);
  if(data.identity.length>100||data.goals.length>500||data.schools.length>500||data.materials.length>3000)fail(413,"Profile exceeds the safe read limit.");
  const canonical=data.identity.filter(r=>r.profile_key===key);
  const aliases=data.identity.filter(r=>r.profile_key!==key);
  if(!canonical.length&&!data.preference&&!data.goals.length&&!data.schools.length&&!data.materials.length)
    fail(404,"No exact stored profile key found.");
  const identity=data.identity.map(r=>({student_id:r.id,display_name:r.name,calendar_tag:r.calendar_tag,profile_key:r.profile_key}));
  // A display-name alias to a different primary key is unsafe to edit. Multiple
  // students registered on the same name key cannot be separated by this schema.
  const ambiguous=canonical.length>1||aliases.length>0;
  return {key,raw:row.snapshot,data,identity,ambiguous,revision:await hash(row.snapshot)};
}

const schema=[
 `CREATE TABLE IF NOT EXISTS mcp_student_management_previews (
   id TEXT PRIMARY KEY,family_hash TEXT NOT NULL,profile_key TEXT NOT NULL,expires INTEGER NOT NULL,
   proposal_hash TEXT NOT NULL,payload TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS mcp_student_management_changes (
   id TEXT PRIMARY KEY,family_hash TEXT NOT NULL,profile_key TEXT NOT NULL,
   proposal_hash TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('update','restore')),
   restore_of TEXT,guard INTEGER NOT NULL CHECK(guard=1),before_revision TEXT NOT NULL,
   diff_json TEXT NOT NULL,created_at TEXT DEFAULT (datetime('now')))`,
 `CREATE INDEX IF NOT EXISTS idx_mcp_student_management_history ON mcp_student_management_changes(profile_key,created_at DESC,id)`
];
async function ensure(env){await env.DB.batch(schema.map(s=>env.DB.prepare(s)));}
async function listProfiles(env,args){
  checkKeys(args,["query","cursor","limit"]);
  const limit=args.limit??30;if(!integer(limit,1,50))fail(400,"limit must be 1–50.");
  const query=args.query===undefined?"":boundedText(args.query,100,true),cursor=args.cursor===undefined?"":profileKey(args.cursor);
  // literal substring rather than wildcards; no fuzzy identity matching.
  const rows=(await env.DB.prepare(`SELECT profile_key FROM (${knownKeysSQL}) WHERE profile_key<>'' AND length(profile_key)<=200
    AND trim(profile_key)=profile_key AND profile_key COLLATE BINARY > ? AND instr(profile_key,?)>0
    ORDER BY profile_key COLLATE BINARY LIMIT ?`).bind(cursor,query,limit+1).all()).results;
  // SQLite instr(x,'')=1. Names are not inferred from unregistered calendar events.
  const profiles=rows.slice(0,limit).map(r=>({profile_key:r.profile_key,identity_kind:"shared_name_key"}));
  return {profiles,next_cursor:rows.length>limit?profiles.at(-1).profile_key:null,
    notice:"Only registered student tags or stored planning keys. Choose the exact key; identical names can share the Tutor profile."};
}
function groupedMaterials(data){
  const map=new Map();
  for(const r of data.materials){
    if(!map.has(r.link_id))map.set(r.link_id,{link_id:r.link_id,material_id:r.material_id,material_name:r.material_name,sort_order:r.sort_order,chapters:[]});
    if(r.chapter_id!==null)map.get(r.link_id).chapters.push({chapter_id:r.chapter_id,chapter_name:r.chapter_name,sort_order:r.chapter_order,completed:r.completed===1,progress_exists:r.progress_exists===1,updated_at:r.updated_at});
  }
  return Array.from(map.values()).sort((a,b)=>(a.sort_order??0)-(b.sort_order??0)||a.link_id-b.link_id).map(a=>({...a,chapters:a.chapters.sort((x,y)=>(x.sort_order??0)-(y.sort_order??0)||x.chapter_id-y.chapter_id)}));
}
async function getProfile(env,args){
  checkKeys(args,["profile_key","student_id"],["profile_key"]);
  const s=await snapshot(env,profileKey(args.profile_key));
  validateStudentId(s,args.student_id,false);
  return {profile_key:s.key,identity_kind:"shared_name_key",registered_students:s.identity,ambiguous:s.ambiguous,
    revision:s.revision,lesson_approach:s.data.preference?.memo??null,print_name:s.data.preference?.print_name??null,
    preference_exists:!!s.data.preference,goals:s.data.goals.map(g=>({...g,completed:g.completed===1})),
    candidate_schools:s.data.schools,materials:groupedMaterials(s.data),
    notice:"授業方針 uses student_prefs.memo, not current lesson/student memo. All planning keys are shared across matching Tutor profiles."};
}
function validateStudentId(s,studentId,write){
  const matching=s.identity.filter(r=>r.profile_key===s.key);
  if(studentId!==undefined&&studentId!==null&&(!id(studentId)||!matching.some(r=>r.student_id===studentId)))fail(409,"Student ID does not match this exact profile key.");
  if(write&&s.ambiguous)fail(409,"Ambiguous registered student identity. Edit stopped.");
  // If a registered ID exists, the caller must include it explicitly on writes.
  if(write&&matching.length===1&&studentId!==matching[0].student_id)fail(409,"Use the registered student_id from the exact profile read.");
}
function select(arr,selectedId,field="id"){if(!id(selectedId))fail(400,"Positive row ID required.");const matches=arr.filter(x=>x[field]===selectedId);if(matches.length!==1)fail(409,"The exact selected row is not uniquely assigned to this profile.");return matches[0];}
function nextProgress(row,completed,now){return {...row,completed:completed?1:0,progress_exists:1,updated_at:now};}
async function validatePatch(env,s,changes){
  if(!Array.isArray(changes)||!integer(changes.length,1,12))fail(400,"Select 1–12 changes.");
  const diff=[],targets=new Set(),now=new Date().toISOString(),allocations=new Map();
  async function allocate(table){
    if(!allocations.has(table)){
      const row=await env.DB.prepare(`SELECT max(COALESCE((SELECT seq FROM sqlite_sequence WHERE name=?),0),COALESCE((SELECT MAX(id) FROM ${table}),0)) AS last_id`).bind(table).first();
      if(!integer(row?.last_id,0,Number.MAX_SAFE_INTEGER-13))fail(503,"Could not reserve a new row ID.");
      allocations.set(table,row.last_id);
    }
    const next=allocations.get(table)+1;allocations.set(table,next);return next;
  }
  const add=(kind,target,before,after)=>{const k=kind+":"+String(target);if(targets.has(k))fail(400,"Duplicate edit target.");targets.add(k);if(!equal(before,after))diff.push({kind,target,before,after});};
  for(const c of changes){
    if(!obj(c)||typeof c.kind!=="string")fail(400,"Missing edit kind.");
    if(c.kind==="lesson_approach"){
      checkKeys(c,["kind","text"],["text"]);
      if(c.text!==null)boundedText(c.text,20000,true);
      const value=c.text===null||!c.text.trim()?null:c.text;
      const prev=s.data.preference??{print_name:null,memo:null,updated_at:null};
      if(prev.memo!==value)add("lesson_approach",null,s.data.preference,{...prev,memo:value,updated_at:now});
      else add("lesson_approach",null,s.data.preference,s.data.preference);
    }else if(c.kind==="goal"){
      checkKeys(c,["kind","goal_id","text","completed"],["goal_id"]);
      if(!own(c,"text")&&!own(c,"completed"))fail(400,"Goal text or completion required.");
      const before=select(s.data.goals,c.goal_id),after={...before};
      if(own(c,"text"))after.text=boundedText(c.text,8000).trim();
      if(own(c,"completed")){if(typeof c.completed!=="boolean")fail(400,"completed must be boolean.");after.completed=c.completed?1:0;}
      add("goal",c.goal_id,before,after);
    }else if(c.kind==="add_goal"){
      checkKeys(c,["kind","category","text"],["category","text"]);
      if(!goalCategories.includes(c.category))fail(400,"Goal category must be short, mid, or long.");
      const text=boundedText(c.text,8000).trim();
      const existing=[...s.data.goals,...diff.filter(d=>d.kind==="add_goal").map(d=>d.after)].filter(r=>r.category===c.category);
      if(existing.some(r=>r.text.trim()===text))fail(409,"An identical goal is already registered in this category.");
      const newId=await allocate("goals"),sort=Math.max(-1,...existing.map(r=>Number(r.sort_order)||0))+1;
      add("add_goal",newId,null,{id:newId,category:c.category,text,completed:0,sort_order:sort,created_at:now});
    }else if(c.kind==="add_school"){
      checkKeys(c,["kind","school_name","school_type"],["school_name","school_type"]);
      const school=boundedText(c.school_name,200).trim();
      if(!["private","national"].includes(c.school_type)||c.school_type==="private"&&!PRIVATE_MED_SCHOOLS.includes(school))fail(400,"Use a private school from the original catalog or an explicit national/public school name.");
      const existing=[...s.data.schools,...diff.filter(d=>d.kind==="add_school").map(d=>d.after)];
      if(existing.some(r=>r.school_name===school&&r.school_type===c.school_type))fail(409,"This school is already registered.");
      const newId=await allocate("candidate_schools");
      add("add_school",newId,null,{id:newId,school_name:school,school_type:c.school_type,rank:null,created_at:now});
    }else if(c.kind==="school_rank"){
      checkKeys(c,["kind","school_id","rank"],["school_id","rank"]);
      if(c.rank!==null&&!integer(c.rank,1,3))fail(400,"rank must be null or 1–3.");
      const before=select(s.data.schools,c.school_id),after={...before,rank:c.rank};
      add("school_rank",c.school_id,before,after);
    }else if(c.kind==="chapter_completed"){
      checkKeys(c,["kind","link_id","material_id","chapter_id","completed"],["link_id","material_id","chapter_id","completed"]);
      if(!id(c.link_id)||!id(c.material_id)||typeof c.completed!=="boolean")fail(400,"Exact material link and completion required.");
      const before=select(s.data.materials,c.chapter_id,"chapter_id");
      if(before.link_id!==c.link_id||before.material_id!==c.material_id||!before.material_name)fail(409,"Material link changed.");
      if(Boolean(before.completed)!==c.completed)add("chapter_completed",c.chapter_id,before,nextProgress(before,c.completed,now));
      else add("chapter_completed",c.chapter_id,before,before);
    }else fail(400,"Unsupported edit kind.");
  }
  validateRanks(s,diff);
  return diff;
}
function validateRanks(s,diff){
  if(!diff.some(d=>d.kind==="school_rank"))return;
  const ranks=s.data.schools.map(row=>diff.find(d=>d.kind==="school_rank"&&d.target===row.id)?.after??row).filter(row=>row.rank!==null);
  if(ranks.some(r=>!integer(r.rank,1,3))||new Set(ranks.map(r=>r.rank)).size!==ranks.length)fail(409,"Conflicting school ranks. Explicitly include all rank changes in one preview.");
}
async function stage(env,s,args,auth,diff,restoreOf=null){
  if(!diff.length)return {profile_key:s.key,changed:0,diff:[],preview_id:null};
  const data={profile_key:s.key,student_id:args.student_id??null,raw:s.raw,revision:s.revision,diff,restore_of:restoreOf};
  const raw=JSON.stringify(data);
  if(enc.encode(raw).byteLength>256*1024)fail(413,"Profile diff is too large.");
  const previewId=crypto.randomUUID(),proposalHash=await hash(raw),expires=Date.now()+TTL;
  await ensure(env);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM mcp_student_management_previews WHERE expires < ?").bind(Date.now()-7*86400_000),
    env.DB.prepare("INSERT INTO mcp_student_management_previews(id,family_hash,profile_key,expires,proposal_hash,payload) VALUES(?,?,?,?,?,?)").bind(previewId,await hash(auth.fid),s.key,expires,proposalHash,raw)
  ]);
  return {profile_key:s.key,preview_id:previewId,proposal_hash:proposalHash,expires_at:new Date(expires).toISOString(),changed:diff.length,diff};
}
function verifySelection(s,args){
  validateStudentId(s,args.student_id,true);
  if(args.shared_name_acknowledged!==true)fail(400,"Explicit shared_name_acknowledged:true required.");
  if(token(args.revision)!==s.revision)fail(409,"Profile has changed. Read it again.");
}
async function preview(env,args,auth){
  checkKeys(args,["profile_key","student_id","revision","shared_name_acknowledged","changes"],["profile_key","revision","shared_name_acknowledged","changes"]);
  const s=await snapshot(env,profileKey(args.profile_key));verifySelection(s,args);
  return stage(env,s,args,auth,await validatePatch(env,s,args.changes));
}
async function receipt(env,key,changeId){
  const row=await env.DB.prepare("SELECT id,profile_key,proposal_hash,action,restore_of,before_revision,diff_json,created_at FROM mcp_student_management_changes WHERE id=? AND profile_key=?").bind(changeId,key).first();
  if(!row)return null;const {diff_json,...meta}=row;return {...meta,diff:JSON.parse(diff_json)};
}
function applyStatements(env,key,diff,receiptId){
  const statements=[],bind=(sql,...values)=>env.DB.prepare(sql).bind(...values);
  for(const d of diff){
    const row=d.after;
    if(d.kind==="lesson_approach"){
      statements.push(bind(`INSERT INTO student_prefs(name,print_name,memo,updated_at) VALUES (?,?,?,?)
        ON CONFLICT(name) DO UPDATE SET memo=excluded.memo,updated_at=excluded.updated_at`,key,row.print_name,row.memo,row.updated_at));
    }else if(d.kind==="goal")statements.push(bind("UPDATE goals SET text=?,completed=? WHERE name=? AND id=?",row.text,row.completed,key,d.target));
    else if(d.kind==="school_rank")statements.push(bind("UPDATE candidate_schools SET rank=? WHERE name=? AND id=?",row.rank,key,d.target));
    else if(d.kind==="add_goal"||d.kind==="add_school"){
      // Previewed explicit IDs may not be re-used after any later insert/delete.
      // If another writer claimed this sequence position, abort the complete
      // transaction rather than shifting the reviewed row identity.
      const table=d.kind==="add_goal"?"goals":"candidate_schools";
      const sequenceGuard="COALESCE((SELECT seq FROM sqlite_sequence WHERE name=?),0) < ?";
      if(d.kind==="add_goal")statements.push(bind(`INSERT INTO goals(id,name,category,text,completed,sort_order,created_at) SELECT ?,?,?,?,?,?,? WHERE ${sequenceGuard}`,row.id,key,row.category,row.text,row.completed,row.sort_order,row.created_at,table,row.id));
      else statements.push(bind(`INSERT INTO candidate_schools(id,name,school_name,school_type,rank,created_at) SELECT ?,?,?,?,?,? WHERE ${sequenceGuard}`,row.id,key,row.school_name,row.school_type,row.rank,row.created_at,table,row.id));
      statements.push(bind("UPDATE mcp_student_management_changes SET guard=CASE WHEN changes()=1 THEN 1 ELSE 0 END WHERE id=?",receiptId));
    }
    else if(d.kind==="chapter_completed")statements.push(bind(`INSERT INTO chapter_progress(name,chapter_id,completed,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(name,chapter_id) DO UPDATE SET completed=excluded.completed,updated_at=excluded.updated_at`,key,d.target,row.completed,row.updated_at));
    else fail(400,"Unsupported stored edit kind.");
  }
  return statements;
}
async function apply(env,args,auth){
  checkKeys(args,["profile_key","preview_id","proposal_hash","confirm"],["profile_key","preview_id","proposal_hash","confirm"]);
  const key=profileKey(args.profile_key),previewId=uid(args.preview_id),proposalHash=token(args.proposal_hash);
  if(args.confirm!==true)fail(400,"Review the diff and explicitly set confirm:true.");
  await ensure(env);
  const familyHash=await hash(auth.fid);
  const st=await env.DB.prepare("SELECT * FROM mcp_student_management_previews WHERE id=? AND family_hash=? AND profile_key=?").bind(previewId,familyHash,key).first();
  if(!st||st.proposal_hash!==proposalHash||await hash(st.payload)!==proposalHash)fail(404,"No matching preview in this connection.");
  const prior=await receipt(env,key,previewId);
  if(prior)return {...prior,already_applied:true,notice:"Read current profile before further edits; later changes may exist."};
  if(st.expires<=Date.now())fail(409,"Preview expired.");
  const p=JSON.parse(st.payload);
  const restoreGuard=` AND (?9 IS NULL OR NOT EXISTS(SELECT 1 FROM mcp_student_management_changes h
    JOIN json_each(h.diff_json) old JOIN json_each(?12) proposed
    WHERE h.profile_key=?9 AND h.restore_of=?10 AND json_extract(old.value,'$.restore_index')=json_extract(proposed.value,'$.restore_index')))`;
  // Equality guard and all writes are one D1 transaction. History insertion
  // CHECK(guard=1) aborts all statements on stale snapshot or previously restored revision.
  const guard=env.DB.prepare(`INSERT INTO mcp_student_management_changes
    (id,family_hash,profile_key,proposal_hash,action,restore_of,guard,before_revision,diff_json)
    SELECT ?2,?3,?1,?4,?5,?6,CASE WHEN ((${snapshotSQL.replace(" AS snapshot","")}) IS ?7)
    AND EXISTS(SELECT 1 FROM mcp_student_management_previews WHERE id=?2 AND family_hash=?3 AND expires>?8)${restoreGuard} THEN 1 ELSE 0 END,?11,?12`);
  // Explicit numeric placeholders preserve ?1 from the scoped snapshot query.
  try {
    await env.DB.batch([guard.bind(key,previewId,familyHash,proposalHash,p.restore_of?"restore":"update",p.restore_of,p.raw,Date.now(),p.restore_of?key:null,p.restore_of??null,p.revision,JSON.stringify(p.diff)),...applyStatements(env,key,p.diff,previewId)]);
  }catch{
    const committed=await receipt(env,key,previewId);if(committed)return {...committed,already_applied:true};
    fail(409,"Nothing saved: the profile or preview changed. Read current values.");
  }
  const saved=await receipt(env,key,previewId);
  if(!saved)fail(503,"Change receipt unavailable. Read history before retrying.");
  return {...saved,already_applied:false};
}
async function listHistory(env,args){
  checkKeys(args,["profile_key","limit","before_id"],["profile_key"]);
  const key=profileKey(args.profile_key),limit=args.limit??20;if(!integer(limit,1,50))fail(400,"Invalid limit.");
  await snapshot(env,key);
  // Catalog/history clients are read-only even when no change has ever been
  // made. Do not lazily create the audit schema from a read grant.
  if(!await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mcp_student_management_changes'").first()){
    if(args.before_id!==undefined)fail(404,"Unknown history cursor.");
    return {profile_key:key,changes:[],next_before_id:null};
  }
  let before=Number.MAX_SAFE_INTEGER;
  if(args.before_id!==undefined){const row=await env.DB.prepare("SELECT rowid AS seq FROM mcp_student_management_changes WHERE profile_key=? AND id=?").bind(key,uid(args.before_id)).first();if(!row)fail(404,"Unknown history cursor.");before=row.seq;}
  const rows=(await env.DB.prepare(`SELECT id,profile_key,action,restore_of,before_revision,diff_json,created_at
    FROM mcp_student_management_changes WHERE profile_key=? AND rowid<? ORDER BY rowid DESC LIMIT ?`).bind(key,before,limit+1).all()).results;
  const changes=rows.slice(0,limit).map(({diff_json,...meta})=>({...meta,diff:JSON.parse(diff_json)}));
  return {profile_key:key,changes,next_before_id:rows.length>limit?changes.at(-1).id:null};
}
async function restore(env,args,auth){
  checkKeys(args,["profile_key","student_id","revision","shared_name_acknowledged","change_id","change_indexes"],["profile_key","revision","shared_name_acknowledged","change_id"]);
  const key=profileKey(args.profile_key),s=await snapshot(env,key);verifySelection(s,args);await ensure(env);
  const prior=await receipt(env,key,uid(args.change_id));if(!prior||prior.action!=="update")fail(404,"Only a recorded update can be restored.");
  const indexes=args.change_indexes??prior.diff.map((_,i)=>i+1);
  if(!Array.isArray(indexes)||!integer(indexes.length,1,12)||indexes.some(i=>!integer(i,1,prior.diff.length))||new Set(indexes).size!==indexes.length)fail(400,"Select unique 1-based history item indexes.");
  const restored=(await env.DB.prepare("SELECT diff_json FROM mcp_student_management_changes WHERE profile_key=? AND restore_of=?").bind(key,prior.id).all()).results.flatMap(r=>JSON.parse(r.diff_json).map(d=>d.restore_index));
  if(indexes.some(i=>restored.includes(i)))fail(409,"One or more selected changes were already restored.");
  const now=new Date().toISOString(),diff=[];
  for(const index of indexes){
    const d=prior.diff[index-1];
    let current,after;
    if(d.kind==="lesson_approach"){
      current=s.data.preference;
      // Restoring the initial blank value does not delete the profile row.
      after={...(d.before??{print_name:null,memo:null}),updated_at:now};
    }else if(d.kind==="goal"){current=select(s.data.goals,d.target);after=d.before;}
    else if(d.kind==="school_rank"){current=select(s.data.schools,d.target);after=d.before;}
    else if(d.kind==="chapter_completed"){
      current=select(s.data.materials,d.target,"chapter_id");
      after={...d.before,completed:d.before.completed===1?1:0,progress_exists:1,updated_at:now};
    }else fail(409,"An added row is not automatically deleted. Use change_indexes to restore other reviewed items.");
    if(!equal(current,d.after))fail(409,"Selected historical value is no longer current. No restore prepared.");
    diff.push({kind:d.kind,target:d.target,before:current,after,restore_index:index});
  }
  validateRanks(s,diff);
  return stage(env,s,args,auth,diff,prior.id);
}

const text={type:"string"},positive={type:"integer",minimum:1};
const selection={profile_key:text,student_id:{type:["integer","null"],minimum:1},revision:text,shared_name_acknowledged:{type:"boolean"}};
const tool=(name,description,properties,required,read)=>({name,description,inputSchema:{type:"object",properties,required,additionalProperties:false},annotations:{readOnlyHint:read,destructiveHint:!read,openWorldHint:false}});
const variant=(kind,props,required)=>({type:"object",properties:{kind:{const:kind},...props},required:["kind",...required],additionalProperties:false});
export const studentManagementTools=[
 tool("list_managed_student_profiles","Exact stored Tutor profile keys (not inferred persons). Search literal substring; select exact key and verify registered IDs.",{query:text,cursor:text,limit:{type:"integer",minimum:1,maximum:50}},[],true),
 tool("get_managed_student_profile","Read exact shared profile key, optional registered student_id, goals, schools, lesson approach and material chapter progress, plus revision.",{profile_key:text,student_id:selection.student_id},["profile_key"],true),
 tool("preview_managed_student_updates","Prepare exact selected goal, school, approach, chapter completion edits or additions; review diff. Cannot delete rows. If changing ranks, include every affected row explicitly.",{...selection,changes:{type:"array",minItems:1,maxItems:12,items:{oneOf:[
   variant("lesson_approach",{text:{type:["string","null"]}},["text"]),
   variant("goal",{goal_id:positive,text,completed:{type:"boolean"}},["goal_id"]),
   variant("add_goal",{category:{type:"string",enum:goalCategories},text},["category","text"]),
   variant("add_school",{school_name:text,school_type:{type:"string",enum:["private","national"]}},["school_name","school_type"]),
   variant("school_rank",{school_id:positive,rank:{type:["integer","null"],minimum:1,maximum:3}},["school_id","rank"]),
   variant("chapter_completed",{link_id:positive,material_id:positive,chapter_id:positive,completed:{type:"boolean"}},["link_id","material_id","chapter_id","completed"])
 ]}}},["profile_key","revision","shared_name_acknowledged","changes"],false),
 tool("apply_managed_student_updates","Apply only the reviewed preview, atomically, with confirm:true. Reject stale data; retries cannot double-apply.",{profile_key:text,preview_id:text,proposal_hash:text,confirm:{type:"boolean"}},["profile_key","preview_id","proposal_hash","confirm"],false),
 tool("list_managed_student_history","Read selected exact profile history of managed changes; no other student profiles.",{profile_key:text,limit:{type:"integer",minimum:1,maximum:50},before_id:text},["profile_key"],true),
 tool("preview_managed_student_restore","Prepare inverse of exact recorded update items while their changed values still match. Optional 1-based change_indexes selects items; additions cannot be auto-deleted. Restore blank/unmarked states without deleting rows.",{...selection,change_id:text,change_indexes:{type:"array",minItems:1,maxItems:12,items:positive}},["profile_key","revision","shared_name_acknowledged","change_id"],false)
];
export const studentManagementReadTools=studentManagementTools.filter(t=>["list_managed_student_profiles","get_managed_student_profile"].includes(t.name));
export async function callStudentManagement(env,name,args,auth){
  const t=studentManagementTools.find(t=>t.name===name);if(!t)fail(404,"Unknown student management tool.");
  authorize(env,auth,!studentManagementReadTools.some(tool=>tool.name===name));
  if(name==="list_managed_student_profiles")return listProfiles(env,args);
  if(name==="get_managed_student_profile")return getProfile(env,args);
  if(name==="preview_managed_student_updates")return preview(env,args,auth);
  if(name==="apply_managed_student_updates")return apply(env,args,auth);
  if(name==="list_managed_student_history")return listHistory(env,args);
  if(name==="preview_managed_student_restore")return restore(env,args,auth);
}
