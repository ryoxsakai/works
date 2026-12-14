import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWord2Range, readFixedWord2, validWord2Payload } from '../src/print-fixed-word2.js';
import { WORD2_BOOKS, word2Ranges } from '../../print/word2.mjs';

const make = () => ({
  book:'target-head', range:'01', directions:Array(4).fill('設問'), matching:Array(8).fill('sample'),
  meanings:Array(8).fill('意味'), context:Array(4).fill(['a','b','c',true,true]), initial:Array(4).fill('a ( b )'),
  choice:Array(4).fill(['a ( )', ['yes', 'no', 'hi', 'bye']]),
  keys:{matching:'abcdefgh',context:Array(4).fill('意味'),initial:Array(4).fill('begin'),choice:'abcd'},
});

test('Word II catalog scope is exact, and unavailable ranges are not queried',async()=>{
  assert.deepEqual(Object.keys(WORD2_BOOKS), ['target-head', 'target-derived', 'target-finish', 'teppeki', 'last-minute-vocab']);
  assert.equal(WORD2_BOOKS['target-finish'].title, '英単語Target 1900 完成テスト');
  assert.equal(WORD2_BOOKS.teppeki.title, '鉄壁 確認テスト');
  assert.equal(word2Ranges('target-head').length,19);
  assert.equal(word2Ranges('target-derived').at(-1).label,'Section 19');
  assert.deepEqual(word2Ranges('teppeki').at(-1),{value:'10',label:'#46-50'});
  for(const range of [0,'00','1','20','x1',null]) assert.equal(isWord2Range('target-head',range),false);
  assert.equal(await readFixedWord2({},'teppeki','11'),null);
  assert.equal(await readFixedWord2({},'__proto__','01'),null);
});

test('Word II payload handles real missing-source answers without inventing a key',()=>{
  const data=make();
  assert.equal(validWord2Payload(data),true);
  data.keys.matching='-bcdefgh';
  assert.equal(validWord2Payload(data),false);
  data.keys.notes={'1':'原本に正答がありません。'};
  data.keys.excludeFromScoring=[1];
  assert.equal(validWord2Payload(data),true);
  data.choice[0][1].pop();
  assert.equal(validWord2Payload(data),false);
});

test('Word II retains complete explanatory data and ignores malformed optional details', async () => {
  const data = make();
  data.explanations = {
    contextJa: Array(4).fill('文全体の和訳。'),
    choiceJa: Array.from({length:4}, () => ({translation:'正答を入れた文の和訳。',glosses:['語義一','語義二','語義三','語義四']})),
  };
  const env = {DB:{prepare:() => ({bind:() => ({first: async () => ({payload:JSON.stringify(data)})})})}};
  assert.deepEqual(await readFixedWord2(env, 'target-head', '01'), data);
  data.explanations.choiceJa[2].glosses.pop();
  const {explanations, ...base} = data;
  assert.deepEqual(await readFixedWord2(env, 'target-head', '01'), base);
});

test('authenticated Word II reads only the ready range and rejects mismatched payloads',async()=>{
  const data=make();
  let payload=JSON.stringify(data);
  const env={DB:{prepare(sql){
    assert.match(sql,/ready = 1/);
    return{bind(book,number){
      assert.equal(book,'target-head');
      assert.equal(number,1);
      return{first:async()=>({payload})};
    }};
  }}};
  assert.deepEqual(await readFixedWord2(env,'target-head','01'),data);
  payload=JSON.stringify({...data,range:'02'});
  assert.equal(await readFixedWord2(env,'target-head','01'),null);
});

test('Target finish requires twenty distinct Word I numbers and complete answer keys', async () => {
  const data = {
    ...make(), book:'target-finish', range:'20',
    wordNumbers:Array.from({length:20}, (_, i) => 1881+i),
    explanations: {
      contextJa:Array(4).fill('和訳'),
      choiceJa:Array.from({length:4}, () => ({translation:'和訳',glosses:Array(4).fill('語義')})),
    },
  };
  assert.equal(validWord2Payload(data),true);
  assert.deepEqual(word2Ranges('target-finish').at(-1),{value:'20',label:'第20回'});
  for (const range of ['00','21','1']) assert.equal(isWord2Range('target-finish',range),false);
  for (const wordNumbers of [null, data.wordNumbers.slice(1), Array(20).fill(1), [1901,...data.wordNumbers.slice(1)]]) {
    assert.equal(validWord2Payload({...data,wordNumbers}),false);
  }
  assert.equal(validWord2Payload({...data,keys:{...data.keys,matching:'aacdefgh'}}),false);
  assert.equal(validWord2Payload({...data,explanations:null}),false);
  const env={DB:{prepare(sql){
    assert.match(sql,/fixed_target_finish_tests WHERE range_no = \? AND ready = 1/);
    return {bind(range){
      assert.equal(range,20);
      return {first:async()=>({payload:JSON.stringify(data)})};
    }};
  }}};
  assert.deepEqual(await readFixedWord2(env,'target-finish','20'),data);
});
