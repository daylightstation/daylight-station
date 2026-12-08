// @vitest-environment node
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {JsonlKnowledgeLedger} from './JsonlKnowledgeLedger.mjs';import {KnowledgeWriteAuthority} from './KnowledgeWriteAuthority.mjs';
let root,authority,ledger;const username='sample_user';
beforeEach(()=>{root=fs.mkdtempSync(path.join(os.tmpdir(),'knowledge-ledger-'));authority=new KnowledgeWriteAuthority({configuration:{enabled:true,write:true,writer_env:'fixture-prod',writer_host:'writer-fixture'},environment:'fixture-prod',hostId:'writer-fixture'});ledger=new JsonlKnowledgeLedger({rootForUser:()=>root,hostId:'writer-fixture',authority});});
afterEach(async()=>{await authority.close();fs.rmSync(root,{recursive:true,force:true});});
const prepared=()=>({username,runId:'run-one',expectedRevision:'0:empty',batch:{events:[{id:'proposal-1'}]},before:{files:{}},after:{files:{}},asOf:Date.parse('2026-11-03T15:00Z')});
describe.runIf(process.platform==='linux')('replayable knowledge ledger',()=>{
 it('deduplicates prepare and complete without duplicating proposal events',async()=>{
  await ledger.prepare(prepared());await ledger.prepare(prepared());await ledger.complete({username,runId:'run-one',revision:'1:done',asOf:prepared().asOf});await ledger.complete({username,runId:'run-one',revision:'1:done',asOf:prepared().asOf});
  const result=await ledger.read({username});expect(result.transactions).toHaveLength(1);expect(result.events).toHaveLength(2);expect(result.transactions[0].complete.revision).toBe('1:done');
 });
 it('reports a truncated final line without repairing it until the writer recovers',async()=>{
  await ledger.prepare(prepared());const file=path.join(root,'ledger/2026-11.writer-fixture.jsonl');fs.appendFileSync(file,'{"unfinished":');
  const before=fs.readFileSync(file,'utf8');const result=await ledger.read({username});expect(result.tailRepairBytes).toBeGreaterThan(0);expect(fs.readFileSync(file,'utf8')).toBe(before);
  await ledger.repair({username});expect((await ledger.read({username})).tailRepairBytes).toBe(0);
 });
 it('does not silently truncate a malformed complete ledger record',async()=>{
  await ledger.prepare(prepared());const file=path.join(root,'ledger/2026-11.writer-fixture.jsonl');fs.appendFileSync(file,'not json\n');
  await expect(ledger.read({username})).rejects.toMatchObject({code:'KNOWLEDGE_LEDGER_CORRUPT'});expect(fs.readFileSync(file,'utf8')).toContain('not json');
 });
 it('rejects a line written in an unknown ledger format',async()=>{
  const file=path.join(root,'ledger/2026-11.writer-fixture.jsonl');fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({schema:'lifelog-knowledge-ledger/v1',id:'run.prepare:old',type:'run.prepare',runId:'old',batch:{},before:{files:{}},after:{files:{}}})+'\n');
  await expect(ledger.read({username})).rejects.toMatchObject({code:'KNOWLEDGE_LEDGER_CORRUPT'});
 });
 it('rejects a retried prepare whose batch or images differ',async()=>{
  await ledger.prepare(prepared());
  await expect(ledger.prepare({...prepared(),batch:{events:[],statePatch:{changed:true}}})).rejects.toMatchObject({code:'KNOWLEDGE_RUN_CONFLICT'});
  await expect(ledger.prepare({...prepared(),after:{files:{'state.yml':{revision:1}}}})).rejects.toMatchObject({code:'KNOWLEDGE_RUN_CONFLICT'});
 });
 it('opens each month with a checkpoint so a reader folds the recent window only',async()=>{
  const image=n=>({'state.yml':{schema:'lifelog-knowledge-state/v1',revision:n,manifest:Object.fromEntries(Array.from({length:n},(_,i)=>['loop.item-'+i,{path:'loops/item-'+i+'.yml',hash:'h'+i}]))},
   ...Object.fromEntries(Array.from({length:n},(_,i)=>['loops/item-'+i+'.yml',{id:'loop.item-'+i,title:'Item '+i}]))});
  const months=['2026-08','2026-09','2026-10','2026-11'];
  for(const [i,month] of months.entries()) {
   const asOf=Date.parse(month+'-15T12:00Z'),runId='run-'+month;
   await ledger.prepare({username,runId,expectedRevision:String(i),batch:{events:[{id:'event-'+month}],upserts:[],statePatch:{}},before:{files:i?image(i):{}},after:{files:image(i+1)},asOf});
   await ledger.complete({username,runId,revision:String(i+1),asOf});
  }
  const first=line=>JSON.parse(fs.readFileSync(path.join(root,'ledger',line+'.writer-fixture.jsonl'),'utf8').split('\n')[0]);
  expect(first('2026-08').type).toBe('run.prepare');
  for(const month of months.slice(1))expect(first(month)).toMatchObject({type:'checkpoint',base:'run.prepare:run-'+months[months.indexOf(month)-1]});
  const check=async reader=>{
   const recent=await reader.read({username});
   expect(recent.transactions.map(t=>t.runId)).toEqual(['run-2026-10','run-2026-11']);expect(recent.events).toHaveLength(4);
   expect(recent.committed.eventId).toBe('run.prepare:run-2026-11');expect(recent.committed.files).toEqual(image(4));
   expect(recent.transactions[0].prepare.before.files).toEqual(image(2));expect(recent.transactions[0].prepare.after.files).toEqual(image(3));
   const all=await reader.read({username,all:true});
   expect(all.transactions.map(t=>t.runId)).toEqual(months.map(month=>'run-'+month));expect(all.transactions[1].prepare.after.files).toEqual(image(2));expect(all.committed.files).toEqual(image(4));
  };
  await check(ledger);await check(new JsonlKnowledgeLedger({rootForUser:()=>root,hostId:'writer-fixture',authority}));
  // Older months are not needed: the window still reads with them gone.
  fs.rmSync(path.join(root,'ledger/2026-08.writer-fixture.jsonl'));fs.rmSync(path.join(root,'ledger/2026-09.writer-fixture.jsonl'));
  expect((await ledger.read({username})).committed.files).toEqual(image(4));
 });
 it('reads an appended line without restarting and never returns a stale parse',async()=>{
  await ledger.prepare(prepared());expect((await ledger.read({username})).transactions[0].complete).toBeNull();
  await ledger.complete({username,runId:'run-one',revision:'1:done',asOf:prepared().asOf});
  const read=await ledger.read({username});expect(read.transactions[0].complete.revision).toBe('1:done');
  expect(()=>{read.transactions[0].prepare.batch.events.push({id:'mutated'});}).toThrow(TypeError);
 });
});
