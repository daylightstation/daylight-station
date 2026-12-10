import { describe, it, expect } from 'vitest';
import { fillerByCode, effortVerdict, REFUSE_CONFIDENCE } from './effort.mjs';

describe('fillerByCode', () => {
  it.each([
    ['ㅁㄴㅇㄹ', 'loose-jamo'], ['ㄹ', 'loose-jamo'], ['ㅁ ㄹㅇ', 'loose-jamo'],
    ['...', 'no-letters'], ['123', 'no-letters'],
  ])('%s → %s', (given, reason) => expect(fillerByCode(given)).toBe(reason));

  it.each(['네,', '비가', '서ㅏㅎㄷㄴ', '그들은 축구하고잇는', 'hfdskja', 'wether', ''])('%s → null (not by code)', (given) => {
    expect(fillerByCode(given)).toBeNull();
  });
});

describe('fillerByCode — a lone letter for a sentence', () => {
  it('is a token against a sentence, not against a one-word reply', () => {
    expect(fillerByCode('f', 'Is your car blue?')).toBe('token');
    expect(fillerByCode('네', '네, 저는 괜찮아요.')).toBe('token');
    expect(fillerByCode('f')).toBeNull();
    expect(fillerByCode('네', '네.')).toBeNull();
    expect(fillerByCode('the', 'The phone is ringing.')).toBeNull();
    expect(fillerByCode('비가', '비가 오나요?')).toBeNull();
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
