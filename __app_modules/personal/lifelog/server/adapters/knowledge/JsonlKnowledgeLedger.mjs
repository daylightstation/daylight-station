/**
 * Durable, per-host prepare/complete journal. A reader never repairs its tail.
 *
 * A prepare line records only what the transaction changes, as a delta against
 * the committed image it was prepared on (`base`); see knowledgeLedgerDelta.mjs.
 * The first line of each new monthly file is a checkpoint holding the whole
 * committed image, so a reader needs the current and the previous month only.
 * read() folds the deltas back into the complete before/after images callers use.
 */
import path from 'node:path';
import * as FileIO from '#system/utils/FileIO.mjs';
import {createLogger} from '#system/logging/logger.mjs';
import {IKnowledgeLedger} from '../../application/knowledge/ports/IKnowledgeLedger.mjs';
import {assertUsername,knowledgeError,same,fileHash} from './knowledgeFiles.mjs';
import {diffImage,applyDelta,validDelta} from './knowledgeLedgerDelta.mjs';

export const LEDGER_SCHEMA='lifelog-knowledge-ledger/v2';
const LEDGER_FILE=/^(\d{4}-\d{2})\.[a-z0-9._-]+\.jsonl$/i;
const corrupt=()=>knowledgeError('KNOWLEDGE_LEDGER_CORRUPT');
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function deepFreeze(value) {
  if(value!==null&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const item of Object.values(value))deepFreeze(item);}
  return value;
}
function validEvent(event) {
  if(!plain(event)||event.schema!==LEDGER_SCHEMA||typeof event.id!=='string'||!event.id)return false;
  if(event.type==='checkpoint')return (event.base===null||typeof event.base==='string')&&plain(event.files);
  if(typeof event.runId!=='string'||!event.runId)return false;
  if(event.type==='run.complete')return true;
  return event.type==='run.prepare'&&(event.base===null||typeof event.base==='string')&&plain(event.batch)&&plain(event.delta)&&validDelta(event.delta.before)&&validDelta(event.delta.after);
}
/** The part of a batch kept verbatim. Upserts and the state patch are already in the after image. */
function journaledBatch(batch) {
  const {upserts,statePatch,...kept}=batch;
  return {batch:kept,digest:fileHash(batch),wrote:{objects:(upserts??[]).map(object=>object?.id),state:Object.keys(statePatch??{})}};
}

