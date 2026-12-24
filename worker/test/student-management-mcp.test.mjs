import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare} from "miniflare";
import {callStudentManagement as call,studentManagementTools,studentManagementReadTools} from "../src/student-management-mcp.js";
const manage={scope:"students:manage",fid:"fixture-manage-family",email:"owner@example.test"};
const reader={...manage,scope:"students:read",fid:"fixture-read-family"};
const profile={profile_key:"Sample key",student_id:1};
const get="get_managed_student_profile",list="list_managed_student_profiles",preview="preview_managed_student_updates",
      apply="apply_managed_student_updates",history="list_managed_student_history",restore="preview_managed_student_restore";
async function fixture(t){
  const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('fixture')}}",compatibilityDate:"2026-08-01",d1Databases:{DB:"student-management"}});
  t.after(()=>mf.dispose());
  const DB=await mf.getD1Database("DB");
  for(const sql of [
    "CREATE TABLE students(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,calendar_tag TEXT,created_at TEXT DEFAULT 'seed')",
    "CREATE TABLE student_prefs(name TEXT PRIMARY KEY,print_name TEXT,memo TEXT,updated_at TEXT)",
    "CREATE TABLE goals(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,category TEXT NOT NULL,text TEXT NOT NULL,completed INTEGER DEFAULT 0,sort_order INTEGER DEFAULT 0,created_at TEXT DEFAULT 'seed')",
    "CREATE TABLE candidate_schools(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,school_name TEXT NOT NULL,school_type TEXT NOT NULL,rank INTEGER,created_at TEXT DEFAULT 'seed')",
    "CREATE TABLE materials(id INTEGER PRIMARY KEY,name TEXT,sort_order INTEGER)",
    "CREATE TABLE material_chapters(id INTEGER PRIMARY KEY,material_id INTEGER,name TEXT,sort_order INTEGER)",
    "CREATE TABLE student_materials(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,material_id INTEGER NOT NULL,sort_order INTEGER DEFAULT 0,created_at TEXT DEFAULT 'seed')",
    "CREATE TABLE chapter_progress(name TEXT NOT NULL,chapter_id INTEGER NOT NULL,completed INTEGER,updated_at TEXT,PRIMARY KEY(name,chapter_id))",
    "INSERT INTO students(name,calendar_tag) VALUES ('Sample display','Sample key'),('Another display','Other key')",
    "INSERT INTO student_prefs VALUES ('Sample key','print','Original approach','old'),('Other key',NULL,'Other approach','old')",
    "INSERT INTO goals(name,category,text,completed) VALUES('Sample key','short','Original goal',0),('Other key','long','Other goal',0)",
    "INSERT INTO candidate_schools(name,school_name,school_type,rank) VALUES('Sample key','School A','national',1),('Sample key','School B','national',2),('Other key','Other school','national',1)",
    "INSERT INTO materials VALUES (1,'Book',0),(2,'Other book',1)",
    "INSERT INTO material_chapters VALUES (1,1,'First',0),(2,1,'Second',1),(3,2,'Other chapter',0)",
    "INSERT INTO student_materials(name,material_id) VALUES('Sample key',1),('Other key',2)",
    "INSERT INTO chapter_progress VALUES ('Sample key',1,1,'old'),('Other key',3,0,'old')"
  ])await DB.prepare(sql).run();
  const env={DB,ALLOWED_EMAIL:manage.email,WORKS_STUDENT_MANAGEMENT_ENABLED:"true"};
  return {env,DB,run:(name,args={},auth=manage)=>call(env,name,args,auth)};
}
const patch=[{kind:"lesson_approach",text:"Updated approach"},{kind:"goal",goal_id:1,text:"Updated goal",completed:true},
 {kind:"school_rank",school_id:1,rank:2},{kind:"school_rank",school_id:2,rank:1},
 {kind:"chapter_completed",link_id:1,material_id:1,chapter_id:2,completed:true}];
