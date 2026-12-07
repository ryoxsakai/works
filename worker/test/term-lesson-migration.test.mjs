import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Miniflare} from 'miniflare';
import {migrateTermLessons} from '../src/term-lesson-migration.js';
import {handleTermLessonPlans,handleTermLessonFields} from '../src/term-lesson-plans.js';

async function fixture(t,{eventFields=true}={}){
  const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('ok')}}",compatibilityDate:'2026-08-01',d1Databases:{DB:'term-migration'}});
  t.after(()=>mf.dispose());
  const DB=await mf.getD1Database('DB');
  const files=['../migrations/lesson-owner-history.sql',...(eventFields?['../migrations/lesson-event-fields.sql']:[])];
  for(const file of files){
    const sql=(await readFile(new URL(file,import.meta.url),'utf8')).replace(/^--.*$/gm,'').split(';').filter(s=>s.trim());
    await DB.batch(sql.map(s=>DB.prepare(s)));
  }
  await DB.prepare('CREATE TABLE curriculum_entries(calendar_event_id TEXT PRIMARY KEY,completed INTEGER DEFAULT 0,lesson_plan TEXT,confirmation_test TEXT,homework TEXT,lesson_memo TEXT,updated_at TEXT)').run();
  await DB.prepare('CREATE TABLE student_prefs(name TEXT PRIMARY KEY,print_name TEXT,memo TEXT,updated_at TEXT)').run();
  return DB;
}
const term={id:5,label:'冬期',start_date:'2026-12-10',end_date:'2027-01-10'};
const make=(id,day,summary='合成生徒',calendar_id='a')=>({id,calendar_id,summary,etag:'"'+id+'"',start:{dateTime:`${day}T10:00:00+09:00`},end:{dateTime:`${day}T11:00:00+09:00`}});
const events=[make('e1','2026-12-11'),make('e2','2026-12-14'),make('e3','2026-12-18'),make('e4','2026-12-21'),make('essay','2026-12-11','合成生徒（小論文）'),make('before','2026-12-01')];
async function seed(DB,{eventFields=true}={}){
  const now='2026-12-01T00:00:00Z';
  await DB.batch([
    DB.prepare("INSERT INTO lesson_owners VALUES('o1','student','合成生徒',1,?)").bind(now),
    DB.prepare("INSERT INTO lesson_history_records(id,owner_id,lesson_date,title_snapshot,lesson_plan,confirmation_test,homework,lesson_memo,completed,revision,source_json,created_at,updated_at) VALUES('r1','o1','2026-12-11','合成生徒','紐づけ済みの予定','','紐づけ済みの宿題','',0,1,'{}',?,?)").bind(now,now),
    DB.prepare("INSERT INTO lesson_event_links VALUES('a','e1','r1',1,?,'{}')").bind(JSON.stringify({title:'合成生徒'})),
    DB.prepare("INSERT INTO lesson_owner_memos VALUES('o1','担当者別の共有メモ',1,?)").bind(now),
    DB.prepare(`INSERT INTO lesson_pending_plans(id,calendar_id,event_id,target_json,event_identity_json,lesson_plan,revision,created_at,updated_at${eventFields?',event_fields_json,event_fields_revision':''}) VALUES('p2','a','e2','{}','{}','未紐づけの予定',1,?,?${eventFields?",'{\"homework\":\"未紐づけの宿題\"}',1":''})`).bind(now,now),
    DB.prepare("INSERT INTO curriculum_entries(calendar_event_id,lesson_plan,lesson_memo) VALUES('e3','旧形式の予定','旧形式のメモ')"),
    DB.prepare("INSERT INTO curriculum_entries(calendar_event_id,lesson_plan) VALUES('essay','小論文の予定'),('before','学期前の予定')"),
    DB.prepare("INSERT INTO student_prefs(name,memo) VALUES('合成生徒','既存の生徒メモ')"),
  ]);
}
const read=async(DB,handler,slots)=>{
  const result=await handler(new Request('https://x/',{method:'POST',body:JSON.stringify({slots})}),DB,{calendars:['a'],terms:[term]});
  return Object.fromEntries((result.plans||result.fields).map(r=>[`${r.title}#${r.ordinal}${r.field?':'+r.field:''}`,r.value]));
};
const slot=(ordinal,title='合成生徒')=>({term_id:5,calendar_id:'a',title,ordinal});

