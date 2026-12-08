// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import {spawn as realSpawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import yaml from 'js-yaml';
import * as FileIO from '#system/utils/FileIO.mjs';
import { YamlKnowledgeStore } from './YamlKnowledgeStore.mjs';
import { JsonlKnowledgeLedger } from './JsonlKnowledgeLedger.mjs';
import { KnowledgeWriteAuthority } from './KnowledgeWriteAuthority.mjs';
import { stableJson } from './knowledgeFiles.mjs';
import { loop, AS_OF } from '../../domain/knowledge/fixtures.testHelpers.mjs';
// The writer lease is a Linux kernel lock; tests that commit are skipped elsewhere.
const writer=it.runIf(process.platform==='linux');
let tmp; const resources=[]; const username='sample_user';
beforeEach(()=>{tmp=fs.mkdtempSync(path.join(os.tmpdir(),'knowledge-store-'));});
afterEach(async()=>{for(const item of resources.splice(0))await item.close();fs.rmSync(tmp,{recursive:true,force:true});});
function setup({configuration,io=FileIO,clock=()=>AS_OF,spawn}={}) {
  const rootForUser=user=>path.join(tmp,user,'lifelog','knowledge');
  const authority=new KnowledgeWriteAuthority({configuration:configuration??{enabled:true,write:true,writer_env:'fixture-prod',writer_host:'writer-fixture'},environment:'fixture-prod',hostId:'writer-fixture',spawn});
  resources.push(authority);
  const ledger=new JsonlKnowledgeLedger({rootForUser,hostId:'writer-fixture',authority,io});
  const store=new YamlKnowledgeStore({rootForUser,ledger,authority,clock,io});
  return {store,ledger,authority,root:rootForUser(username)};
}
const batch=(upserts=[loop()],statePatch={lastSweepAt:AS_OF,cursors:{journal:'source-1'}})=>({events:[{id:'event-one',type:'loop.opened',at:AS_OF}],upserts,moves:[],statePatch,previewOnly:false});
async function commit(h,{runId='run-one',data=batch()}={}) {const before=await h.store.read({username});return h.store.commit({username,expectedRevision:before.revision,runId,batch:data});}
describe('single-writer knowledge transactions',()=>{
  it('keeps a disabled or read-only read completely side-effect free',async()=>{
    const h=setup({configuration:{enabled:false,write:false}});
    expect((await h.store.read({username})).objects).toEqual({});expect(fs.existsSync(h.root)).toBe(false);
    await expect(commit(h)).rejects.toMatchObject({code:'KNOWLEDGE_WRITE_DENIED'});expect(fs.existsSync(h.root)).toBe(false);
  });
  it('never acquires authority for a preview-only batch',async()=>{
    const h=setup();await expect(commit(h,{data:{...batch(),previewOnly:true}})).rejects.toMatchObject({code:'KNOWLEDGE_PREVIEW_ONLY'});
    expect(fs.existsSync(h.root)).toBe(false);
  });
  writer('commits YAML, source cursor and ledger once across retries',async()=>{
    const h=setup();const initial=await h.store.read({username});
    const first=await h.store.commit({username,expectedRevision:initial.revision,runId:'run-one',batch:batch()});
    const again=await h.store.commit({username,expectedRevision:initial.revision,runId:'run-one',batch:batch()});
    expect(first.applied).toBe(true);expect(again.applied).toBe(false);
    const read=await h.store.read({username});expect(read.objects['loop.application-reply'].title).toBe('Sample reply');
    expect(read.state.cursors.journal).toBe('source-1');expect(read.health.available).toBe(true);
    const ledger=await h.ledger.read({username});expect(ledger.transactions).toHaveLength(1);expect(ledger.transactions[0].complete).toBeTruthy();
    expect(fs.existsSync(path.join(h.root,'loops/application-reply.yml'))).toBe(true);
  });
  writer('rejects stale revisions and detects a second independent hand edit during model work',async()=>{
    const h=setup();await commit(h);const before=await h.store.read({username});
    const file=path.join(h.root,'loops/application-reply.yml');const row=yaml.load(fs.readFileSync(file,'utf8'));row.title='User corrected title';fs.writeFileSync(file,yaml.dump(row));
    const edited=await h.store.read({username});expect(edited.objects[row.id].pinned).toContain('title');
    expect(edited.objects[row.id].user_edits).toContainEqual(expect.objectContaining({path:'title',by:'user_edit'}));
    await expect(h.store.commit({username,expectedRevision:before.revision,runId:'stale-model',batch:batch()})).rejects.toMatchObject({code:'STALE_KNOWLEDGE_REVISION'});
    row.loop.due='2026-12-01';fs.writeFileSync(file,yaml.dump(row));
    await expect(h.store.commit({username,expectedRevision:edited.revision,runId:'second-stale',batch:batch()})).rejects.toMatchObject({code:'STALE_KNOWLEDGE_REVISION'});
    const fresh=await h.store.read({username});await h.store.commit({username,expectedRevision:fresh.revision,runId:'preserve-edits',batch:batch([], {lastSweepAt:AS_OF})});
    const final=await h.store.read({username});expect(final.objects[row.id]).toMatchObject({title:'User corrected title',loop:{due:'2026-12-01'}});
    expect(final.objects[row.id].pinned).toEqual(expect.arrayContaining(['title','loop.due']));
  });
  writer.each([1,2,3,4])('recovers exactly once after YAML write checkpoint %s',async checkpoint=>{
    let writes=0,crashed=false;
    const io={...FileIO,saveYamlToPathAtomic(...args){FileIO.saveYamlToPathAtomic(...args);if(!crashed&&++writes===checkpoint){crashed=true;throw Error('simulated process crash');}}};
    const h=setup({io});const second=loop({id:'loop.second'});
    await expect(commit(h,{data:batch([loop(),second])})).rejects.toThrow('simulated process crash');
    expect((await h.store.read({username})).health.available).toBe(false);
    await h.store.recover({username});const recovered=await h.store.read({username});
    expect(Object.keys(recovered.objects).sort()).toEqual(['loop.application-reply','loop.second']);expect(recovered.state.cursors.journal).toBe('source-1');
    const bytes=fs.readFileSync(path.join(h.root,'ledger/2026-11.writer-fixture.jsonl'),'utf8');
    await h.store.recover({username});expect(fs.readFileSync(path.join(h.root,'ledger/2026-11.writer-fixture.jsonl'),'utf8')).toBe(bytes);
    expect((await h.ledger.read({username})).transactions).toHaveLength(1);
  });
  writer('recovers a durable state written before the completion marker',async()=>{
    const h=setup();const complete=h.ledger.complete.bind(h.ledger);let fail=true;
    h.ledger.complete=async args=>{if(fail){fail=false;throw Error('before complete');}return complete(args);};
    await expect(commit(h)).rejects.toThrow('before complete');expect((await h.store.read({username})).health.recovering).toBe(true);
    await h.store.recover({username});expect((await h.store.read({username})).health.available).toBe(true);
    expect((await h.ledger.read({username})).transactions).toHaveLength(1);
  });
  writer('treats a failed acknowledgement after complete as a retry, not another transaction',async()=>{
    const h=setup();const complete=h.ledger.complete.bind(h.ledger);let fail=true;
    h.ledger.complete=async args=>{const result=await complete(args);if(fail){fail=false;throw Error('after complete');}return result;};
    await expect(commit(h)).rejects.toThrow('after complete');expect((await commit(h)).applied).toBe(false);
    expect((await h.ledger.read({username})).transactions).toHaveLength(1);
  });
  writer('preserves an edit made during a crash instead of overwriting it during recovery',async()=>{
    let failed=false;const io={...FileIO,saveYamlToPathAtomic(...args){FileIO.saveYamlToPathAtomic(...args);if(!failed){failed=true;throw Error('crash');}}};
    const h=setup({io});await expect(commit(h)).rejects.toThrow('crash');
    const file=path.join(h.root,'loops/application-reply.yml');const object=yaml.load(fs.readFileSync(file,'utf8'));object.title='Edited during crash';fs.writeFileSync(file,yaml.dump(object));
    await expect(h.store.recover({username})).rejects.toMatchObject({code:'KNOWLEDGE_RECOVERY_CONFLICT'});
    expect(yaml.load(fs.readFileSync(file,'utf8')).title).toBe('Edited during crash');expect((await h.store.read({username})).health.available).toBe(false);
  });
  writer('ignores conflicted copies for canonical data while blocking all mutation',async()=>{
    const h=setup();await commit(h);fs.writeFileSync(path.join(h.root,'loops/application-reply (writer conflicted copy).yml'),'bad: copy');
    const current=await h.store.read({username});expect(current.objects['loop.application-reply'].title).toBe('Sample reply');expect(current.health.conflicted).toBe(true);
    await expect(commit(h,{runId:'blocked'})).rejects.toMatchObject({code:'KNOWLEDGE_UNAVAILABLE'});
  });
  writer.each(['bad yaml','removed evidence','changed id'])('blocks %s without destroying original ledger evidence',async kind=>{
    const h=setup();await commit(h);const file=path.join(h.root,'loops/application-reply.yml');const doc=yaml.load(fs.readFileSync(file,'utf8'));
    if(kind==='removed evidence')doc.evidence=[];if(kind==='changed id')doc.id='loop.replaced';fs.writeFileSync(file,kind==='bad yaml'?'[invalid':yaml.dump(doc));
    expect((await h.store.read({username})).health.available).toBe(false);expect((await h.ledger.read({username})).transactions).toHaveLength(1);
  });
  writer('moves closed loops and reopens them without changing identity',async()=>{
    const h=setup();await commit(h);const closed=loop({status:'answered',closedOn:'2026-11-03'});
    await commit(h,{runId:'close',data:batch([closed])});expect(fs.existsSync(path.join(h.root,'closed/2026/application-reply.yml'))).toBe(true);expect(fs.existsSync(path.join(h.root,'loops/application-reply.yml'))).toBe(false);
    await commit(h,{runId:'reopen',data:batch([loop()])});expect(fs.existsSync(path.join(h.root,'loops/application-reply.yml'))).toBe(true);expect(fs.existsSync(path.join(h.root,'closed/2026/application-reply.yml'))).toBe(false);
  });
  it('rejects traversal in users and object identities before creating outside paths',async()=>{
    const h=setup();await expect(h.store.read({username:'../outside'})).rejects.toMatchObject({code:'INVALID_KNOWLEDGE_USER'});
    await expect(commit(h,{data:batch([loop({id:'loop.../outside'})])})).rejects.toThrow();expect(fs.existsSync(path.join(tmp,'outside'))).toBe(false);
  });
});

