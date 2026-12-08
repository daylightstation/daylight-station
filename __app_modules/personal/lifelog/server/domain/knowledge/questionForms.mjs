/** Deterministic question vocabulary. There is no generative fallback here. */
const TEMPLATES = { status: title => 'Did you finish: ' + title + '?', outcome: title => 'Did this happen: ' + title + '?', confirm: title => 'Is this right: ' + title + '?', progress: title => 'Any progress on: ' + title + '?' };
/** Ongoing efforts are not done when touched, so they get a progress answer distinct from closing. */
export const LOOP_CHOICES = Object.freeze({
  progress: Object.freeze([{text:'Yes, some',action:'progress'},{text:'Not this week',action:'not_yet'},{text:'Wrapped up',action:'yes'},{text:'Let it go',action:'drop'}]),
  confirm: Object.freeze([{text:"That's right",action:'yes'},{text:'Not quite',action:'not_yet'},{text:'Later…',action:'later'},{text:'Let it go',action:'drop'}]),
  outcome: Object.freeze([{text:'It happened',action:'yes'},{text:'Not yet',action:'not_yet'},{text:'Later…',action:'later'},{text:'Let it go',action:'drop'}]),
  default: Object.freeze([{text:'Done',action:'yes'},{text:'Not yet',action:'not_yet'},{text:'Later…',action:'later'},{text:'Let it go',action:'drop'}])
});
export const loopChoices = form => LOOP_CHOICES[form] ?? LOOP_CHOICES.default;
/** "Later…" opens these; each defers the next ask without counting as ignored. */
export const LATER_CHOICES = Object.freeze([{text:'Tomorrow',action:'later_1d',days:1},{text:'Next week',action:'later_1w',days:7},{text:'Next month',action:'later_1m',days:30}]);
export const DEFER_DAYS = Object.freeze(Object.fromEntries(LATER_CHOICES.map(choice => [choice.action, choice.days])));
/** Every action a loop question's token may carry, including its menu and Undo. */
export const loopActions = form => [...new Set([...loopChoices(form).map(choice => choice.action), ...(loopChoices(form).some(choice => choice.action === 'later') ? [...LATER_CHOICES.map(choice => choice.action), 'back'] : []), 'undo'])];
/** Two rows so labels fit a phone: the everyday answers first, the terminal ones apart. */
export function loopKeyboardRows(form, menu = null) {
  if (menu === 'later') return [LATER_CHOICES.map(({ text, action }) => ({ text, action })), [{ text: '‹ Back', action: 'back' }]];
  const choices = loopChoices(form);
  return [choices.slice(0, 2), choices.slice(2)].filter(row => row.length);
}
/** What a recorded tap means, for the in-place confirmation. */
const OUTCOMES = Object.freeze({ yes: { default: 'marked done', outcome: 'it happened', progress: 'wrapped up', confirm: 'confirmed' }, not_yet: { default: 'still open', progress: 'no progress this time', confirm: 'kept open to correct' }, progress: { progress: 'progress logged' }, drop: { default: 'let go' },
  later_1d: { default: 'asking again tomorrow' }, later_1w: { default: 'asking again next week' }, later_1m: { default: 'asking again next month' } });
export function replyOutcome({ action, form }) {
  const row = OUTCOMES[action];
  return row ? row[form] ?? row.default ?? row.progress : null;
}
/** The short question under a question message's title, in place of the colon template. */
const PROMPTS = { status: () => 'Done?', outcome: () => 'Did it happen?', confirm: () => 'Is this right?', progress: since => since ? `Any progress since ${since}?` : 'Any progress?' };
const shortDate = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const escapeHtml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function excerpt(quote, limit = 120) {
  const text = String(quote ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '));
  return (end > 40 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…');
}
/**
 * A question message in the owner's own words: the loop's title, the latest thing they
 * wrote about it with its date, then a short question. Deterministic; nothing generated.
 */
export function questionView({ object, form = object?.loop?.kind_of ?? 'status' }) {
  const prompt = PROMPTS[form] ?? PROMPTS.status;
  const lastProgress = object?.loop?.progress?.at(-1)?.on;
  const ask = prompt(form === 'progress' && lastProgress ? shortDate(lastProgress) : null);
  const latest = (object?.evidence ?? []).filter(item => item.source === 'user' && !item.retracted && item.quote).sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).at(-1);
  const context = latest ? `You wrote on ${shortDate(latest.date)}: “${excerpt(latest.quote)}”` : null;
  return {
    text: [object.title, context, ask].filter(Boolean).join('\n'),
    html: [`<b>${escapeHtml(object.title)}</b>`, context ? `<i>${escapeHtml(context)}</i>` : null, '', escapeHtml(ask)].filter(line => line !== null).join('\n')
  };
}
const BANNED = /\b(why|feel|feeling|motive|what drove|what does that say|hoping|should you)\b|\beither\b|\bor\b/i;
export function lintQuestion({ text, form, subjectKind }) {
  const valid = Object.hasOwn(TEMPLATES, form) && ['loop','event','person'].includes(subjectKind) && typeof text === 'string' && text.length <= 300 && text.endsWith('?') && (text.match(/\?/g) ?? []).length === 1 && !BANNED.test(text) && !/[\r\n]/.test(text);
  return { valid, reason: valid ? null : 'unsupported_question' };
}
export function buildQuestion({ object, form = object?.loop?.kind_of ?? 'status' }) {
  if (object?.kind !== 'loop' || !Object.hasOwn(TEMPLATES, form)) return null;
  const question = { id: object.id + ':' + form, objectId: object.id, form, subjectKind: object.kind, text: TEMPLATES[form](object.title),
    choices: loopChoices(form).map(choice => ({ ...choice })) };
  // The banned-word lint guards the template; a title is the owner's own words ("Decide on X or Y").
  const title = object.title;
  const titleValid = typeof title === 'string' && title.trim() && title.length <= 240 && !/[?？\r\n]/.test(title);
  return titleValid && lintQuestion({ ...question, text: TEMPLATES[form]('it') }).valid ? question : null;
}