test('per-event records move into the empty ordinal slots once per term',async t=>{
  const DB=await fixture(t);await seed(DB);
  // 第4回は回数別に入力済み。移行で上書きしない。
  await handleTermLessonPlans(new Request('https://x/',{method:'PUT',body:JSON.stringify({slot:slot(4),value:'回数別に入力済み',revision:0})}),DB,{calendars:['a'],terms:[term]});
  await DB.prepare("INSERT INTO curriculum_entries(calendar_event_id,lesson_plan) VALUES('e4','古い予定')").run();
  const result=await migrateTermLessons(DB,{term,events});
  assert.equal(result.migrated,true);
  assert.deepEqual(await read(DB,handleTermLessonPlans,[1,2,3,4].map(n=>slot(n)).concat(slot(1,'合成生徒(小論文)'))),{
    '合成生徒#1':'紐づけ済みの予定','合成生徒#2':'未紐づけの予定','合成生徒#3':'旧形式の予定','合成生徒#4':'回数別に入力済み','合成生徒(小論文)#1':'小論文の予定'});
  const fields=await read(DB,handleTermLessonFields,[1,2,3].flatMap(n=>['homework','lesson_memo'].map(field=>({...slot(n),field}))));
  assert.deepEqual(fields,{'合成生徒#1:homework':'紐づけ済みの宿題','合成生徒#2:homework':'未紐づけの宿題','合成生徒#3:lesson_memo':'旧形式のメモ'});
  // 生徒・クラス単位の共有メモは、予定名から決まる生徒メモへ追記する。小論文の生徒には混ぜない。
  assert.equal((await DB.prepare("SELECT memo FROM student_prefs WHERE name='合成生徒'").first()).memo,'既存の生徒メモ\n\n担当者別の共有メモ');
  assert.equal(await DB.prepare("SELECT memo FROM student_prefs WHERE name='合成生徒（小論文）'").first(),null);
  // 2回目は何もしない(移行後に空にした欄を古い内容で埋め戻さない)。
  const saved=await handleTermLessonPlans(new Request('https://x/',{method:'POST',body:JSON.stringify({slots:[slot(1)]})}),DB,{calendars:['a'],terms:[term]});
  await handleTermLessonPlans(new Request('https://x/',{method:'PUT',body:JSON.stringify({slot:slot(1),value:'',revision:saved.plans[0].revision})}),DB,{calendars:['a'],terms:[term]});
  assert.equal((await migrateTermLessons(DB,{term,events})).migrated,false);
  assert.equal((await read(DB,handleTermLessonPlans,[slot(1)]))['合成生徒#1'],'');
  assert.equal((await DB.prepare("SELECT memo FROM student_prefs WHERE name='合成生徒'").first()).memo,'既存の生徒メモ\n\n担当者別の共有メモ');
});

test('a renamed linked event is not moved and older schemas without event fields still migrate',async t=>{
  const DB=await fixture(t,{eventFields:false});await seed(DB,{eventFields:false});
  await DB.prepare("UPDATE lesson_event_links SET target_json=? WHERE event_id='e1'").bind(JSON.stringify({title:'別の生徒'})).run();
  await migrateTermLessons(DB,{term,events});
  const plans=await read(DB,handleTermLessonPlans,[slot(1),slot(2)]);
  assert.deepEqual(plans,{'合成生徒#2':'未紐づけの予定'});
  assert.equal((await DB.prepare("SELECT memo FROM student_prefs WHERE name='合成生徒'").first()).memo,'既存の生徒メモ');
});