describe('recovery and hand-edit edge cases',()=>{
 writer('recovers an interrupted archive move before the updated object image is saved',async()=>{
  let fail=false;const io={...FileIO,renameFile(...args){FileIO.renameFile(...args);if(fail){fail=false;throw Error('after rename');}}};
  const h=setup({io});await commit(h);fail=true;
  await expect(commit(h,{runId:'close-crash',data:batch([loop({status:'answered',closedOn:'2026-11-03'})])})).rejects.toThrow('after rename');
  await h.store.recover({username});const snapshot=await h.store.read({username});expect(snapshot.health.available).toBe(true);expect(snapshot.objects['loop.application-reply'].status).toBe('answered');
  expect(fs.existsSync(path.join(h.root,'loops/application-reply.yml'))).toBe(false);expect(fs.existsSync(path.join(h.root,'closed/2026/application-reply.yml'))).toBe(true);
 });
 writer('blocks a malformed state file without guessing replacement state',async()=>{
  const h=setup();await commit(h);fs.writeFileSync(path.join(h.root,'state.yml'),'[bad');
  expect((await h.store.read({username})).health.available).toBe(false);expect(fs.readFileSync(path.join(h.root,'state.yml'),'utf8')).toBe('[bad');
 });
 writer('never overwrites a newly auto-pinned field even with a fresh revision',async()=>{
  const h=setup();await commit(h);const file=path.join(h.root,'loops/application-reply.yml');const doc=yaml.load(fs.readFileSync(file,'utf8'));doc.title='User title';fs.writeFileSync(file,yaml.dump(doc));
  const fresh=await h.store.read({username});const stale=structuredClone(fresh.objects[doc.id]);stale.title='Sample reply';await expect(h.store.commit({username,expectedRevision:fresh.revision,runId:'overwrite-pin',batch:batch([stale])})).rejects.toMatchObject({code:'KNOWLEDGE_PINNED_FIELD'});
  expect(yaml.load(fs.readFileSync(file,'utf8')).title).toBe('User title');
 });
 writer('preserves explicit evidence retraction while appending later evidence',async()=>{
  const h=setup();await commit(h);const file=path.join(h.root,'loops/application-reply.yml');const doc=yaml.load(fs.readFileSync(file,'utf8'));doc.evidence[0].retracted=true;fs.writeFileSync(file,yaml.dump(doc));
  const fresh=await h.store.read({username});const next=structuredClone(fresh.objects[doc.id]);next.evidence.push({ref:'journalist:msg:new',date:'2026-11-03',quote:'I am still waiting',source:'user'});
  await h.store.commit({username,expectedRevision:fresh.revision,runId:'append-evidence',batch:batch([next])});
  expect((await h.store.read({username})).objects[doc.id].evidence).toEqual([expect.objectContaining({retracted:true}),expect.objectContaining({ref:'journalist:msg:new'})]);
 });
 writer('treats alias names as dictionary data, including prototype-shaped names',async()=>{
  const h=setup();const person={...loop(),id:'person.sample',kind:'person',status:'active',names:['__proto__'],aliases:[]};
  await commit(h,{data:batch([person])});const read=await h.store.read({username});
  expect(read.health.available).toBe(true);expect(Object.hasOwn(read.roster.aliases,'__proto__')).toBe(true);expect(read.roster.aliases.__proto__).toEqual(['person.sample']);
 });
});

