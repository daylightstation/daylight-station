import { describe, expect, it } from 'vitest';
import { QuorumRule } from './QuorumRule.mjs';

const MIN = 60_000;

describe('QuorumRule', () => {
  it('asks one approver first and the next at each escalation step', () => {
    const rule = new QuorumRule({ approvers: ['a', 'b', 'c'], quorum: 1, escalateAfterMs: 5 * MIN });
    expect(rule.dueAt(0, 0)).toEqual(['a']);
    expect(rule.dueAt(0, 5 * MIN - 1)).toEqual(['a']);
    expect(rule.dueAt(0, 5 * MIN)).toEqual(['a', 'b']);
    expect(rule.dueAt(0, 10 * MIN)).toEqual(['a', 'b', 'c']);
    expect(rule.dueAt(0, 99 * MIN)).toEqual(['a', 'b', 'c']);
    expect(rule.nextStepAt(0, 0)).toBe(5 * MIN);
    expect(rule.nextStepAt(0, 6 * MIN)).toBe(10 * MIN);
    expect(rule.nextStepAt(0, 10 * MIN)).toBeNull();
  });

  it('asks everyone at once without an escalation step', () => {
    const rule = new QuorumRule({ approvers: ['a', 'b'] });
    expect(rule.dueAt(0, 0)).toEqual(['a', 'b']);
    expect(rule.nextStepAt(0, 0)).toBeNull();
  });

  it('asks the first two together under a two-person rule', () => {
    const rule = new QuorumRule({ approvers: ['a', 'b', 'c'], quorum: 2, escalateAfterMs: MIN });
    expect(rule.dueAt(0, 0)).toEqual(['a', 'b']);
    expect(rule.dueAt(0, MIN)).toEqual(['a', 'b', 'c']);
  });

  it('grants at quorum distinct approvals and ends on any deny', () => {
    const one = new QuorumRule({ approvers: ['a', 'b'], quorum: 1 });
    expect(one.outcome([])).toBeNull();
    expect(one.outcome([{ userId: 'a', decision: 'approve' }])).toBe('granted');
    const two = new QuorumRule({ approvers: ['a', 'b'], quorum: 2 });
    expect(two.outcome([{ userId: 'a', decision: 'approve' }])).toBeNull();
    expect(two.outcome([{ userId: 'a', decision: 'approve' }, { userId: 'a', decision: 'approve' }])).toBeNull();
    expect(two.outcome([{ userId: 'a', decision: 'approve' }, { userId: 'b', decision: 'approve' }])).toBe('granted');
    expect(two.outcome([{ userId: 'a', decision: 'approve' }, { userId: 'b', decision: 'deny' }])).toBe('denied');
  });

  it('refuses a quorum above the approvers, repeats and an empty list', () => {
    expect(() => new QuorumRule({ approvers: ['a'], quorum: 2 })).toThrow(expect.objectContaining({ code: 'QUORUM_INVALID' }));
    expect(() => new QuorumRule({ approvers: ['a', 'a'] })).toThrow(expect.objectContaining({ code: 'QUORUM_INVALID' }));
    expect(() => new QuorumRule({ approvers: [] })).toThrow(expect.objectContaining({ code: 'QUORUM_INVALID' }));
  });
});
