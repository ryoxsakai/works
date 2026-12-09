// 回数別の学期へ切り替える前に「予定ごと」に保存していた授業記録を、学期・カレンダー・予定名・第N回の保存先へ移す。
// - 移すのは空の回だけ(回数別に入力済みの内容は上書きしない)。
// - 学期ごとに1回だけ実行する(移した後に回数別の欄を空にした場合に、古い内容で埋め戻さない)。
// - 生徒・クラスごとの共有メモは、予定名から決まる生徒の「生徒メモ」(student_lesson_memos。授業方針とは別)へ移す。
//   既に同じ文があれば重ねない。
import {termLessonPositions} from '../../shared/term-lesson-plan.mjs';
import {lessonTitleKey} from '../../shared/lesson-attribution.js';
import {curriculumSelectionName} from '../../shared/student-profile-key.js';
import {ensure,ensureFields} from './term-lesson-plans.js';
import {appendStudentLessonMemo} from './student-lesson-memo.js';

const FIELDS=['lesson_plan','confirmation_test','homework','lesson_memo'];
const claimSchema=`CREATE TABLE IF NOT EXISTS term_lesson_migrations (
  term_id INTEGER PRIMARY KEY, migrated_at TEXT NOT NULL, slots INTEGER NOT NULL DEFAULT 0, memos INTEGER NOT NULL DEFAULT 0
)`;
const missing=error=>/no such (table|column)/.test(String(error?.message));
async function all(db,sql,args){
  try{return (await db.prepare(sql).bind(...args).all()).results||[];}
  catch(error){if(missing(error))return null;throw error;}
}
async function inChunks(db,build,ids,size=90){
  const out=[];
  for(let i=0;i<ids.length;i+=size){
    const chunk=ids.slice(i,i+size),rows=await all(db,build(chunk.map(()=>'?').join(',')),chunk);
    if(rows===null)return [];
    out.push(...rows);
  }
  return out;
}
const text=value=>typeof value==='string'?value:'';

export async function termMigrationDone(db,termId){
  await db.prepare(claimSchema).run();
  return !!await db.prepare('SELECT 1 FROM term_lesson_migrations WHERE term_id=?').bind(termId).first();
}

// 1つの予定に残っている内容を、紐づけ済みの記録 → 紐づけ前の下書き → 旧形式の記録の順に探す。
async function eventValues(db,refs){
  const ids=[...new Set(refs.map(ref=>ref.id))];
  const calendarsById=new Map();
  for(const ref of refs)calendarsById.set(ref.id,(calendarsById.get(ref.id)||new Set()).add(ref.calendar_id));
  const linked=await inChunks(db,q=>`SELECT l.calendar_id,l.event_id,l.target_json,r.owner_id,r.lesson_plan,r.confirmation_test,r.homework,r.lesson_memo
    FROM lesson_event_links l JOIN lesson_history_records r ON r.id=l.record_id WHERE l.event_id IN (${q})`,ids);
  let pending=await inChunks(db,q=>`SELECT calendar_id,event_id,lesson_plan,event_fields_json,updated_at FROM lesson_pending_plans WHERE event_id IN (${q}) ORDER BY updated_at`,ids);
  if(!pending.length)pending=await inChunks(db,q=>`SELECT calendar_id,event_id,lesson_plan,updated_at FROM lesson_pending_plans WHERE event_id IN (${q}) ORDER BY updated_at`,ids);
  const legacy=await inChunks(db,q=>`SELECT calendar_event_id,lesson_plan,confirmation_test,homework,lesson_memo FROM curriculum_entries WHERE calendar_event_id IN (${q})`,ids);
  const result=new Map();
  for(const ref of refs){
    const values={},owners=new Set(),put=(source)=>{for(const field of FIELDS){const value=text(source?.[field]);if(value.trim()&&!values[field])values[field]=value;}};
    for(const row of linked){
      if(row.calendar_id!==ref.calendar_id||row.event_id!==ref.id)continue;
      let title='';try{title=JSON.parse(row.target_json||'{}').title||'';}catch{}
      // 予定名が変わった予定は別の生徒の記録の可能性があるため移さない。
      if(lessonTitleKey(title)!==lessonTitleKey(ref.title))continue;
      put(row);if(row.owner_id)owners.add(row.owner_id);
    }
    for(const row of [...pending].reverse()){
      if(row.calendar_id!==ref.calendar_id||row.event_id!==ref.id)continue;
      let fields={};try{fields=JSON.parse(row.event_fields_json||'{}');}catch{}
      put({lesson_plan:row.lesson_plan,...fields});
    }
    // 旧形式は予定IDだけで保存しているため、同じIDが複数カレンダーにある場合は使わない。
    if(calendarsById.get(ref.id).size===1)for(const row of legacy)if(row.calendar_event_id===ref.id)put(row);
    result.set(ref,{values,owners});
  }
  return result;
}

