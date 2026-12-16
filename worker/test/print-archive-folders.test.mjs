import test from 'node:test';
import assert from 'node:assert/strict';
import {markPrintArchiveFolders} from '../src/print-archive-folders.js';
const folder={id:'archive',name:'テスト印刷・文法Ⅲ',parent_id:null,folder_count:0,file_count:5};
const regular={id:'general',name:'授業プリント',parent_id:null,folder_count:0,file_count:1};
const files=['grammar3-1000-v1.json','grammar3-medical1000-v1.json','grammar3-medical1000-v2.json','grammar3-review-v1.json','grammar3-units-v1.json'];
function fixture(names){let calls=0;return {calls:()=>calls,db:{prepare(){calls++;return {bind(id,max){assert.equal(id,'archive');assert.equal(max,6);return {all:async()=>({results:names.map(name=>({name}))})};}};}}};}
test('only the exact verified top-level print folder gets a display-only archive marker',async()=>{
 const f=fixture(files);
 assert.deepEqual(await markPrintArchiveFolders([regular,folder],f.db),[regular,{...folder,print_internal_archive:true}]);
 assert.equal(f.calls(),1);
 assert.equal(folder.print_internal_archive,undefined);
});
test('unexpected files, nested content, duplicate folders, and errors leave it visible',async()=>{
 for(const names of [[...files.slice(1),'unrelated.pdf'],[...files.slice(1),files[1]],files.slice(1)]) assert.deepEqual(await markPrintArchiveFolders([folder],fixture(names).db),[folder]);
 for(const shape of [{parent_id:'parent'},{folder_count:1},{file_count:4}]) assert.deepEqual(await markPrintArchiveFolders([{...folder,...shape}],fixture(files).db),[{...folder,...shape}]);
 assert.deepEqual(await markPrintArchiveFolders([folder,{...folder,id:'other'}],fixture(files).db),[folder,{...folder,id:'other'}]);
 assert.deepEqual(await markPrintArchiveFolders([folder],{prepare(){throw Error('unavailable')}}),[folder]);
});