export class JsonlKnowledgeLedger extends IKnowledgeLedger {
  #rootForUser;#hostId;#authority;#io;#logger;#parsed=new Map();
  constructor({rootForUser,hostId,authority,io=FileIO,logger=createLogger({source:'backend',app:'lifelog',module:'knowledge'})}) {super();if(typeof rootForUser!=='function'||!authority?.assertWriter||!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(hostId??''))throw new TypeError('Invalid knowledge ledger dependencies');this.#rootForUser=rootForUser;this.#hostId=hostId;this.#authority=authority;this.#io=io;this.#logger=logger;}
  #root(username){assertUsername(username);return this.#rootForUser(username);}

  /** Parsed lines of one file, reused until the file's size or modification time changes. */
  #parse(file,{keep}) {
    const stat=this.#io.getFileStats(file);const key=[stat.size,stat.mtimeMs,stat.ino].join(':');
    const hit=this.#parsed.get(file);if(hit?.key===key)return hit;
    const text=this.#io.readTextFromPath(file);const last=text.lastIndexOf('\n');
    const complete=last<0?'':text.slice(0,last+1);const tail=text.slice(last+1);const events=[];
    for(const line of complete.split('\n').filter(Boolean)) {
      let event;try{event=JSON.parse(line);}catch{throw corrupt();}
      if(!validEvent(event))throw corrupt();
      events.push(deepFreeze(event));
    }
    const entry={key,events,tail:tail?{file,length:Buffer.byteLength(complete),bytes:Buffer.byteLength(tail)}:null};
    if(keep)this.#parsed.set(file,entry);
    return entry;
  }
  /**
   * The files a reader needs: everything from the newest earlier month whose
   * files all open with a checkpoint. The current month is never the start, so
   * at least one whole earlier month of transactions stays visible.
   */
  #window(dir,all) {
    const names=this.#io.listEntries(dir).filter(name=>LEDGER_FILE.test(name)).sort();
    const months=[...new Set(names.map(name=>name.slice(0,7)))];const selected=[];let bounded=false;
    for(let i=months.length-1;i>=0&&!bounded;i--) {
      const files=names.filter(name=>name.slice(0,7)===months[i]).map(name=>{const file=path.join(dir,name);return {file,...this.#parse(file,{keep:!all})};});
      selected.unshift(...files);
      bounded=!all&&i<months.length-1&&files.every(entry=>entry.events[0]?.type==='checkpoint');
    }
    if(!all)for(const file of [...this.#parsed.keys()])if(path.dirname(file)===dir&&!selected.some(entry=>entry.file===file))this.#parsed.delete(file);
    return {selected,bounded};
  }
  /**
   * @returns {{events,transactions,committed,tailRepairBytes,tailRepairs}}
   *   transactions[].prepare.before.files / .after.files are complete images.
   *   committed is the image the store must currently match: {eventId,files} or null.
   *   Pass all:true to read every month instead of the recent window.
   */
  async read({username,all=false}) {
    const dir=path.join(this.#root(username),'ledger');
    const {selected,bounded}=this.#window(dir,all);
    try{return this.#fold(selected);}
    catch(error){if(!bounded||error.code!=='KNOWLEDGE_LEDGER_CORRUPT')throw error;return this.#fold(this.#window(dir,true).selected);}
  }
  #fold(selected) {
    const byId=new Map();const checkpoints=new Map();const transactions=new Map();const events=[];const tailRepairs=[];let lastCheckpoint=null;
    for(const entry of selected) {
      if(entry.tail)tailRepairs.push(entry.tail);
      for(const raw of entry.events) {
        const duplicate=byId.get(raw.id);
        if(duplicate){if(!same(duplicate,raw))throw knowledgeError('KNOWLEDGE_LEDGER_CONFLICT');continue;}
        byId.set(raw.id,raw);
        if(raw.type==='checkpoint'){checkpoints.set(raw.base,raw);lastCheckpoint=raw;continue;}
        const txn=transactions.get(raw.runId)??{runId:raw.runId,prepare:null,complete:null};
        if(raw.type==='run.prepare'){if(raw.id!=='run.prepare:'+raw.runId)throw corrupt();txn.prepare=raw;}else txn.complete=raw;
        transactions.set(raw.runId,txn);events.push(raw);
      }
    }
    const memo=new Map();
    // Complete image a prepare was based on, then with one side of its own delta applied.
    const afterOf=prepare=>{
      if(memo.has(prepare.id))return memo.get(prepare.id);
      const chain=[];let cursor=prepare,start;
      for(;;) {
        chain.push(cursor);
        if(cursor.base===null){start={};break;}
        if(memo.has(cursor.base)){start=memo.get(cursor.base);break;}
        if(checkpoints.has(cursor.base)){start=checkpoints.get(cursor.base).files;break;}
        cursor=byId.get(cursor.base);
        if(cursor?.type!=='run.prepare'||chain.length>byId.size)throw corrupt();
      }
      const image=new Map(Object.entries(start));
      for(const step of chain.reverse())applyDelta(image,step.delta.after);
      const files=Object.fromEntries(image);memo.set(prepare.id,files);return files;
    };
    const baseOf=prepare=>{
      if(prepare.base===null)return {};
      if(checkpoints.has(prepare.base))return checkpoints.get(prepare.base).files;
      const base=byId.get(prepare.base);if(base?.type!=='run.prepare')throw corrupt();
      return afterOf(base);
    };
    const lazy=compute=>{let files;return Object.defineProperty({},'files',{enumerable:true,get:()=>files??=compute()});};
    const view=new Map();
    const expand=raw=>{
      if(raw.type!=='run.prepare')return raw;
      if(!view.has(raw.id))view.set(raw.id,{...raw,before:lazy(()=>Object.fromEntries(applyDelta(new Map(Object.entries(baseOf(raw))),raw.delta.before))),after:lazy(()=>afterOf(raw))});
      return view.get(raw.id);
    };
    const list=[...transactions.values()];
    if(list.some(txn=>!txn.prepare))throw corrupt();
    if(list.some(({prepare})=>prepare.base!==null&&!checkpoints.has(prepare.base)&&byId.get(prepare.base)?.type!=='run.prepare'))throw corrupt();
    const result={events:events.map(expand),transactions:list.map(txn=>({runId:txn.runId,prepare:expand(txn.prepare),complete:txn.complete})),
      tailRepairBytes:tailRepairs.reduce((n,r)=>n+r.bytes,0),tailRepairs};
    const last=[...result.transactions].reverse().find(txn=>txn.complete);
    result.committed=last?{eventId:last.prepare.id,get files(){return last.prepare.after.files;}}:lastCheckpoint?{eventId:lastCheckpoint.base,files:lastCheckpoint.files}:null;
    return result;
  }
  async #append(username,events,asOf) {
    const root=this.#root(username);await this.#authority.assertWriter({root});
    this.#io.appendTextFile(this.#file(root,asOf),events.map(event=>JSON.stringify({schema:LEDGER_SCHEMA,...event})+'\n').join(''),{durable:true});
  }
  #file(root,asOf) {
    if(!Number.isFinite(asOf))throw knowledgeError('INVALID_KNOWLEDGE_TIME');
    return path.join(root,'ledger',new Date(asOf).toISOString().slice(0,7)+'.'+this.#hostId+'.jsonl');
  }
  async prepare({username,runId,expectedRevision,batch,before,after,asOf}) {
    const history=await this.read({username});const existing=history.transactions.find(t=>t.runId===runId);
    const journaled=journaledBatch(batch);
    if(existing){if(existing.prepare.digest!==journaled.digest||!same(existing.prepare.before.files,before.files)||!same(existing.prepare.after.files,after.files))throw knowledgeError('KNOWLEDGE_RUN_CONFLICT');return {eventId:existing.prepare.id};}
    const id='run.prepare:'+runId;const committed=history.committed;const base=committed?.files??{};
    const lines=[{id,type:'run.prepare',runId,expectedRevision,...journaled,base:committed?.eventId??null,delta:{before:diffImage(base,before.files),after:diffImage(base,after.files)},at:asOf}];
    // A new monthly file opens with the whole committed image so older months can be skipped.
    const file=this.#file(this.#root(username),asOf);
    if(committed&&!history.transactions.some(t=>!t.complete)&&!this.#io.fileExists(file))lines.unshift({id:'checkpoint:'+path.basename(file),type:'checkpoint',base:committed.eventId,files:committed.files,at:asOf});
    await this.#append(username,lines,asOf);
    return {eventId:id};
  }
  async complete({username,runId,revision,asOf}) {
    const existing=(await this.read({username})).transactions.find(t=>t.runId===runId);
    if(!existing)throw knowledgeError('KNOWLEDGE_PREPARE_REQUIRED');
    if(existing.complete)return {applied:false};
    await this.#append(username,[{id:'run.complete:'+runId,type:'run.complete',runId,revision,at:asOf}],asOf);return {applied:true};
  }
  async repair({username}) {
    const root=this.#root(username);await this.#authority.assertWriter({root});const read=await this.read({username});
    for(const item of read.tailRepairs){this.#io.truncateFile(item.file,item.length);this.#io.appendTextFile(item.file,'',{durable:true});}
    if(read.tailRepairBytes)this.#logger.warn?.('knowledge.ledger.tail-repaired',{bytes:read.tailRepairBytes});return {repairedBytes:read.tailRepairBytes};
  }
}
export default JsonlKnowledgeLedger;
