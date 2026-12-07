import test from 'node:test';
import assert from 'node:assert/strict';
import {lessonRecordRows} from '../../shared/lesson-record-view.mjs';

const escapeHtml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const ref={calendar_id:'cal',id:'ev1',title:'山岡（小論文）',start:'2026-12-21T10:00:00+09:00',end:'2026-12-21T11:00:00+09:00',etag:'1'};
const helpers=(overrides={})=>({escapeHtml,formatTimeOrPeriod:()=>'10:00',lessonRecordNeedsReview:()=>true,lessonReviewRow:()=>'<tr><td>確認</td></tr>',
  lightenHexColor:c=>c,calendarName:()=>'個別',lessonAttributionNotice:()=>'',lessonPlanEditor:()=>'',lessonPlanFeedback:()=>'',
  recordStudentPrefName:title=>title==='山岡（小論文）'?'山岡（小論文）':'山岡',lessonEventKey:r=>r.calendar_id+'/'+r.id,
  termEditorsForRow:()=>({current:'<i data-slot="plan"></i>',homework:'<i data-slot="homework"></i>',memo:'<i data-slot="memo"></i>',next:'<i data-slot="next"></i>',legacyOwnerMemo:''}),...overrides});
const row=(record,extra={})=>({eventId:'ev1',ref,calendarId:'cal',label:ref.title,termId:2,n:3,m:8,start:ref.start,termMode:true,
  termPosition:{current:{term_id:2,calendar_id:'cal',title:ref.title,ordinal:3}},record,...extra});

test('numbered-term cards use ordinal fields and the title student memo whatever the event attribution',()=>{
  for(const record of [{record_storage:'d1_owner',attribution_status:'owner_unassigned'},{attribution_status:'legacy_unverified'},{record_storage:'d1_owner',attribution_status:'confirmed',owner_id:'o',owner_memo_storage:'owner_id'}]){
    const html=lessonRecordRows([row(record)],helpers());
    for(const slot of ['plan','homework','memo','next'])assert.match(html,new RegExp('data-slot="'+slot+'"'));
    assert.match(html,/data-student-name="山岡（小論文）"/,'essay lessons keep their own memo');
    assert.match(html,/3\/8回/);
    assert.doesNotMatch(html,/history\.html|data-quick-target|data-quick-auto|data-event-id|紐づけを確認/);
    assert.doesNotMatch(html,/record-student-memo[^>]*>[^<]*<i /,'no icon on the student memo');
  }
});

test('a plain title maps to the shared student memo; non-numbered rows are unchanged',()=>{
  const html=lessonRecordRows([row({attribution_status:'legacy_unverified'},{label:'山岡',ref:{...ref,title:'山岡'}})],helpers());
  assert.match(html,/data-student-name="山岡"/);
  const legacy=lessonRecordRows([row({attribution_status:'legacy_unverified'},{termMode:false,termPosition:null})],helpers());
  assert.doesNotMatch(legacy,/record-numbered-card/);
});