export async function migrateTermLessons(db,{term,events,excluded=[],now=()=>new Date().toISOString()}){
  if(!term?.id)return {term_id:null,migrated:false};
  await db.prepare(claimSchema).run();
  const claimed=await db.prepare('INSERT INTO term_lesson_migrations(term_id,migrated_at) VALUES(?,?) ON CONFLICT DO NOTHING RETURNING term_id').bind(term.id,now()).first();
  if(!claimed)return {term_id:term.id,migrated:false};
  try{
    await ensure(db);await ensureFields(db);
    const positions=[...termLessonPositions(term,events,excluded).values()];
    const found=await eventValues(db,positions.map(p=>p.ref));
    const statements=[],memoOwners=new Map();
    for(const position of positions){
      const {values,owners}=found.get(position.ref),slot=position.current;
      for(const [field,value] of Object.entries(values)){
        statements.push(field==='lesson_plan'
          ? db.prepare(`INSERT INTO term_lesson_plans(term_id,calendar_id,title,ordinal,value,revision) VALUES(?,?,?,?,?,1)
              ON CONFLICT(term_id,calendar_id,title,ordinal) DO UPDATE SET value=excluded.value,revision=term_lesson_plans.revision+1 WHERE term_lesson_plans.value=''`)
              .bind(slot.term_id,slot.calendar_id,slot.title,slot.ordinal,value)
          : db.prepare(`INSERT INTO term_lesson_fields(term_id,calendar_id,title,ordinal,field,value,revision) VALUES(?,?,?,?,?,?,1)
              ON CONFLICT(term_id,calendar_id,title,ordinal,field) DO UPDATE SET value=excluded.value,revision=term_lesson_fields.revision+1 WHERE term_lesson_fields.value=''`)
              .bind(slot.term_id,slot.calendar_id,slot.title,slot.ordinal,field,value));
      }
      const name=curriculumSelectionName(position.ref.title);
      if(name)for(const owner of owners)memoOwners.set(name,(memoOwners.get(name)||new Set()).add(owner));
    }
    for(let i=0;i<statements.length;i+=50)await db.batch(statements.slice(i,i+50));
    let memos=0;
    const ownerIds=[...new Set([...memoOwners.values()].flatMap(set=>[...set]))];
    const ownerMemos=new Map((await inChunks(db,q=>`SELECT owner_id,memo FROM lesson_owner_memos WHERE owner_id IN (${q})`,ownerIds)).map(row=>[row.owner_id,text(row.memo).trim()]));
    for(const [name,owners] of memoOwners){
      const add=[...new Set([...owners].map(id=>ownerMemos.get(id)).filter(Boolean))];
      if(add.length&&await appendStudentLessonMemo(db,name,add))memos++;
    }
    await db.prepare('UPDATE term_lesson_migrations SET slots=?,memos=? WHERE term_id=?').bind(statements.length,memos,term.id).run();
    return {term_id:term.id,migrated:true,slots:statements.length,memos};
  }catch(error){
    await db.prepare('DELETE FROM term_lesson_migrations WHERE term_id=?').bind(term.id).run().catch(()=>{});
    throw error;
  }
}

// 2026-12-07版の移行は、担当者別の共有メモを授業方針(student_prefs.memo)へ追記していた。
// 1回だけ、共有メモを生徒メモ(student_lesson_memos)へ移し、移行で授業方針へ加えた文を取り除く。
// 移行の後に授業方針が編集されている場合(更新時刻が移行時刻と一致しない)は触らない。
const repairSchema='CREATE TABLE IF NOT EXISTS term_lesson_repairs (id TEXT PRIMARY KEY, done_at TEXT NOT NULL)';
const REPAIR_ID='owner-memo-to-student-lesson-memo';
export async function repairOwnerMemoPlacement(db,{now=()=>new Date().toISOString()}={}){
  await db.prepare(repairSchema).run();
  const claimed=await db.prepare('INSERT INTO term_lesson_repairs(id,done_at) VALUES(?,?) ON CONFLICT DO NOTHING RETURNING id').bind(REPAIR_ID,now()).first();
  if(!claimed)return {repaired:false};
  try{
    const links=await all(db,`SELECT l.target_json,r.owner_id FROM lesson_event_links l JOIN lesson_history_records r ON r.id=l.record_id`,[])||[];
    const ownerMemos=new Map((await all(db,'SELECT owner_id,memo FROM lesson_owner_memos',[])||[]).map(row=>[row.owner_id,text(row.memo).trim()]));
    const byName=new Map();
    for(const row of links){
      let title='';try{title=JSON.parse(row.target_json||'{}').title||'';}catch{}
      const name=curriculumSelectionName(title),memo=ownerMemos.get(row.owner_id);
      if(name&&memo)byName.set(name,(byName.get(name)||new Set()).add(memo));
    }
    let moved=0,restored=0;
    for(const [name,set] of byName)if(await appendStudentLessonMemo(db,name,[...set]))moved++;
    const times=((await all(db,'SELECT migrated_at FROM term_lesson_migrations WHERE memos>0',[]))||[]).map(row=>Date.parse(row.migrated_at)).filter(Number.isFinite);
    if(times.length)for(const [name,set] of byName){
      const pref=await db.prepare('SELECT memo,updated_at FROM student_prefs WHERE name=?').bind(name).first();
      const at=Date.parse(String(pref?.updated_at||'').replace(' ','T')+'Z');
      if(!pref||!Number.isFinite(at)||!times.some(t=>Math.abs(t-at)<120000))continue;
      let memo=text(pref.memo),changed=true;
      while(changed){
        changed=false;
        for(const part of set){
          if(memo===part){memo='';changed=true;}
          else if(memo.endsWith('\n\n'+part)){memo=memo.slice(0,-(part.length+2));changed=true;}
        }
      }
      if(memo!==text(pref.memo)){
        await db.prepare('UPDATE student_prefs SET memo=? WHERE name=? AND memo=?').bind(memo,name,pref.memo).run();
        restored++;
      }
    }
    return {repaired:true,moved,restored};
  }catch(error){
    await db.prepare('DELETE FROM term_lesson_repairs WHERE id=?').bind(REPAIR_ID).run().catch(()=>{});
    throw error;
  }
}
