// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {applyDelta,applyPatch,diffImage,diffValue,validDelta} from './knowledgeLedgerDelta.mjs';
import {stableJson} from './knowledgeFiles.mjs';
const fold=(base,delta)=>Object.fromEntries(applyDelta(new Map(Object.entries(base)),JSON.parse(JSON.stringify(delta))));
const object=(id,title)=>({id,title,evidence:[{ref:'r',quote:'q'}]});
const state=(revision,ids,extra={})=>({schema:'lifelog-knowledge-state/v1',revision,manifest:Object.fromEntries(ids.map(id=>[id,{path:'loops/'+id+'.yml',hash:'hash-'+id+'-'+revision,lastWriteEventId:'e'+revision}])),...extra});
describe('ledger image deltas',()=>{
 it('records only changed, added and removed paths and folds back to the exact image',()=>{
  const base={'state.yml':state(1,['a','b','c']),'roster.yml':{schema:'r',aliases:{}},'loops/a.yml':object('a','A'),'loops/b.yml':object('b','B'),'loops/c.yml':object('c','C')};
  const target={...base,'state.yml':{...state(1,['a','b','c']),revision:2,manifest:{...base['state.yml'].manifest,b:{path:'closed/2026/b.yml',hash:'new',lastWriteEventId:'e2'}}},'closed/2026/b.yml':object('b','B closed')};
  delete target['loops/b.yml'];
  const delta=diffImage(base,target);
  expect(Object.keys(delta.files)).toEqual(['closed/2026/b.yml']);expect(delta.removed).toEqual(['loops/b.yml']);
  expect(delta.patches['state.yml']).toEqual({set:{revision:2},sub:{manifest:{sub:{b:{set:{path:'closed/2026/b.yml',hash:'new',lastWriteEventId:'e2'}}}}}});
  expect(stableJson(fold(base,delta))).toBe(stableJson(target));
  expect(diffImage(base,base)).toEqual({});expect(fold(base,{})).toEqual(base);
 });
 it('keeps the delta the same size however many untouched objects the image holds',()=>{
  const size=count=>{
   const ids=Array.from({length:count},(_,i)=>'item-'+i);
   const base={'state.yml':state(1,ids),...Object.fromEntries(ids.map(id=>['loops/'+id+'.yml',object(id,id)]))};
   const target={...base,'loops/item-0.yml':object('item-0','changed'),'state.yml':{...base['state.yml'],revision:2,manifest:{...base['state.yml'].manifest,'item-0':{path:'loops/item-0.yml',hash:'changed',lastWriteEventId:'e2'}}}};
   return JSON.stringify(diffImage(base,target)).length;
  };
  expect(size(1000)).toBe(size(3));
 });
 it('patches nested mappings, appended lists, dropped keys and prototype-shaped names as data',()=>{
  const before={ids:['p1','p2'],reviews:[{id:1},{id:2}],selections:{a:{id:'a'},b:{id:'b'}},aliases:Object.assign(Object.create(null),{sam:['person.sam']}),gone:1,kept:null};
  const aliases=Object.create(null);aliases.sam=['person.sam'];aliases.__proto__=['person.proto'];
  const after={ids:['p1','p2','p3'],reviews:[{id:2}],selections:{b:{id:'b',done:true}},aliases,kept:null,added:undefined,fresh:{deep:[1]}};
  const patch=JSON.parse(JSON.stringify(diffValue(before,after)));
  expect(patch.append).toEqual({ids:['p3']});expect(patch.unset).toEqual(['gone']);expect(patch.set.reviews).toEqual([{id:2}]);
  expect(patch.sub.selections).toEqual({unset:['a'],sub:{b:{set:{done:true}}}});
  const result=applyPatch(JSON.parse(JSON.stringify(before)),patch);
  expect(stableJson(result)).toBe(stableJson(after));
  expect(Object.hasOwn(result.aliases,'__proto__')).toBe(true);expect(result.aliases.__proto__).toEqual(['person.proto']);expect(Object.getPrototypeOf(result.aliases)).toBe(Object.prototype);
 });
 it('treats an undefined value as an absent key or file',()=>{
  expect(diffImage({'roster.yml':{a:1}},{'roster.yml':undefined})).toEqual({removed:['roster.yml']});
  expect(diffImage({'state.yml':{a:1,b:2}},{'state.yml':{a:1,b:undefined}})).toEqual({patches:{'state.yml':{unset:['b']}}});
 });
 it('fails closed on a patch that does not fit the image it is applied to',()=>{
  expect(()=>fold({},{patches:{'state.yml':{set:{a:1}}}})).toThrow('KNOWLEDGE_LEDGER_CORRUPT');
  expect(()=>applyPatch({list:1},{append:{list:[2]}})).toThrow('KNOWLEDGE_LEDGER_CORRUPT');
  expect(()=>applyPatch({a:1},{sub:{a:{set:{b:1}}}})).toThrow('KNOWLEDGE_LEDGER_CORRUPT');
  expect(validDelta({files:{},removed:['a']})).toBe(true);expect(validDelta({removed:'a'})).toBe(false);expect(validDelta({files:[]})).toBe(false);expect(validDelta(null)).toBe(false);
 });
});
