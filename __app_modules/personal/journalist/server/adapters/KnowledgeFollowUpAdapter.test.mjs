import {it,expect,vi} from 'vitest';
import {KnowledgeFollowUpAdapter} from './KnowledgeFollowUpAdapter.mjs';
const principal=Object.freeze({username:'sample',senderId:'101',conversationId:'telegram:b42_c101',messageId:'99',authored:true,kind:'text',replyToMessageId:'88'});
const callbackPrincipal=Object.freeze({...principal,kind:'callback'});
function setup({verified=true,knowledge=true}={}){
 const replies=[],runtime={followUps:{recordDelivery:vi.fn(async()=>{}),recordDeliveryFailure:vi.fn(async()=>{})},companion:{askOrigin:async()=>({mode:knowledge?'knowledge':'legacy',status:'current'}),verifyPrincipal:p=>verified&&(p===principal||p===callbackPrincipal)?p:null,handleCallback:vi.fn(async()=>({status:'applied',channel:'morning'})),nextQuiz:vi.fn(async()=>({sendAllowed:true,deliveryId:'delivery-1',questions:[{text:'Did you finish: Sample reply?'}],choices:[[{text:'Yes',callback_data:'kb1:sample:y'}]]}))}};
 const adapter=new KnowledgeFollowUpAdapter({runtime,clock:()=>123,conversationStateStore:{get:async()=>({debrief:knowledge?{knowledgeSelection:{mode:'knowledge'}}:{}})},send:async input=>{replies.push(input);return {messageId:'100'};}});
 return {adapter,runtime,replies};
}
it('creates provenance only from a verified authored matching input principal',()=>{
 const d=setup();expect(d.adapter.sourceForEntry({principal,chatId:principal.conversationId,messageId:'99',senderId:'101'})).toMatchObject({verified:true,replyToMessageId:'88'});
 expect(d.adapter.sourceForEntry({principal,chatId:principal.conversationId,messageId:'100',senderId:'101'})).toBeNull();expect(setup({verified:false}).adapter.sourceForEntry({principal})).toBeNull();
});
it('uses persisted KB day state for Ask, sends the quiz with choices and binds its ACK',async()=>{
 const d=setup();expect((await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'debrief:ask',conversationId:principal.conversationId})).handled).toBe(true);
 expect(d.replies[0]).toMatchObject({username:'sample',text:'Did you finish: Sample reply?',choices:[[{text:'Yes',callback_data:'kb1:sample:y'}]]});expect(d.runtime.followUps.recordDelivery).toHaveBeenCalledWith({username:'sample',deliveryId:'delivery-1',botMessageId:'100',asOf:123});
});
it('does not hijack legacy Ask and rejects unverified token callbacks without sending',async()=>{
 expect((await setup({knowledge:false}).adapter.handleCallback({principal:callbackPrincipal,callbackData:'debrief:ask',conversationId:principal.conversationId})).handled).toBe(false);
 const d=setup({verified:false});expect(await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:y',conversationId:principal.conversationId})).toMatchObject({handled:true,status:'rejected'});expect(d.replies).toEqual([]);
});

it('reports an old KB Ask as expired even when the latest conversation state is a legacy day',async()=>{
 const d=setup({knowledge:false});d.runtime.companion.askOrigin=async()=>({mode:'knowledge',status:'expired',askDate:'2026-11-02',selectionId:'old-selection'});
 expect(await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'debrief:ask',conversationId:principal.conversationId})).toMatchObject({handled:true,status:'expired'});
 expect(d.runtime.companion.nextQuiz).not.toHaveBeenCalled();expect(d.replies[0].text).toContain('expired');expect(d.runtime.followUps.recordDelivery).not.toHaveBeenCalled();
});