writer('keeps direct-edit identity stable while the injected clock advances between read and commit',async()=>{
 let now=AS_OF;const h=setup({clock:()=>now++});await commit(h);const file=path.join(h.root,'loops/application-reply.yml');const doc=yaml.load(fs.readFileSync(file,'utf8'));doc.title='Edited title';fs.writeFileSync(file,yaml.dump(doc));
 const read=await h.store.read({username});const updated=structuredClone(read.objects[doc.id]);updated.evidence.push({ref:'journalist:msg:later',quote:'Still waiting',date:'2026-11-03',source:'user'});
 await h.store.commit({username,expectedRevision:read.revision,runId:'later-clock',batch:batch([updated])});expect((await h.store.read({username})).objects[doc.id].title).toBe('Edited title');
});
writer('does not trust hand-edited alias projections as confirmed people',async()=>{
 const h=setup();await commit(h);const file=path.join(h.root,'roster.yml');fs.writeFileSync(file,yaml.dump({schema:'lifelog-knowledge-roster/v1',aliases:{unverified:['person.unknown']}}));
 expect((await h.store.read({username})).health.available).toBe(false);
});

it.runIf(process.platform==='linux')('marks the writer view unhealthy immediately when its kernel lease is lost',async()=>{
 let child;const h=setup({spawn:(...args)=>(child=realSpawn(...args))});await commit(h);
 const ended=once(child,'exit');child.kill('SIGTERM');await ended;
 try{expect((await h.store.read({username})).health.available).toBe(false);}finally{child.stdin.end();}
});
writer('preserves a third file image edited after durable prepare during a normal state-only commit',async()=>{
 const h=setup();await commit(h);const prepare=h.ledger.prepare.bind(h.ledger),file=path.join(h.root,'loops/application-reply.yml');
 h.ledger.prepare=async input=>{const result=await prepare(input);const row=yaml.load(fs.readFileSync(file,'utf8'));row.title='User edit after prepare';fs.writeFileSync(file,yaml.dump(row));return result;};
 await expect(commit(h,{runId:'after-prepare-edit',data:batch([],{lastSweepAt:AS_OF+1})})).rejects.toMatchObject({code:'KNOWLEDGE_WRITE_CONFLICT'});
 expect(yaml.load(fs.readFileSync(file,'utf8')).title).toBe('User edit after prepare');expect((await h.store.read({username})).health.available).toBe(false);
 await expect(h.store.recover({username})).rejects.toMatchObject({code:'KNOWLEDGE_RECOVERY_CONFLICT'});
 expect(yaml.load(fs.readFileSync(file,'utf8')).title).toBe('User edit after prepare');
});
writer('fails closed when an acknowledged ask shard disappears instead of adopting lost history',async()=>{
 const h=setup(),ask={id:'ask-one',askDate:'2026-11-03',objectId:'loop.application-reply',channel:'morning',arm:'knowledge',botMessageId:'99',deliveredAt:AS_OF};
 await commit(h,{data:batch([loop()],{lastSweepAt:AS_OF,asks:[ask]})});fs.unlinkSync(path.join(h.root,'asks/2026-11-03.yml'));
 expect((await h.store.read({username})).health).toMatchObject({available:false,reason:'KNOWLEDGE_ASKS_REMOVED'});
 await expect(commit(h,{runId:'cannot-adopt-missing',data:batch([])})).rejects.toMatchObject({code:'KNOWLEDGE_ASKS_REMOVED'});
});

