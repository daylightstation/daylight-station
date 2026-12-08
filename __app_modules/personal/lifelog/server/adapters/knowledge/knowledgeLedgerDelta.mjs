/**
 * Delta encoding for ledger file images. A transaction stores only what differs
 * from the committed image it was prepared against; the reader folds the deltas
 * back into complete images. No I/O.
 *
 * Image delta: {files, patches, removed}
 *   files   - path -> whole new value (new or rewritten files)
 *   patches - path -> keyed patch, for the projections that list every object
 *   removed - paths present in the base image and absent from this one
 * Keyed patch: {set, unset, append, sub}
 *   set    - key -> whole new value
 *   unset  - keys dropped
 *   append - key -> items added to the end of an existing list
 *   sub    - key -> keyed patch of a nested mapping
 * Empty parts are omitted.
 */
import {same,knowledgeError} from './knowledgeFiles.mjs';

/** state.yml carries the manifest and roster.yml every alias; both scale with the tree. */
const PATCHED=new Set(['state.yml','roster.yml']);
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const has=(object,key)=>Object.hasOwn(object,key)&&object[key]!==undefined;
const keys=object=>Object.keys(object).filter(key=>object[key]!==undefined);
const corrupt=()=>knowledgeError('KNOWLEDGE_LEDGER_CORRUPT');
/** Object.fromEntries defines own properties, so a key named __proto__ stays data. */
function compact(parts) {
  return Object.fromEntries(Object.entries(parts).filter(([,rows])=>rows.length).map(([name,rows])=>[name,name==='unset'||name==='removed'?rows:Object.fromEntries(rows)]));
}
export function diffValue(before,after) {
  const set=[],unset=[],append=[],sub=[];
  for(const key of keys(after)) {
    const old=before[key],next=after[key];
    if(!has(before,key)){set.push([key,next]);continue;}
    if(same(old,next))continue;
    if(plain(old)&&plain(next))sub.push([key,diffValue(old,next)]);
    else if(Array.isArray(old)&&Array.isArray(next)&&old.length&&next.length>old.length&&same(old,next.slice(0,old.length)))append.push([key,next.slice(old.length)]);
    else set.push([key,next]);
  }
  for(const key of keys(before))if(!has(after,key))unset.push(key);
  return compact({set,unset,append,sub});
}
export function applyPatch(value,patch) {
  if(!plain(value)||!plain(patch))throw corrupt();
  const out=new Map(keys(value).map(key=>[key,value[key]]));
  for(const key of patch.unset??[])out.delete(key);
  for(const [key,next] of Object.entries(patch.set??{}))out.set(key,next);
  for(const [key,tail] of Object.entries(patch.append??{})) {
    const list=out.get(key);
    if(!Array.isArray(list)||!Array.isArray(tail))throw corrupt();
    out.set(key,[...list,...tail]);
  }
  for(const [key,nested] of Object.entries(patch.sub??{}))out.set(key,applyPatch(out.get(key),nested));
  return Object.fromEntries(out);
}
/** What must be recorded to turn the base image into the target image. */
export function diffImage(base,target) {
  const files=[],patches=[],removed=[];
  for(const relative of keys(target)) {
    const old=base[relative],next=target[relative];
    if(has(base,relative)&&same(old,next))continue;
    if(PATCHED.has(relative)&&plain(old)&&plain(next)) {
      const patch=diffValue(old,next);
      // Refuse to journal a patch that does not reproduce the image it stands for.
      if(!same(applyPatch(old,patch),next))throw knowledgeError('KNOWLEDGE_LEDGER_ENCODING');
      patches.push([relative,patch]);
    } else files.push([relative,next]);
  }
  for(const relative of keys(base))if(!has(target,relative))removed.push(relative);
  return compact({files,patches,removed});
}
/** Fold one delta into a mutable path -> value map. */
export function applyDelta(image,delta) {
  if(!plain(delta))throw corrupt();
  for(const relative of delta.removed??[])image.delete(relative);
  for(const [relative,value] of Object.entries(delta.files??{}))image.set(relative,value);
  for(const [relative,patch] of Object.entries(delta.patches??{})) {
    if(!image.has(relative))throw corrupt();
    image.set(relative,applyPatch(image.get(relative),patch));
  }
  return image;
}
export function validDelta(delta) {
  return plain(delta)&&['files','patches'].every(part=>delta[part]===undefined||plain(delta[part]))
    &&(delta.removed===undefined||(Array.isArray(delta.removed)&&delta.removed.every(relative=>typeof relative==='string')));
}
