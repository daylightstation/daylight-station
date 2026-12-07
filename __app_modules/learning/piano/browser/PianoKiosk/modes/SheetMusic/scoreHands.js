/**
 * scoreHands — take the left hand out of a grand-staff MusicXML score before it
 * is engraved, for a learner whose piano is right-hand only
 * (`sheetmusic.learners.<id>.hands: right`, piano.yml).
 *
 * The staff is removed from the document itself rather than muted in the player,
 * so it is not part of the piece anywhere: the engraving shows one staff, Listen
 * performs the right hand only, the hands toggle does not appear (a one-staff
 * score is not a grand staff), and the Learn coach builds a one-hand ladder with
 * no left-hand or hands-together steps (it reads the hands from the notes).
 *
 * Time is kept intact: a left-hand note becomes a <forward> of the same length,
 * so every later <backup> still lands where the file meant it to. Adjacent
 * backup/forward pairs that cancel out, and forwards that end a measure, are
 * then dropped.
 *
 * A part is left alone when it is not a grand staff, or when its top staff has
 * no pitched notes (a piece whose tune is all in the bass would otherwise
 * become an empty page). Anything that will not parse is returned unchanged.
 */

/** Learner hand settings that the kiosk accepts. */
export const LEARNER_HANDS = new Set(['right', 'both']);

