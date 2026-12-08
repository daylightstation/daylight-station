import { describe, expect, it } from 'vitest';
import { parseApprovalConfig, parseDurationMs } from './RequestType.mjs';
import { HOUSEHOLD, configDocument } from './fixtures/approvalTypes.mjs';

const errorsOf = (document) => {
  const parsed = parseApprovalConfig(document, HOUSEHOLD);
  return parsed.ok ? [] : parsed.errors;
};

describe('parseApprovalConfig', () => {
  it('reads a valid file into request types', () => {
    const parsed = parseApprovalConfig(configDocument(), HOUSEHOLD);
    expect(parsed.ok).toBe(true);
    const type = parsed.config.types.get('piano.extra-game-time');
    expect(type).toMatchObject({
      entitlement: 'piano.games', claimType: 'approvals.piano-games.granted', tier: 'low',
      expiresAfterMs: 20 * 60_000, onExpiry: 'deny', denyMessage: 'optional', requiresUnlock: true,
      limits: { openPerSubject: 1, perDay: 3 },
    });
    expect(type.quorumRule.approvers).toEqual(['user_1', 'user_2']);
    expect(type.quorumRule.escalateAfterMs).toBe(5 * 60_000);
    expect(type.conditions.defaultTerms).toEqual({ minutes: 15 });
    expect(type.conditions.presets.map((p) => p.id)).toEqual(['15m', 'today']);
    expect(type.proofStrength).toBe('device');
  });

  it('names the YAML path of every error', () => {
    const errors = errorsOf(configDocument({
      subjects: ['user_9'], requesters: ['nowhere'], quorum: 3, tier: 'medium', on_expiry: 'maybe',
      escalate_after: '5 minutes', surprise: true,
    }));
    const paths = errors.map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining([
      'request_types.piano.extra-game-time.subjects[0]',
      'request_types.piano.extra-game-time.requesters[0]',
      'request_types.piano.extra-game-time.tier',
      'request_types.piano.extra-game-time.on_expiry',
      'request_types.piano.extra-game-time.escalate_after',
      'request_types.piano.extra-game-time.surprise',
    ]));
  });

  it('refuses a quorum above the approver count', () => {
    expect(errorsOf(configDocument({ quorum: 3 })).map((e) => e.path)).toContain('request_types.piano.extra-game-time.quorum');
  });

  it('refuses an unknown group, schema and top-level key', () => {
    const document = { ...configDocument({ approvers: 'grandparents' }), schema: 'v0', extra: 1 };
    expect(errorsOf(document).map((e) => e.path)).toEqual(expect.arrayContaining([
      'request_types.piano.extra-game-time.approvers', 'schema', '$.extra',
    ]));
  });

  it('checks conditions: default terms, presets, minutes and scope', () => {
    const errors = errorsOf(configDocument({
      conditions: {
        default_terms: { minutes: 15, until: 'end_of_day' },
        presets: [{ id: 'A', label: 'x', terms: { minutes: 5 } }, { id: 'b', label: 'y', terms: { hours: 1 } }],
        custom: ['minutes', 'scope', 'colour'],
      },
    }));
    const paths = errors.map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining([
      'request_types.piano.extra-game-time.conditions.default_terms',
      'request_types.piano.extra-game-time.conditions.presets[0].id',
      'request_types.piano.extra-game-time.conditions.presets[1].terms',
      'request_types.piano.extra-game-time.conditions.custom',
    ]));
  });

  it('requires minutes bounds when the sheet offers minutes', () => {
    const errors = errorsOf(configDocument({ conditions: { default_terms: { minutes: 15 }, custom: ['minutes'] } }));
    expect(errors.map((e) => e.path)).toContain('request_types.piano.extra-game-time.conditions.minutes');
  });

  it('marks a high tier as needing the biometric key', () => {
    const parsed = parseApprovalConfig(configDocument({ tier: 'high' }), HOUSEHOLD);
    expect(parsed.config.types.get('piano.extra-game-time').proofStrength).toBe('biometric');
  });
});

describe('parseDurationMs', () => {
  it('reads ISO-8601 durations', () => {
    expect(parseDurationMs('PT5M')).toBe(300_000);
    expect(parseDurationMs('PT1H30M')).toBe(5_400_000);
    expect(parseDurationMs('P1D')).toBe(86_400_000);
    expect(parseDurationMs('PT1M30S')).toBe(90_000);
    for (const bad of ['5m', 'P', 'PT', 'PT0M', 5, null]) expect(parseDurationMs(bad)).toBeNull();
  });
});
