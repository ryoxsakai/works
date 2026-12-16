import assert from 'node:assert/strict';
import test from 'node:test';
import {adaptPrintArchiveFolderAck} from '../src/print-archive-folders.js';
import {assertMaterialAck} from '../../prototype/material-model.mjs';

const root = {id:'visible', name:'普通の教材', sort_order:0, parent_id:null};
const archive = {id:'archive', name:'内部アーカイブ', sort_order:1, parent_id:null};
const result = {ok:true,op:'folder_update',affected:[{...root,sort_order:1},{...archive,sort_order:0}]};

test('root folder reorder works with legacy and current response comparison', () => {
  for (const decorated of [false,true]) {
    const expectedArchive = decorated ? {...archive,print_internal_archive:true} : archive;
    const body = {op:'folder_update',id:root.id,order:[archive.id,root.id],expected:{
      folders:[root,expectedArchive,{...archive,id:'not-affected',print_internal_archive:true}],
    }};
    const ack = adaptPrintArchiveFolderAck(body,result);
    assertMaterialAck(body,ack);
    assert.equal(ack.affected.length,2);
    assert.equal(ack.affected[0].print_internal_archive,undefined);
    assert.equal(ack.affected[1].print_internal_archive,decorated ? true : undefined);
    // Old clients expect every snapshot property except counts to be represented in the ack.
    for (const [key,value] of Object.entries(expectedArchive)) {
      assert.equal(ack.affected[1][key],key==='sort_order' ? 0 : value);
    }
    assert.equal(result.affected[1].print_internal_archive,undefined);
  }
});

test('no compatibility decoration for unrelated mutation types', () => {
  assert.equal(adaptPrintArchiveFolderAck({op:'folder_delete',expected:{folders:[
    {...archive,print_internal_archive:true},
  ]}},result),result);
});
