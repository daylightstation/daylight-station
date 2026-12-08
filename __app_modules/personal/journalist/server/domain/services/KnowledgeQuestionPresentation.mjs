const BEGIN='KB_QUESTIONS_BEGIN',END='KB_QUESTIONS_END';
// A question beside the KB questions would add to the question budget.
const INTERROGATIVE=/[?？]|\b(why|what drove|how did you feel|what does that say|either)\b/i;
// Displacement and motive framing; matched as phrases so ordinary words ("a half marathon") pass.
const FRAMING=/\b(crowded out|swallowed (?:up|by)|dominated by|a marathon of|deep into the night)\b/i;
const COMMON=new Set(['a','an','the','you','your','it','this','that','there','morning','midday','afternoon','evening','other','commentary','facts','recorded','yesterday','today','tonight','monday','tuesday','wednesday','thursday','friday','saturday','sunday','i']);
const sentences=text=>text.split(/(?<=[.!。])\s+|\n+/).map(part=>part.trim()).filter(Boolean);
/** Capitalised words that appear nowhere in the grounding; a sentence's first word is exempt. */
function ungroundedNames(sentence,grounding){
 const known=new Set((grounding.match(/[\p{L}\p{N}_'-]+/gu)??[]).map(word=>word.toLowerCase()));
 const words=sentence.replace(/^[^\p{L}\p{N}]*[\p{L}\p{N}_'-]+/u,'').match(/\b\p{Lu}[\p{L}\p{N}_'-]*/gu)??[];
 return words.some(word=>!COMMON.has(word.toLowerCase())&&!known.has(word.toLowerCase()));
}
/** Keeps the sentences that pass, so one bad sentence does not discard the whole summary. */
function screen(text,grounding){
 const dropped={question:0,framing:0,names:0},kept=[];
 for(const sentence of sentences(text)){
  if(INTERROGATIVE.test(sentence))dropped.question++;
  else if(FRAMING.test(sentence))dropped.framing++;
  else if(ungroundedNames(sentence,grounding))dropped.names++;
  else kept.push(sentence);
 }
 return {text:kept.join(' '),dropped};
}
export function knowledgeQuestionPrompt(selection){
 if(selection?.mode!=='knowledge')return '';
 return `\nKB QUESTION AUTHORITY overrides all earlier hook/question instructions. Use a statement hook with no question. Do not invent questions or names. Output exactly one block between ${BEGIN} and ${END}, containing only these selected questions (empty means no questions):\n${selection.questions.slice(0,2).map(q=>q.text).join('\n')}\nOutside this block write facts/commentary only, with no interrogatives, either/or, motive or displacement framing. Never add another question block.`;
}
/** Model prose may never add to the deterministic question budget. */
export function presentKnowledgeQuestions({summary,headline,selection,fallbackFacts,grounding=''}){
 if(selection?.mode!=='knowledge')return {summary,headline};
 const raw=typeof summary==='string'?summary:'',start=raw.indexOf(BEGIN),end=raw.indexOf(END);
 const validBlock=start>=0&&end>start&&raw.indexOf(BEGIN,start+BEGIN.length)===-1&&raw.indexOf(END,end+END.length)===-1;
 // Without the block (e.g. a reused control-day summary) the prose is screened the same way.
 const marked=raw.includes(BEGIN)||raw.includes(END);
 const prose=validBlock?(raw.slice(0,start)+raw.slice(end+END.length)).trim():marked?'':raw.trim();
 const screened=screen(prose,grounding);
 const facts=screened.text||fallbackFacts||null;
 const questions=selection.questions.slice(0,2).map(q=>q.text);
 const head=typeof headline==='string'?screen(headline,grounding):null;
 const cleanHeadline=head&&head.text===sentences(headline).join(' ')?headline:null;
 return {knowledgeFacts:facts,summary:[facts,questions.map(text=>'• '+text).join('\n')].filter(Boolean).join('\n\n'),headline:cleanHeadline,screened:{...screened.dropped,usedFallback:!screened.text,blockValid:validBlock}};
}