describe('delta ledger',()=>{
 const ledgerFile=h=>path.join(h.root,'ledger/2026-11.writer-fixture.jsonl');
 const lines=h=>fs.readFileSync(ledgerFile(h),'utf8').split('\n').filter(Boolean);
 const lastPrepare=h=>lines(h).filter(line=>JSON.parse(line).type==='run.prepare').at(-1);
 const many=count=>Array.from({length:count},(_,i)=>loop({id:'loop.item-'+i,title:'Item '+i}));
 async function restart(h){await h.authority.close();return setup();}
 async function oneChangeLine(count) {
  const h=setup();await commit(h,{runId:'seed',data:batch(many(count))});
  await commit(h,{runId:'change',data:batch([loop({id:'loop.item-0',title:'Item 0 changed'})],{lastSweepAt:AS_OF+1})});
  const line=lastPrepare(h),history=await h.ledger.read({username});
  const full=JSON.stringify(history.transactions.at(-1).prepare.after.files).length;
  await h.authority.close();fs.rmSync(path.join(tmp,username),{recursive:true,force:true});
  return {bytes:Buffer.byteLength(line),full};
 }
 writer('records a one-object change in a line whose size does not depend on the size of the tree',async()=>{
  const small=await oneChangeLine(5),large=await oneChangeLine(150);
  expect(large.full).toBeGreaterThan(small.full*10);
  expect(Math.abs(large.bytes-small.bytes)).toBeLessThan(64);
  expect(large.bytes).toBeLessThan(large.full/10);
 });
 writer('recovers an incomplete transaction recorded as a delta on earlier transactions',async()=>{
  let crash=false;const io={...FileIO,saveYamlToPathAtomic(...args){FileIO.saveYamlToPathAtomic(...args);if(crash){crash=false;throw Error('simulated process crash');}}};
  const h=setup({io});await commit(h,{runId:'seed',data:batch(many(4))});await commit(h,{runId:'second',data:batch([],{lastSweepAt:AS_OF+1})});
  crash=true;
  await expect(commit(h,{runId:'crashed',data:batch([loop({id:'loop.item-1',title:'Changed'}),loop({id:'loop.added'})],{lastSweepAt:AS_OF+2})})).rejects.toThrow('simulated process crash');
  expect((await h.store.read({username})).health.recovering).toBe(true);
  const pending=(await h.ledger.read({username})).transactions.find(t=>!t.complete);
  expect(Object.keys(pending.prepare.before.files).sort()).toEqual(['loops/item-0.yml','loops/item-1.yml','loops/item-2.yml','loops/item-3.yml','roster.yml','state.yml']);
  expect(pending.prepare.after.files['loops/item-1.yml'].title).toBe('Changed');expect(pending.prepare.after.files['loops/item-2.yml'].title).toBe('Item 2');
  expect(Object.keys(pending.prepare.delta.after.files).sort()).toEqual(['loops/added.yml','loops/item-1.yml']);
  const fresh=await restart(h);
  expect(await fresh.store.recover({username})).toEqual({applied:1});const recovered=await fresh.store.read({username});
  expect(recovered.health.available).toBe(true);expect(recovered.objects['loop.item-1'].title).toBe('Changed');expect(recovered.objects['loop.added']).toBeTruthy();
  expect(recovered.objects['loop.item-2'].title).toBe('Item 2');expect(recovered.state.lastSweepAt).toBe(AS_OF+2);
  expect(await fresh.store.recover({username})).toEqual({applied:0});
 });
 writer('refuses to recover a delta transaction over a file edited by hand that the transaction did not touch',async()=>{
  let crash=false;const io={...FileIO,saveYamlToPathAtomic(...args){FileIO.saveYamlToPathAtomic(...args);if(crash){crash=false;throw Error('simulated process crash');}}};
  const h=setup({io});await commit(h,{runId:'seed',data:batch(many(3))});crash=true;
  await expect(commit(h,{runId:'crashed',data:batch([loop({id:'loop.item-1',title:'Changed'})])})).rejects.toThrow('simulated process crash');
  const file=path.join(h.root,'loops/item-2.yml');const doc=yaml.load(fs.readFileSync(file,'utf8'));doc.title='Edited by hand';fs.writeFileSync(file,yaml.dump(doc));
  await expect(h.store.recover({username})).rejects.toMatchObject({code:'KNOWLEDGE_RECOVERY_CONFLICT'});
  expect(yaml.load(fs.readFileSync(file,'utf8')).title).toBe('Edited by hand');
 });
 writer('still detects a hand edit between transactions, after a restart, and journals it in the next before image',async()=>{
  let h=setup();await commit(h,{runId:'seed',data:batch(many(3))});await commit(h,{runId:'second',data:batch([loop({id:'loop.item-2',title:'Item 2 again'})],{lastSweepAt:AS_OF+1})});
  h=await restart(h);
  const file=path.join(h.root,'loops/item-0.yml');const doc=yaml.load(fs.readFileSync(file,'utf8'));doc.title='Corrected by hand';fs.writeFileSync(file,yaml.dump(doc));
  const edited=await h.store.read({username});expect(edited.health.available).toBe(true);
  expect(edited.objects['loop.item-0'].pinned).toContain('title');
  expect(edited.objects['loop.item-0'].user_edits).toContainEqual(expect.objectContaining({path:'title',before:'Item 0',after:'Corrected by hand',by:'user_edit'}));
  await h.store.commit({username,expectedRevision:edited.revision,runId:'after-edit',batch:batch([],{lastSweepAt:AS_OF+2})});
  const prepare=(await h.ledger.read({username})).transactions.at(-1).prepare;
  expect(Object.keys(prepare.delta.before.files)).toEqual(['loops/item-0.yml']);
  expect(prepare.before.files['loops/item-0.yml']).toMatchObject({title:'Corrected by hand',pinned:[]});
  expect(prepare.after.files['loops/item-0.yml']).toMatchObject({title:'Corrected by hand',pinned:['title']});
  expect(prepare.batch.events.filter(event=>event.type==='user_edit')).toHaveLength(1);
  // The earlier pin survives a second hand edit measured against the reconstructed image.
  h=await restart(h);const again=yaml.load(fs.readFileSync(file,'utf8'));again.loop.due='2026-12-01';fs.writeFileSync(file,yaml.dump(again));
  expect((await h.store.read({username})).objects['loop.item-0'].pinned).toEqual(expect.arrayContaining(['title','loop.due']));
  fs.writeFileSync(path.join(h.root,'state.yml'),yaml.dump({...yaml.load(fs.readFileSync(path.join(h.root,'state.yml'),'utf8')),lastSweepAt:1}));
  expect((await h.store.read({username})).health).toMatchObject({available:false,reason:'KNOWLEDGE_STATE_EDIT'});
 });
 writer('round-trips a closure move and a reopen through the journal',async()=>{
  let h=setup();await commit(h,{runId:'seed',data:batch(many(2))});
  await commit(h,{runId:'close',data:batch([loop({id:'loop.item-0',title:'Item 0',status:'answered',closedOn:'2026-11-03'})])});
  h=await restart(h);let history=await h.ledger.read({username});const closed=history.transactions.at(-1).prepare;
  expect(closed.delta.after.removed).toEqual(['loops/item-0.yml']);expect(Object.keys(closed.delta.after.files)).toEqual(['closed/2026/item-0.yml']);
  expect(Object.keys(closed.before.files)).toContain('loops/item-0.yml');expect(Object.keys(closed.after.files)).not.toContain('loops/item-0.yml');
  expect(closed.after.files['closed/2026/item-0.yml'].status).toBe('answered');
  const snapshot=await h.store.read({username});expect(snapshot.health.available).toBe(true);expect(snapshot.objects['loop.item-0'].status).toBe('answered');
  await h.store.commit({username,expectedRevision:snapshot.revision,runId:'reopen',batch:batch([loop({id:'loop.item-0',title:'Item 0'})])});
  h=await restart(h);history=await h.ledger.read({username});
  expect(Object.keys(history.committed.files).sort()).toEqual(['loops/item-0.yml','loops/item-1.yml','roster.yml','state.yml']);
  expect(fs.existsSync(path.join(h.root,'closed/2026/item-0.yml'))).toBe(false);expect((await h.store.read({username})).health.available).toBe(true);
 });
 writer('reconstructs the same revision and committed image after a restart',async()=>{
  const ask={id:'ask-one',askDate:'2026-11-03',objectId:'loop.item-0',channel:'morning',arm:'knowledge',botMessageId:'99',deliveredAt:AS_OF};
  const person={...loop(),id:'person.sample',kind:'person',status:'active',names:['Sample','__proto__'],aliases:[]};
  let h=setup();await commit(h,{runId:'seed',data:batch(many(3),{lastSweepAt:AS_OF,processedProposalIds:['p1','p2'],selections:{a:{id:'a'}}})});
  await commit(h,{runId:'people',data:batch([person],{asks:[ask],processedProposalIds:['p1','p2','p3'],selections:{a:{id:'a'},b:{id:'b'}}})});
  await commit(h,{runId:'close',data:batch([loop({id:'loop.item-1',title:'Item 1',status:'dropped',closedOn:'2026-11-03'})],{selections:{b:{id:'b',done:true}},lastSweepAt:null})});
  const before=await h.store.read({username});expect(before.health.available).toBe(true);
  const stored=JSON.parse(lastPrepare(h)).delta.after.patches['state.yml'];
  expect(stored.sub.selections).toEqual({unset:['a'],sub:{b:{set:{done:true}}}});expect(stored.set.processedProposalIds).toBeUndefined();
  expect(JSON.parse(lines(h).filter(line=>JSON.parse(line).runId==='people')[0]).delta.after.patches['state.yml'].append).toEqual({processedProposalIds:['p3']});
  h=await restart(h);const after=await h.store.read({username});
  expect(after.revision).toBe(before.revision);expect(after).toEqual(before);
  const committed=(await h.ledger.read({username})).committed.files;const disk={};
  for(const relative of Object.keys(committed))disk[relative]=yaml.load(fs.readFileSync(path.join(h.root,relative),'utf8'),{schema:yaml.JSON_SCHEMA});
  expect(stableJson(committed)).toBe(stableJson(disk));
  expect(Object.hasOwn(committed['roster.yml'].aliases,'__proto__')).toBe(true);
  await h.store.commit({username,expectedRevision:after.revision,runId:'after-restart',batch:batch([],{lastSweepAt:AS_OF+5})});
  expect((await h.store.read({username})).health.available).toBe(true);
 });
});
