/** Deterministic question vocabulary. There is no generative fallback here. */
const TEMPLATES = { status: title => 'Did you finish: ' + title + '?', outcome: title => 'Did this happen: ' + title + '?', confirm: title => 'Is this right: ' + title + '?', progress: title => 'Any progress on: ' + title + '?' };
/** Ongoing efforts are not done when touched, so they get a progress answer distinct from closing. */
export const LOOP_CHOICES = Object.freeze({
  progress: Object.freeze([{text:'Made progress',action:'progress'},{text:'No progress',action:'not_yet'},{text:"It's done",action:'yes'},{text:'Drop it',action:'drop'}]),
  default: Object.freeze([{text:'Yes',action:'yes'},{text:'Not yet',action:'not_yet'},{text:'Drop it',action:'drop'}])
});
export const loopChoices = form => LOOP_CHOICES[form] ?? LOOP_CHOICES.default;
/** Two rows so labels fit a phone: the everyday answers first, the terminal ones apart. */
export function loopKeyboardRows(form) {
  const choices = loopChoices(form);
  return [choices.slice(0, 2), choices.slice(2)].filter(row => row.length);
}
/** What a recorded tap means, for the in-place confirmation. */
const OUTCOMES = Object.freeze({ yes: { default: 'marked done', progress: 'marked done' }, not_yet: { default: 'still open', progress: 'no progress this time' }, progress: { progress: 'progress logged' }, drop: { default: 'dropped' } });
export function replyOutcome({ action, form }) {
  const row = OUTCOMES[action];
  return row ? row[form] ?? row.default ?? row.progress : null;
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
