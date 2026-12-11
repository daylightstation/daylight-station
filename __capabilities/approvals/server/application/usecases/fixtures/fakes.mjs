/** Fakes for the approvals ports, and a workflow wired from them, for the use-case tests. */
import { IApprovalStore } from '../../ports/IApprovalStore.mjs';
import { ApprovalSteps } from '../../services/ApprovalSteps.mjs';
import { RequestLocks } from '../../services/RequestLocks.mjs';
import { RaiseApprovalRequest } from '../RaiseApprovalRequest.mjs';
import { DecideApprovalRequest } from '../DecideApprovalRequest.mjs';
import { WithdrawApprovalRequest } from '../WithdrawApprovalRequest.mjs';
import { EscalateApprovalRequests } from '../EscalateApprovalRequests.mjs';
import { ExpireApprovalRequests } from '../ExpireApprovalRequests.mjs';
import { PublishDailyBaselines } from '../PublishDailyBaselines.mjs';
import { GetApprovalRequest, ListActiveGrants } from '../GetApprovalRequest.mjs';
import { parseApprovalConfig } from '../../../domain/RequestType.mjs';
import { HOUSEHOLD, T0, TZ, configDocument } from '../../../domain/fixtures/approvalTypes.mjs';

export class MemoryStore extends IApprovalStore {
  constructor() { super(); this.rows = new Map(); }
  async list() { return [...this.rows.values()]; }
  async get(id) { return this.rows.get(id) ?? null; }
  async save(request) { this.rows.set(request.id, request); }
}

export function fakeClock(start = T0, timezone = TZ) {
  let now = start;
  return { nowMs: () => now, timezone: () => timezone, advance: (ms) => { now += ms; }, set: (ms) => { now = ms; } };
}

export function buildWorkflow({ overrides = {}, document = null, devices = null, delivered = true, refusal = null, clock = fakeClock(), handoffs = {} } = {}) {
  const parsed = parseApprovalConfig(document ?? configDocument(overrides), HOUSEHOLD);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const config = { current: () => parsed.config };
  const store = new MemoryStore();
  const cards = [];
  const dismissed = [];
  const announced = [];
  const notifier = {
    notifyApprover: async (card) => { cards.push(card); return { delivered: typeof delivered === 'function' ? delivered(card) : delivered, transport: 'push-android' }; },
    dismiss: async (input) => { dismissed.push(input); },
    announce: (outcome) => { announced.push(outcome); },
  };
  const published = [];
  const grants = {
    publish: async (grant) => { published.push(grant); },
    refusal: async () => refusal,
  };
  const deviceMap = devices ?? { user_1: { device: ['phone'], biometric: ['phone'] }, user_2: { device: ['phone2'], biometric: [] } };
  const directory = {
    devicesFor: async (userId, strength) => deviceMap[userId]?.[strength] ?? [],
    displayName: (userId) => ({ user_1: 'Parent One', user_2: 'Parent Two', user_3: 'Kid Three' }[userId] ?? userId),
  };
  let challengeSeq = 0;
  const challenges = { issue: ({ deviceId, subject, ttlMs }) => ({ id: `c-${++challengeSeq}`, nonce: `nonce-${challengeSeq}`, deviceId, subject, ttlMs }) };
  const audit = { rows: [], append: async (row) => { audit.rows.push(row); } };
  let idSeq = 0;
  const ids = { next: () => `apr-${String(++idSeq).padStart(16, '0')}` };
  const locks = new RequestLocks();
  const steps = new ApprovalSteps({ store, config, notifier, grants, directory, challenges, audit, clock, handoffs });
  return {
    clock, store, config, cards, dismissed, announced, published, audit, steps,
    raise: new RaiseApprovalRequest({ store, config, grants, ids, steps, locks }),
    decide: new DecideApprovalRequest({ store, config, steps, locks }),
    withdraw: new WithdrawApprovalRequest({ store, config, steps, locks }),
    escalate: new EscalateApprovalRequests({ store, config, steps, locks }),
    expire: new ExpireApprovalRequests({ store, config, steps, locks }),
    baselines: new PublishDailyBaselines({ store, config, grants, steps }),
    get: new GetApprovalRequest({ store, directory }),
    grantsFor: new ListActiveGrants({ store, config, clock }),
  };
}

export const RAISE = Object.freeze({ type: 'piano.extra-game-time', subjectId: 'user_3', deviceId: 'piano', item: { contentId: 'piano-game:skyline', label: 'Skyline' } });

export const proven = (userId, { deviceId = 'phone', biometric = false } = {}) => ({ userId, deviceId, keyId: biometric ? 'bio-1' : 'dev-1', biometric });