it('edits a question with its own message in place, with Undo',async()=>{
 const d=setup(),edits=[],responseContext={updateMessage:vi.fn(async(id,u)=>edits.push([id,u])),sendMessage:vi.fn()};
 d.runtime.companion.handleCallback=vi.fn(async()=>({status:'applied',channel:'morning',scope:'loop',ownMessage:true,action:'progress',outcome:'progress logged',title:'Sample project',undo:'kb1:sample:u'}));
 expect(await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:p',conversationId:principal.conversationId,responseContext})).toMatchObject({handled:true,status:'applied'});
 expect(edits).toEqual([['99',{text:"✓ Sample project: progress logged.\nWhat moved? Reply to this message with a line and I'll note it.",choices:[[{text:'Undo',callback_data:'kb1:sample:u'}]]}]]);
 expect(responseContext.sendMessage).not.toHaveBeenCalled();
});
it('replies instead of editing when the question shares the debrief message',async()=>{
 const d=setup();d.runtime.companion.handleCallback=vi.fn(async()=>({status:'applied',channel:'morning',scope:'loop',ownMessage:false,action:'yes',outcome:'marked done',title:'Sample reply',undo:'kb1:sample:u'}));
 await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:y',conversationId:principal.conversationId});
 expect(d.replies.map(r=>r.text)).toEqual(['✓ Sample reply: marked done.']);
});
it('restores the question after Undo and explains a refused stale tap',async()=>{
 const d=setup(),edits=[],responseContext={updateMessage:vi.fn(async(id,u)=>edits.push(u)),sendMessage:vi.fn()};
 d.runtime.companion.handleCallback=vi.fn(async()=>({status:'undone',channel:'morning',scope:'loop',ownMessage:true,title:'Sample',question:{text:'Any progress on: Sample?',choices:[[{text:'Made progress',callback_data:'kb1:sample:p'}]]}}));
 await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:u',conversationId:principal.conversationId,responseContext});
 d.runtime.companion.handleCallback=vi.fn(async()=>({status:'stale_form',channel:'morning',scope:'loop',ownMessage:true,title:'Sample'}));
 await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:y',conversationId:principal.conversationId,responseContext});
 expect(edits[0]).toEqual({text:'Any progress on: Sample?',choices:[[{text:'Made progress',callback_data:'kb1:sample:p'}]]});
 expect(edits[1].text).toContain('nothing was recorded');expect(edits[1].choices).toBeUndefined();
});
it('tells the owner when a tapped question has expired',async()=>{
 const d=setup();d.runtime.companion.handleCallback=vi.fn(async()=>{throw Object.assign(Error('x'),{code:'KNOWLEDGE_TOKEN_EXPIRED'});});
 expect(await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:y',conversationId:principal.conversationId})).toMatchObject({handled:true,status:'rejected'});
 expect(d.replies[0].text).toContain('expired');
});
it('swaps in the Later menu as HTML without sending anything new',async()=>{
 const d=setup(),edits=[],responseContext={updateMessage:vi.fn(async(id,u)=>edits.push(u)),sendMessage:vi.fn()};
 d.runtime.companion.handleCallback=vi.fn(async()=>({status:'menu',channel:'morning',scope:'loop',ownMessage:true,title:'Sample',question:{text:'Sample\nDone?',html:'<b>Sample</b>\n\nDone?',choices:[[{text:'Tomorrow',callback_data:'kb1:sample:t'}]]}}));
 await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:l',conversationId:principal.conversationId,responseContext});
 expect(edits).toEqual([{text:'<b>Sample</b>\n\nDone?',parseMode:'HTML',choices:[[{text:'Tomorrow',callback_data:'kb1:sample:t'}]]}]);expect(responseContext.sendMessage).not.toHaveBeenCalled();
});
it('explains an Undo refused because the item changed since',async()=>{
 const d=setup(),responseContext={updateMessage:vi.fn(),sendMessage:vi.fn()};
 d.runtime.companion.handleCallback=vi.fn(async()=>({status:'undo_unavailable',reason:'changed',channel:'morning'}));
 await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:u',conversationId:principal.conversationId,responseContext});
 expect(responseContext.updateMessage).not.toHaveBeenCalled();
 expect(responseContext.sendMessage).toHaveBeenCalledWith(expect.stringMatching(/changed since/),{});
});
it('turns the answered quiz message into a receipt with Undo, then sends the next question',async()=>{
 const d=setup(),sent=[],responseContext={updateMessage:vi.fn(async(id,u)=>sent.push([id,u])),sendMessage:vi.fn(async()=>({messageId:'200'}))};
 d.runtime.companion.handleCallback=vi.fn(async()=>({status:'applied',channel:'quiz',scope:'loop',action:'drop',outcome:'let go',title:'Sample',undo:'kb1:sample:u'}));
 const next=vi.spyOn(d.adapter,'nextQuiz').mockResolvedValue({});
 await d.adapter.handleCallback({principal:callbackPrincipal,callbackData:'kb1:sample:d',conversationId:principal.conversationId,responseContext});
 // Edited in place on the tapped message, where the Undo token is bound.
 expect(sent[0]).toEqual([callbackPrincipal.messageId,{text:'✓ Sample: let go.',choices:[[{text:'Undo',callback_data:'kb1:sample:u'}]]}]);
 expect(responseContext.sendMessage).not.toHaveBeenCalledWith(expect.stringMatching(/let go/),expect.anything());
 expect(next).toHaveBeenCalled();
});
