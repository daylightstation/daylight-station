import { describe, it, expect } from 'vitest';
import { fillerByCode, effortVerdict, REFUSE_CONFIDENCE } from './effort.mjs';

describe('fillerByCode', () => {
  it.each([
    ['ㅁㄴㅇㄹ', 'loose-jamo'], ['ㄹ', 'loose-jamo'], ['ㅁ ㄹㅇ', 'loose-jamo'],
    ['...', 'no-letters'],
    ['서ㅏㅎㄷㄴ', 'loose-jamo'], ['ㅓㅗㅎㅁㄹ디', 'loose-jamo'], ['혿ㄴ', 'loose-jamo'], ['ㅗㅗㅓㅎㅇ헐옰ㄹ홍쇼소ㅗ', 'loose-jamo'],
  ])('%s → %s', (given, reason) => expect(fillerByCode(given)).toBe(reason));

  it.each(['네,', '비가', '괜찮ㅇ', '그들은 축구하고잇는', 'hfdskja', 'wether', ''])('%s → null (not by code)', (given) => {
    expect(fillerByCode(given)).toBeNull();
  });
});

describe('fillerByCode — coverage (owner 2026-12-09: 1 word out of 5 is lazy)', () => {
  it('a transcription must cover half the sentence', () => {
    expect(fillerByCode('네,', '네, 저는 괜찮아요.', 'transcription')).toBe('too-short');
    expect(fillerByCode('저는', '제가 좀 늦었나요?', 'transcription')).toBe('too-short');
    expect(fillerByCode('비가', '비가 오나요?', 'transcription')).toBe('too-short');
    expect(fillerByCode('그들은 축구하고잇는', '그들은 축구하고 있는 중이에요.', 'transcription')).toBeNull();
    expect(fillerByCode('오늘 날시가 조아요', '오늘 날씨가 좋아요.', 'transcription')).toBeNull();
  });

  it('a meaning needs only a quarter: honest paraphrases are often shorter', () => {
    expect(fillerByCode('the', 'The phone is ringing.', 'meaning')).toBe('too-short');
    expect(fillerByCode("i'm", 'We’re having dinner now. Can I call you later?', 'meaning')).toBe('too-short');
    expect(fillerByCode('f', 'Is your car blue?', 'meaning')).toBe('too-short');
    expect(fillerByCode('Are you okay?', 'Are you feeling all right?', 'meaning')).toBeNull();
    expect(fillerByCode('I am fine', 'Yes, I’m okay.', 'meaning')).toBeNull();
  });

  it('bracketed optional parts of the model do not count, and digits do', () => {
    expect(fillerByCode('Yes I am', 'Yes, I am [a student].', 'transcription')).toBeNull();
    expect(fillerByCode('She is 26.', 'She’s twenty-six (26).', 'meaning')).toBeNull();
  });

  it('without a kind or a model, coverage is not judged', () => {
    expect(fillerByCode('f', 'Is your car blue?')).toBeNull();
    expect(fillerByCode('f', null, 'meaning')).toBeNull();
  });
});

describe('effortVerdict', () => {
  it('refuses a confident filler and only a confident one', () => {
    expect(effortVerdict({ given: 'sdfg', judgement: { effort: 'filler', effortConfidence: REFUSE_CONFIDENCE } }))
      .toEqual({ refused: true, reason: 'filler' });
    expect(effortVerdict({ given: 'sdfg', judgement: { effort: 'filler', effortConfidence: 0.69 } }).refused).toBe(false);
    expect(effortVerdict({ given: 'sdfg', judgement: { effort: 'filler', effortConfidence: null } }).refused).toBe(false);
    expect(effortVerdict({ given: 'sdfg', judgement: { effort: 'attempt', effortConfidence: 1 } }).refused).toBe(false);
    expect(effortVerdict({ given: 'sdfg', judgement: null }).refused).toBe(false);
  });

  it('the code rules win over a judge that calls it a try', () => {
    expect(effortVerdict({ given: 'ㅁㄹ', judgement: { effort: 'attempt', effortConfidence: 1 } }))
      .toEqual({ refused: true, reason: 'loose-jamo' });
  });
});