const childrenOf = (el) => Array.from(el?.children || []);
const firstChild = (el, name) => childrenOf(el).find((c) => c.localName === name) || null;
const staffOf = (el) => {
  const s = firstChild(el, 'staff');
  const n = s ? Number(s.textContent.trim()) : 1;
  return Number.isFinite(n) ? n : 1;
};
const durationOf = (el) => {
  const d = firstChild(el, 'duration');
  const n = d ? Number(d.textContent.trim()) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const isChordMember = (note) => !!firstChild(note, 'chord');
const isPitched = (note) => !!firstChild(note, 'pitch') || !!firstChild(note, 'unpitched');

// In the score's own namespace (none, for MusicXML): a bare createElement can land
// in the XHTML namespace and serialize with an xmlns that readers then skip.
const createEl = (doc, name) => doc.createElementNS(doc.documentElement?.namespaceURI ?? null, name);

function makeForward(doc, duration) {
  const fwd = createEl(doc, 'forward');
  const dur = createEl(doc, 'duration');
  dur.textContent = String(duration);
  fwd.appendChild(dur);
  return fwd;
}

function stavesOf(part) {
  for (const measure of childrenOf(part)) {
    if (measure.localName !== 'measure') continue;
    for (const attrs of childrenOf(measure)) {
      if (attrs.localName !== 'attributes') continue;
      const staves = firstChild(attrs, 'staves');
      if (staves) return Number(staves.textContent.trim()) || 1;
    }
  }
  return 1;
}

function topStaffHasNotes(part) {
  for (const note of part.getElementsByTagName('note')) {
    if (staffOf(note) === 1 && isPitched(note)) return true;
  }
  return false;
}

/** Drop numbered staff-2 settings from an <attributes> block; the score now has one staff. */
function stripAttributes(attrs) {
  for (const child of childrenOf(attrs)) {
    const name = child.localName;
    if (name === 'staves') child.textContent = '1';
    else if (['clef', 'key', 'time', 'staff-details', 'transpose'].includes(name) && child.getAttribute('number') === '2') attrs.removeChild(child);
  }
}

/** A staff-2 direction goes, unless it carries the tempo: that moves to the top staff. */
function stripDirection(measure, dir) {
  if (staffOf(dir) !== 2) return;
  const carriesTempo = childrenOf(dir).some((c) => c.localName === 'sound' && c.hasAttribute('tempo'))
    || dir.getElementsByTagName('metronome').length > 0;
  if (!carriesTempo) { measure.removeChild(dir); return; }
  firstChild(dir, 'staff').textContent = '1';
  for (const type of childrenOf(dir)) {
    if (type.localName === 'direction-type' && !type.getElementsByTagName('metronome').length) dir.removeChild(type);
  }
  if (!firstChild(dir, 'direction-type')) {
    // A <sound tempo> alone is valid, but a direction needs a direction-type: give it an empty words.
    const type = createEl(dir.ownerDocument, 'direction-type');
    type.appendChild(createEl(dir.ownerDocument, 'words'));
    dir.insertBefore(type, dir.firstChild);
  }
}

/** Replace the left hand's notes in one measure, keeping its timeline. */
function stripNotes(doc, measure) {
  const kids = childrenOf(measure);
  for (let i = 0; i < kids.length; i += 1) {
    const el = kids[i];
    if (el.localName !== 'note') continue;
    if (isChordMember(el)) {
      // Reached only by a chord member with no head before it (one written right
      // after a <backup>). It takes no time of its own, so a bass one simply goes.
      if (staffOf(el) === 2) measure.removeChild(el);
      continue;
    }
    // One sounding instant: the head note and the <chord/> notes that follow it.
    const group = [el];
    while (kids[i + 1]?.localName === 'note' && isChordMember(kids[i + 1])) { i += 1; group.push(kids[i]); }
    const keep = group.filter((n) => staffOf(n) !== 2);
    if (keep.length === group.length) continue;
    const head = group[0];
    if (!keep.length) {
      const isGrace = !!firstChild(head, 'grace'); // a cue note takes time; a grace note does not
      const dur = durationOf(head);
      if (!isGrace && dur > 0) measure.insertBefore(makeForward(doc, dur), head);
    } else if (keep[0] !== head) {
      // A cross-staff chord headed in the bass: its first treble member becomes the head.
      const chord = firstChild(keep[0], 'chord');
      if (chord) keep[0].removeChild(chord);
    }
    for (const n of group) if (!keep.includes(n)) measure.removeChild(n);
  }
}

/** Merge runs of forwards, cancel backup→forward of equal length, drop trailing forwards. */
function tidyTimeline(measure) {
  let kids = childrenOf(measure);
  for (let i = 0; i < kids.length - 1; i += 1) {
    const a = kids[i];
    const b = kids[i + 1];
    if (a.localName === 'forward' && b.localName === 'forward' && !firstChild(a, 'staff') && !firstChild(b, 'staff')) {
      firstChild(a, 'duration').textContent = String(durationOf(a) + durationOf(b));
      measure.removeChild(b);
      kids = childrenOf(measure);
      i -= 1;
    }
  }
  kids = childrenOf(measure);
  for (let i = 0; i < kids.length - 1; i += 1) {
    const a = kids[i];
    const b = kids[i + 1];
    if (a.localName === 'backup' && b.localName === 'forward' && durationOf(a) === durationOf(b)) {
      measure.removeChild(a);
      measure.removeChild(b);
      kids = childrenOf(measure);
      i -= 1;
    }
  }
  const TIMED = new Set(['note', 'backup', 'forward', 'direction', 'harmony', 'figured-bass']);
  kids = childrenOf(measure);
  for (let i = kids.length - 1; i >= 0; i -= 1) {
    const el = kids[i];
    if (el.localName === 'forward') { measure.removeChild(el); continue; }
    if (TIMED.has(el.localName)) break;
  }
}

/**
 * A note with no <staff> of its own is on the staff its voice was last on. Some
 * transcriptions leave the tag off the chord members of the left hand, and read
 * literally (staff 1 by default) those would be kept as treble notes. Only the
 * staff-2 case is written in, so nothing that stays in the score changes.
 */
function labelUntaggedNotes(doc, part) {
  const lastStaff = new Map();
  for (const note of part.getElementsByTagName('note')) {
    const voice = firstChild(note, 'voice')?.textContent.trim() ?? '1';
    if (firstChild(note, 'staff')) { lastStaff.set(voice, staffOf(note)); continue; }
    if (lastStaff.get(voice) !== 2) continue;
    const staff = createEl(doc, 'staff');
    staff.textContent = '2';
    note.appendChild(staff);
  }
}

function stripPart(doc, part) {
  labelUntaggedNotes(doc, part);
  for (const measure of childrenOf(part)) {
    if (measure.localName !== 'measure') continue;
    for (const el of childrenOf(measure)) {
      if (el.localName === 'attributes') stripAttributes(el);
      else if (el.localName === 'direction') stripDirection(measure, el);
      else if (el.localName === 'forward' && staffOf(el) === 2) el.removeChild(firstChild(el, 'staff'));
      else if (el.localName === 'harmony' && staffOf(el) === 2) firstChild(el, 'staff').textContent = '1';
      else if (el.localName === 'print') {
        for (const layout of childrenOf(el)) {
          if (layout.localName === 'staff-layout' && layout.getAttribute('number') === '2') el.removeChild(layout);
        }
      }
    }
    stripNotes(doc, measure);
    tidyTimeline(measure);
  }
}

/**
 * @param {string} xml A MusicXML document (partwise).
 * @returns {{xml: string, stripped: boolean}} `stripped` is false when nothing was changed.
 */
export function stripLeftHand(xml) {
  if (typeof xml !== 'string' || !xml.trim() || typeof DOMParser === 'undefined') return { xml, stripped: false };
  let doc;
  try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch { return { xml, stripped: false }; }
  if (!doc || doc.getElementsByTagName('parsererror').length) return { xml, stripped: false };
  let stripped = false;
  for (const part of Array.from(doc.getElementsByTagName('part'))) {
    if (stavesOf(part) !== 2 || !topStaffHasNotes(part)) continue;
    stripPart(doc, part);
    stripped = true;
  }
  if (!stripped) return { xml, stripped: false };
  const out = new XMLSerializer().serializeToString(doc);
  // The serializer drops the XML declaration; keep the file's own prolog (declaration + DOCTYPE).
  const prolog = xml.match(/^\s*(<\?xml[^>]*\?>\s*)?(<!DOCTYPE[^>]*>\s*)?/)?.[0]?.trim() || '';
  const body = out.replace(/^<\?xml[^>]*\?>\s*/, '').replace(/^<!DOCTYPE[^>]*>\s*/, '');
  return { xml: prolog ? `${prolog}\n${body}` : body, stripped: true };
}

/**
 * The score a learner should see: the left hand removed when their `hands` is
 * 'right', the file as-is otherwise.
 */
export function scoreForHands(xml, hands) {
  return hands === 'right' ? stripLeftHand(xml) : { xml, stripped: false };
}

export default stripLeftHand;
