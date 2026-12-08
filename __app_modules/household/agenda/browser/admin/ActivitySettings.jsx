import React,{useEffect,useState} from 'react';
import {Collapse,Group,Text,UnstyledButton} from '@mantine/core';
import {IconChevronDown,IconChevronRight,IconUsers} from '@tabler/icons-react';
import {itemAction} from '../../portable/planEdits.mjs';
import PlayersSection, {editorFor,newSetup,setupOutdated} from './PlayersSection.jsx';

/** Authored payload stays opaque to Agenda; the composed resolver owns canonicalization. */
export const targetFor = (item,action) => ({kind:'authored-action',value:item[action]});
export function useDescriptors(client,list) {
 const signature=list ? JSON.stringify(list.sections.flatMap(s=>s.items.map(i=>({uid:i.uid,action:itemAction(i),value:i[itemAction(i)]})))) : null;
 const [result,setResult]=useState({signature:undefined,values:{},error:''});
 useEffect(()=>{if(!list)return;let active=true;Promise.all(list.sections.flatMap(s=>s.items).map(async item=>{const action=itemAction(item);if(!action)return [item.uid,null];return [item.uid,(await client.describe(targetFor(item,action),action)).document];})).then(entries=>{if(active)setResult({signature,values:Object.fromEntries(entries),error:''});}).catch(error=>{if(active)setResult({signature,values:{},error:error.message || 'Could not resolve activity capabilities'});});return()=>{active=false;};},[client,signature]);
 return {values:result.signature===signature?result.values:{},loading:result.signature!==signature,error:result.signature===signature?result.error:''};
}
export function bindingErrors(document, descriptors) {
 return Object.entries(document.activity_settings).filter(([uid,setup])=>{const ref=descriptors[uid]?.consumer;return !ref || ref.id!==setup.consumer.id || ref.version!==setup.consumer.version;}).map(([uid])=>({field:`activity_settings.${uid}`,message:'The participant consumer no longer matches this activity'}));
}
export function materializeBindings(document,descriptors,editors) {
 const next=structuredClone(document);
 for(const item of next.list.sections.flatMap(s=>s.items)) {
   const descriptor=descriptors[item.uid],editor=descriptor&&editors[descriptor.editorKey];
   if(!next.activity_settings[item.uid] && editor && editor.consumer.id===descriptor.consumer?.id && editor.consumer.version===descriptor.consumer?.version) next.activity_settings[item.uid]={schema:'agenda-activity-setup/v1',action:itemAction(item),participants:descriptor.selectorSupport && !descriptor.selectorSupport.includes('all') ? {mode:'explicit',ids:[]} : {mode:'plan'},consumer:descriptor.consumer,settings:editor.defaultSettings()};
 }
 return next;
}
export default function ActivitySettings({item,document,descriptor,editors,onChange,readOnly=false}) {
 const [open,setOpen]=useState(false);
 const editor=editorFor(descriptor,editors);
 if(!editor)return null;
 const existing=document.activity_settings[item.uid];
 if(setupOutdated(existing,descriptor))return null;
 const setup=existing || newSetup({action:itemAction(item),descriptor,editor});
 const change=next=>onChange({...document,activity_settings:{...document.activity_settings,[item.uid]:next}});
 const everyone=setup.participants.mode==='plan';
 const chosen=everyone ? document.participants.length : setup.participants.ids.filter(id=>document.participants.some(p=>p.id===id)).length;
 const who=everyone ? `Everyone (${document.participants.length})` : `${chosen} of ${document.participants.length} people`;
 const tooFew=Number.isInteger(descriptor.minParticipants) && chosen<descriptor.minParticipants;
 const expanded=open || tooFew || Boolean(editor.Panel.isIncomplete?.(setup.settings));
 return <div className="agenda-activity-settings" style={{margin:'0 0 6px 72px',borderLeft:'2px solid var(--mantine-color-dark-4)',paddingLeft:10}}>
  <UnstyledButton aria-expanded={expanded} aria-label={`${item.title || item.label || 'Activity'} setup`} onClick={()=>setOpen(v=>!v)}><Group gap={6} wrap="nowrap">{expanded ? <IconChevronDown size={14} aria-hidden="true"/> : <IconChevronRight size={14} aria-hidden="true"/>}<IconUsers size={14} aria-hidden="true"/><Text size="xs" fw={600}>Participants</Text><Text size="xs" c={tooFew ? 'yellow' : 'dimmed'}>{who}{tooFew ? ` · needs at least ${descriptor.minParticipants}` : ''}</Text></Group></UnstyledButton>
  <Collapse in={expanded}><div style={{padding:'6px 0 4px'}}>
   <PlayersSection setup={setup} people={document.participants} descriptor={descriptor} editor={editor} onChange={change} readOnly={readOnly} everyoneLabel="Everyone in this plan" name={item.uid}/>
  </div></Collapse>
 </div>;
}
