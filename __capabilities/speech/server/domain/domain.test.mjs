import { describe, it, expect } from 'vitest';
import { SpokenLine, MAX_SPOKEN_LINE_CHARS } from './SpokenLine.mjs';
import { VoiceProfile } from './VoiceProfile.mjs';
import { SpokenClip } from './SpokenClip.mjs';
import { InvalidSpokenLineError } from './errors.mjs';

describe('SpokenLine', () => {
  it('collapses whitespace and normalizes, so equal-reading lines are equal', () => {
    const a = SpokenLine.from('  Story time\n is   next. ');
    expect(a.text).toBe('Story time is next.');
    expect(SpokenLine.from('Café').equals(SpokenLine.from('Café'))).toBe(true);
  });

  it('rejects non-text, empty and over-long lines', () => {
    for (const bad of [null, 42, '', '   \n ']) expect(() => SpokenLine.from(bad)).toThrow(InvalidSpokenLineError);
    expect(SpokenLine.from('a'.repeat(MAX_SPOKEN_LINE_CHARS)).length).toBe(300);
    expect(() => SpokenLine.from('a'.repeat(301))).toThrow(/at most 300/);
  });

  it('counts characters, not UTF-16 units', () => {
    expect(SpokenLine.from('🎨'.repeat(300)).length).toBe(300);
  });
});

describe('VoiceProfile and SpokenClip', () => {
  it('keeps opaque, trimmed handles; blank is null', () => {
    const p = new VoiceProfile({ voice: ' v1 ', style: '' });
    expect([p.voice, p.style]).toEqual(['v1', null]);
    expect(Object.isFrozen(p)).toBe(true);
  });

  it('a clip needs bytes and a type', () => {
    expect(new SpokenClip({ audio: new Uint8Array([1, 2]), contentType: 'audio/mpeg' }).byteLength).toBe(2);
    expect(() => new SpokenClip({ audio: new Uint8Array(), contentType: 'audio/mpeg' })).toThrow();
    expect(() => new SpokenClip({ audio: new Uint8Array([1]) })).toThrow();
  });
});