const planArgs=(p,changes)=>({...profile,revision:p.revision,shared_name_acknowledged:true,changes});
const commitArgs=p=>({profile_key:profile.profile_key,preview_id:p.preview_id,proposal_hash:p.proposal_hash,confirm:true});
const status=s=>e=>e.status===s;
test("exact stored profile, read-only scopes, direct access denied and no orphan creation",async t=>{
  const {run,env}=await fixture(t);
  const lst=await run(list,{query:"Sample",limit:1},reader);
  assert.deepEqual(lst.profiles,[{profile_key:profile.profile_key,identity_kind:"shared_name_key"}]);
  assert.equal(lst.next_cursor,null);
  const p=await run(get,profile,reader);
  assert.equal(p.registered_students[0].student_id,1);
  assert.equal(p.lesson_approach,"Original approach");
  assert.equal(p.materials[0].chapters[0].completed,true);
  assert.equal(p.materials[0].chapters[1].progress_exists,false);
  await assert.rejects(run(history,{profile_key:profile.profile_key},reader),status(403));
  assert.deepEqual((await run(history,{profile_key:profile.profile_key},manage)).changes,[]);
  assert.equal(await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mcp_student_management_changes'").first(),null);
  await assert.rejects(run(get,{profile_key:"Sample display"}),status(404));
  await assert.rejects(run(get,{...profile,student_id:2}),status(409));
  await assert.rejects(run(get,profile,{...manage,scope:"schedule:read"}),status(403));
  await assert.rejects(run(preview,planArgs(p,patch),reader),status(403));
  await assert.rejects(run(get,profile,{...manage,fid:null}),status(403));
  await assert.rejects(run(get,profile,{...manage,email:"other@example.test"}),status(403));
  await assert.rejects(call({...env,WORKS_STUDENT_MANAGEMENT_ENABLED:"false"},get,profile,manage),status(403));
  assert.equal(studentManagementTools.filter(x=>x.annotations.readOnlyHint).length,3);
  assert.deepEqual(studentManagementReadTools.map(t=>t.name),[list,get]);
});
test("mixed selected edits, atomic guarded save, replay, exact inverse, no other profile writes",async t=>{
  const {run,DB}=await fixture(t),p=await run(get,profile);
  const planned=await run(preview,planArgs(p,patch));
  assert.equal(planned.changed,5);
  assert.equal((await run(get,profile)).revision,p.revision);
  await assert.rejects(run(apply,{...commitArgs(planned),confirm:false}),status(400));
  await assert.rejects(run(apply,commitArgs(planned),{...manage,fid:"different-family"}),status(404));
  const applied=await run(apply,commitArgs(planned));assert.equal(applied.already_applied,false);
  const newer=await run(get,profile);assert.equal(newer.lesson_approach,"Updated approach");
  assert.equal(newer.goals[0].completed,true);assert.equal(newer.candidate_schools[1].rank,1);assert.equal(newer.materials[0].chapters[1].completed,true);
  assert.equal((await run(apply,commitArgs(planned))).already_applied,true);
  const other=await run(get,{profile_key:"Other key",student_id:2});assert.equal(other.lesson_approach,"Other approach");assert.equal(other.goals[0].text,"Other goal");assert.equal(other.materials[0].chapters[0].completed,false);
  const inverse=await run(restore,{...profile,revision:newer.revision,shared_name_acknowledged:true,change_id:applied.id});
  await run(apply,commitArgs(inverse));const back=await run(get,profile);
  assert.equal(back.lesson_approach,"Original approach");assert.equal(back.goals[0].text,"Original goal");assert.equal(back.candidate_schools[0].rank,1);assert.equal(back.materials[0].chapters[1].completed,false);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS n FROM chapter_progress WHERE name='Sample key'").first()).n,2);
  const h=await run(history,{profile_key:profile.profile_key,limit:1},manage);assert.equal(h.changes[0].action,"restore");assert.ok(h.next_before_id);
  assert.equal((await run(history,{profile_key:profile.profile_key,before_id:h.next_before_id})).changes[0].id,applied.id);
  await assert.rejects(run(restore,{...profile,revision:back.revision,shared_name_acknowledged:true,change_id:applied.id}),status(409));
});
test("race aborts all edits, wrong rows and duplicate ranks rejected, ambiguous assignment/identity fail closed",async t=>{
  const {run,DB}=await fixture(t),p=await run(get,profile);
  await assert.rejects(run(preview,planArgs(p,[{kind:"school_rank",school_id:2,rank:1}])),status(409));
  await assert.rejects(run(preview,planArgs(p,[{kind:"goal",goal_id:2,text:"wrong"}])),status(409));
  await assert.rejects(run(preview,{...planArgs(p,patch),student_id:null}),status(409));
  await assert.rejects(run(preview,{...planArgs(p,patch),shared_name_acknowledged:false}),status(400));
  const planned=await run(preview,planArgs(p,patch));
  await DB.prepare("UPDATE goals SET text='Browser edit' WHERE id=1").run();
  await assert.rejects(run(apply,commitArgs(planned)),status(409));
  const fresh=await run(get,profile);assert.equal(fresh.lesson_approach,"Original approach");assert.equal(fresh.goals[0].text,"Browser edit");
  await DB.prepare("INSERT INTO student_materials(name,material_id) VALUES('Sample key',1)").run();
  const duplicated=await run(get,profile);
  await assert.rejects(run(preview,planArgs(duplicated,[{kind:"chapter_completed",link_id:1,material_id:1,chapter_id:2,completed:true}])),status(409));
  await DB.prepare("INSERT INTO students(name,calendar_tag) VALUES ('Duplicate','Sample key')").run();
  const ambiguous=await run(get,profile);assert.equal(ambiguous.ambiguous,true);
  await assert.rejects(run(preview,planArgs(ambiguous,[{kind:"lesson_approach",text:"Not allowed"}])),status(409));
});
test("restore rejects changed historical row while preserving new unrelated browser values",async t=>{
  const {run,DB}=await fixture(t),first=await run(get,profile);
  const p=await run(preview,planArgs(first,[{kind:"goal",goal_id:1,text:"Edited"}]));
  const applied=await run(apply,commitArgs(p));
  await DB.prepare("UPDATE student_prefs SET memo='New unrelated approach' WHERE name='Sample key'").run();
  const current=await run(get,profile);
  const restored=await run(restore,{...profile,revision:current.revision,shared_name_acknowledged:true,change_id:applied.id});
  await run(apply,commitArgs(restored));const after=await run(get,profile);assert.equal(after.lesson_approach,"New unrelated approach");assert.equal(after.goals[0].text,"Original goal");
});

test("explicit goal/school additions, reserved row identities, duplicate prevention and inverse subset",async t=>{
  const {run,DB}=await fixture(t);let first=await run(get,profile);
  const changes=[{kind:"add_goal",category:"mid",text:"New goal"},{kind:"add_school",school_name:"愛知医科大学",school_type:"private"},
    {kind:"add_goal",category:"mid",text:"Second new goal"},{kind:"goal",goal_id:1,text:"Edited original"},{kind:"lesson_approach",text:"New approach"}];
  let p=await run(preview,planArgs(first,changes));assert.equal(p.diff.length,5);assert.equal(p.diff[0].after.id,3);assert.equal(p.diff[2].after.id,4);
  // An unrelated browser insertion followed by deletion advances AUTOINCREMENT;
  // never reuse the ID from the preview or apply the other planned edits.
  await DB.prepare("INSERT INTO goals(name,category,text) VALUES('Other key','mid','Temp')").run();
  await DB.prepare("DELETE FROM goals WHERE text='Temp'").run();
  await assert.rejects(run(apply,commitArgs(p)),status(409));assert.equal((await run(get,profile)).goals[0].text,"Original goal");
  first=await run(get,profile);p=await run(preview,planArgs(first,changes));
  assert.equal(p.diff[0].after.id,4);
  const saved=await run(apply,commitArgs(p)),current=await run(get,profile);
  assert.equal(current.goals.length,3);assert.equal(current.candidate_schools.at(-1).school_name,"愛知医科大学");
  assert.equal(current.candidate_schools.at(-1).rank,null);
  await assert.rejects(run(preview,planArgs(current,[changes[0]])),status(409));
  await assert.rejects(run(preview,planArgs(current,[changes[1]])),status(409));
  await assert.rejects(run(restore,{...profile,revision:current.revision,shared_name_acknowledged:true,change_id:saved.id}),status(409));
  const inverse=await run(restore,{...profile,revision:current.revision,shared_name_acknowledged:true,change_id:saved.id,change_indexes:[4]});
  await run(apply,commitArgs(inverse));
  const now=await run(get,profile);
  assert.equal(now.goals[0].text,"Original goal");assert.equal(now.goals.length,3);assert.equal(now.lesson_approach,"New approach");
  const inverse2=await run(restore,{...profile,revision:now.revision,shared_name_acknowledged:true,change_id:saved.id,change_indexes:[5]});
  await run(apply,commitArgs(inverse2));
  const final=await run(get,profile);assert.equal(final.lesson_approach,"Original approach");
  await assert.rejects(run(restore,{...profile,revision:final.revision,shared_name_acknowledged:true,change_id:saved.id,change_indexes:[4]}),status(409));
});
test("two concurrent proposals, history transaction failure, expired or mismatching previews",async t=>{
  const {run,DB}=await fixture(t),first=await run(get,profile);
  const p=await run(preview,planArgs(first,patch)),q=await run(preview,planArgs(first,patch));
  const results=await Promise.allSettled([run(apply,commitArgs(p)),run(apply,commitArgs(q))]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  const h=await run(history,{profile_key:profile.profile_key});assert.equal(h.changes.length,1);
  const now=await run(get,profile);
  const expired=await run(preview,planArgs(now,[{kind:"lesson_approach",text:"Expired"}]));
  await DB.prepare("UPDATE mcp_student_management_previews SET expires=0 WHERE id=?").bind(expired.preview_id).run();
  await assert.rejects(run(apply,commitArgs(expired)),status(409));
  const bad=await run(preview,planArgs(now,[{kind:"lesson_approach",text:"Never applied"}]));
  await assert.rejects(run(apply,{...commitArgs(bad),proposal_hash:"0".repeat(64)}),status(404));
  // A synthetic database integrity failure must roll back receipt and all edits.
  await DB.prepare("CREATE TRIGGER reject_goal_change BEFORE UPDATE ON goals BEGIN SELECT RAISE(ABORT,'fixture'); END").run();
  const failure=await run(preview,planArgs(now,[{kind:"lesson_approach",text:"No stored change"},{kind:"goal",goal_id:1,text:"Rejected"}]));
  await assert.rejects(run(apply,commitArgs(failure)),status(409));
  assert.equal((await run(get,profile)).revision,now.revision);
  assert.equal((await run(history,{profile_key:profile.profile_key})).changes.length,1);
});
