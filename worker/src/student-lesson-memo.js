// 生徒情報の「生徒メモ」(授業記録カードと共有)。生徒・クラスの名前キーごとに保存し、
// 授業方針(student_prefs.memo)とは別の保存先にする。
const fail=(status,message)=>Object.assign(new Error(message),{status});
const schema=`CREATE TABLE IF NOT EXISTS student_lesson_memos (
  name TEXT PRIMARY KEY, memo TEXT NOT NULL, revision INTEGER NOT NULL, updated_at TEXT NOT NULL
)`;
const ready=new WeakMap();
export async function ensureStudentLessonMemos(db){
  if(!ready.has(db))ready.set(db,db.prepare(schema).run().catch(error=>{ready.delete(db);throw error;}));
  await ready.get(db);
}
const validName=name=>{
  if(typeof name!=='string'||!name.trim()||name.length>300)throw fail(400,'生徒名を確認してください');
  return name;
};
export async function readStudentLessonMemo(db,name){
  await ensureStudentLessonMemos(db);
  const row=await db.prepare('SELECT name,memo,revision FROM student_lesson_memos WHERE name=?').bind(validName(name)).first();
  return row||{name,memo:'',revision:0};
}
export async function writeStudentLessonMemo(db,body){
  const name=validName(body?.name);
  if(typeof body.memo!=='string'||body.memo.length>20000)throw fail(400,'生徒メモを確認してください');
  await ensureStudentLessonMemos(db);
  return db.prepare(`INSERT INTO student_lesson_memos(name,memo,revision,updated_at) VALUES(?,?,1,datetime('now'))
    ON CONFLICT(name) DO UPDATE SET memo=excluded.memo,revision=student_lesson_memos.revision+1,updated_at=excluded.updated_at
    RETURNING name,memo,revision`).bind(name,body.memo).first();
}
// 既存の内容に同じ文がなければ末尾に加える(移行用)。
export async function appendStudentLessonMemo(db,name,parts){
  await ensureStudentLessonMemos(db);
  const current=(await db.prepare('SELECT memo FROM student_lesson_memos WHERE name=?').bind(name).first())?.memo||'';
  const add=parts.filter(part=>part&&!current.includes(part));
  if(!add.length)return false;
  await writeStudentLessonMemo(db,{name,memo:[current.trim(),...add].filter(Boolean).join('\n\n')});
  return true;
}
