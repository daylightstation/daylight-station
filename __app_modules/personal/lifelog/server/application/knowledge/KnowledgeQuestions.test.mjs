import { describe, it, expect, vi } from 'vitest';
import { KnowledgeQuestions } from './KnowledgeQuestions.mjs';
import { createKnowledgeCallbackTokens } from '../../adapters/knowledge/KnowledgeCallbackTokens.mjs';
import { createKnowledgePrincipalAuthority } from '../../adapters/knowledge/KnowledgePrincipalAuthority.mjs';
import { memoryStore, nextId, AS_OF, TZ, evidence } from './fixtures.testHelpers.mjs';
import { loop } from '../../domain/knowledge/fixtures.testHelpers.mjs';
const secret = 'synthetic-webhook-secret';
function setup({
  objects,
  enabled = true,
  health,
  state,
  attentionBudget = null,
  activationDate = '2026-11-03',
  armOverrides
} = {}) {
  const item = loop(),
    store = memoryStore({
      objects: objects ?? {
        [item.id]: item
      },
      ...(health ? {
        health
      } : {}),
      ...(state ? {
        state
      } : {})
    });
  const tokens = createKnowledgeCallbackTokens();
  const identityForUser = username => ({
    username,
    senderId: username === 'sample' ? '101' : '202',
    conversationId: username === 'sample' ? 'telegram:b42_c101' : 'telegram:b42_c202'
  });
  const authority = createKnowledgePrincipalAuthority({
    webhookSecret: secret,
    clock: () => AS_OF,
    identityForSender: id => id === '101' ? identityForUser('sample') : id === '202' ? identityForUser('other') : null
  });
  const sources = {
    readByRefs: vi.fn(async () => [evidence()])
  };
  const service = new KnowledgeQuestions({
    attentionBudget,
    enabled,
    store,
    evidence: sources,
    tokens,
    verifyPrincipal: authority.verify,
    identityForUser,
    userTimezone: () => TZ,
    nextId: nextId(),
    activationDate: () => activationDate,
    armOverrides,
    logger: {
      warn() {}
    }
  });
  const principal = (callbackData, extra = {}) => {
    const username = extra.username ?? 'sample',
      identity = identityForUser(username);
    return authority.attest({
      webhookSecret: secret,
      event: {
        platform: 'telegram',
        platformUserId: identity.senderId,
        conversationId: identity.conversationId,
        type: extra.type ?? 'callback',
        messageId: extra.messageId ?? '99',
        metadata: {
          senderId: identity.senderId,
          chatId: identity.senderId,
          chatType: 'private',
          replyToMessageId: extra.replyToMessageId ?? null
        },
        payload: {
          callbackId: extra.callbackId ?? 'callback-1',
          callbackData
        }
      },
      forwarded: extra.forwarded ?? false
    });
  };
  return {
    service,
    store,
    tokens,
    authority,
    principal,
    identityForUser,
    sources
  };
}
const select = d => d.service.selectForMorning({
  username: 'sample',
  askDate: '2026-11-03',
  asOf: AS_OF,
  max: 2
});
async function prepared(d, channel = 'morning') {
  const selected = await select(d);
  return d.service.prepareDelivery({
    username: 'sample',
    conversationId: 'telegram:b42_c101',
    selectionId: selected.selectionId,
    askDate: '2026-11-03',
    channel,
    questionIds: selected.questions.map(q => q.id),
    asOf: AS_OF
  });
}
async function delivered(d) {
  const result = await prepared(d);
  await d.service.recordDelivery({
    username: 'sample',
    deliveryId: result.deliveryId,
    botMessageId: '99',
    asOf: AS_OF
  });
  return result;
}
const actionData = (delivery, action, d) => delivery.choices.flat().find(button => d.tokens.decode(button.callback_data)?.action === action).callback_data;
async function reply(d, delivery, action, extra = {}) {
  const raw = actionData(delivery, action, d),
    decoded = d.tokens.decode(raw),
    principal = d.principal(raw, extra);
  return d.service.reply({
    principal,
    token: decoded.nonce,
    action,
    botMessageId: extra.messageId ?? '99',
    receiptId: principal.receiptId,
    asOf: extra.asOf ?? AS_OF + 1000
  });
}
describe('durable knowledge questions', () => {
  it('uses today askDate, preserves a stable selection, and counts nothing until ACK', async () => {
    const d = setup(),
      first = await select(d),
      second = await select(d);
    expect(first).toMatchObject({
      mode: 'knowledge',
      queuedCount: 0
    });
    expect(first.questions).toHaveLength(1);
    expect(first.selectionId).toBe(second.selectionId);
    expect((await d.store.read({
      username: 'sample'
    })).asks).toEqual([]);
    const a = await prepared(d),
      b = await prepared(d);
    expect(a.sendAllowed).toBe(true);
    expect(b.sendAllowed).toBe(false);
    expect(a.deliveryId).toBe(b.deliveryId);
    expect((await d.store.read({
      username: 'sample'
    })).asks).toEqual([]);
    await d.service.recordDelivery({
      username: 'sample',
      deliveryId: a.deliveryId,
      botMessageId: '99',
      asOf: AS_OF
    });
    await d.service.recordDelivery({
      username: 'sample',
      deliveryId: a.deliveryId,
      botMessageId: '99',
      asOf: AS_OF
    });
    expect((await d.store.read({
      username: 'sample'
    })).asks).toHaveLength(1);
  });
  it('distinguishes healthy empty from disabled/stale/unhealthy and honors exact36h freshness', async () => {
    // Healthy but empty: the ordinary question fills the morning, recorded as the legacy arm.
    expect((await select(setup({
      objects: {}
    })))).toMatchObject({ mode: 'legacy', reason: 'control', questions: [] });
    expect((await select(setup({
      enabled: false
    }))).mode).toBe('legacy');
    const base = {
      available: true,
      conflicted: false,
      recovering: false,
      lastSweepAt: AS_OF - 36 * 3600000
    };
    expect((await select(setup({
      health: base
    }))).mode).toBe('knowledge');
    expect((await select(setup({
      health: {
        ...base,
        lastSweepAt: base.lastSweepAt - 1
      }
    }))).mode).toBe('legacy');
  });
  it.each([['yes', 'answered'], ['not_yet', 'waiting'], ['drop', 'dropped']])('applies %s once and preserves user pins', async (action, status) => {
    const original = loop({
        pinned: ['status']
      }),
      d = setup({
        objects: {
          [original.id]: original
        }
      }),
      delivery = await delivered(d);
    expect((await reply(d, delivery, action)).status).toBe('applied');
    const updated = (await d.store.read({
      username: 'sample'
    })).objects[original.id];
    expect(updated.status).toBe(status);
    expect(updated.pinned).toEqual(['status']);
    expect((await reply(d, delivery, action, {
      callbackId: 'another-callback'
    })).status).toBe('already_applied');
  });
  it('rejects unacknowledged, unknown, expired, wrong-user, forwarded and forged-principal callbacks', async () => {
    const d = setup(),
      delivery = await prepared(d);
    await expect(reply(d, delivery, 'yes')).rejects.toThrow();
    await d.service.recordDelivery({
      username: 'sample',
      deliveryId: delivery.deliveryId,
      botMessageId: '99',
      asOf: AS_OF
    });
    await expect(reply(d, delivery, 'yes', {
      username: 'other'
    })).rejects.toThrow();
    await expect(reply(d, delivery, 'yes', {
      messageId: '100'
    })).rejects.toThrow();
    await expect(reply(d, delivery, 'yes', {
      asOf: AS_OF + 8 * 86400000
    })).rejects.toThrow();
    const raw = actionData(delivery, 'yes', d),
      p = d.principal(raw),
      nonce = d.tokens.decode(raw).nonce;
    await expect(d.service.reply({
      principal: Object.freeze({
        ...p
      }),
      token: nonce,
      action: 'yes',
      botMessageId: '99',
      receiptId: p.receiptId,
      asOf: AS_OF
    })).rejects.toThrow();
    await expect(d.service.reply({
      principal: p,
      token: nonce,
      action: 'yes',
      botMessageId: '99',
      receiptId: 'forged',
      asOf: AS_OF
    })).rejects.toThrow();
  });
  it('refuses forwarded callbacks and callback principals masquerading as journal entries', async () => {
    const d = setup(),
      delivery = await delivered(d);
    await expect(reply(d, delivery, 'yes', {
      forwarded: true
    })).rejects.toThrow('KNOWLEDGE_AUTHORED_INPUT_REQUIRED');
    await expect(d.service.attributeEntry({
      principal: d.principal('debrief:ask'),
      sourceId: 'source-forged',
      length: 20,
      asOf: AS_OF + 1000
    })).rejects.toThrow('KNOWLEDGE_ENTRY_REQUIRED');
    expect((await d.store.read({
      username: 'sample'
    })).asks[0].response).toBeNull();
  });
  it('makes concurrent conflicting callbacks settle one response only', async () => {
    const d = setup(),
      delivery = await delivered(d);
    const result = await Promise.all([reply(d, delivery, 'yes'), reply(d, delivery, 'drop', {
      callbackId: 'callback-2'
    })]);
    expect(result.map(r => r.status).sort()).toEqual(['already_applied', 'applied']);
    expect((await d.store.read({
      username: 'sample'
    })).asks[0].response.action).toBe('yes');
  });
  it('cancels known failed sends and quarantines uncertain sends without counting asks', async () => {
    const d = setup(),
      one = await prepared(d);
    await d.service.recordDeliveryFailure({
      username: 'sample',
      deliveryId: one.deliveryId,
      uncertain: false,
      asOf: AS_OF
    });
    const two = await prepared(d);
    expect(two.sendAllowed).toBe(true);
    expect(two.deliveryId).not.toBe(one.deliveryId);
    await d.service.recordDeliveryFailure({
      username: 'sample',
      deliveryId: two.deliveryId,
      uncertain: true,
      asOf: AS_OF
    });
    expect((await prepared(d)).sendAllowed).toBe(false);
    expect((await d.store.read({
      username: 'sample'
    })).asks).toEqual([]);
  });
  it('refuses a saved selection once sweep health becomes stale before sending', async () => {
    const d = setup(),
      selection = await select(d);
    d.store.users.get('sample').health.lastSweepAt = AS_OF - 36 * 3600000 - 1;
    await expect(d.service.prepareDelivery({
      username: 'sample',
      conversationId: 'telegram:b42_c101',
      selectionId: selection.selectionId,
      askDate: '2026-11-03',
      channel: 'morning',
      questionIds: selection.questions.map(q => q.id),
      asOf: AS_OF
    })).rejects.toThrow('KNOWLEDGE_UNAVAILABLE');
    expect((await d.store.read({
      username: 'sample'
    })).state.deliveries).toBeUndefined();
  });
  it('expires an uncertain reservation instead of permanently blocking its selection', async () => {
    const d = setup(),
      one = await prepared(d);
    await d.service.recordDeliveryFailure({
      username: 'sample',
      deliveryId: one.deliveryId,
      uncertain: true,
      asOf: AS_OF
    });
    const stored = d.store.users.get('sample');
    stored.state.deliveries[one.deliveryId].expiresAt = AS_OF;
    const next = await prepared(d);
    expect(next.sendAllowed).toBe(true);
    expect(next.deliveryId).not.toBe(one.deliveryId);
    expect((await d.store.read({
      username: 'sample'
    })).state.deliveries[one.deliveryId].status).toBe('expired');
  });
  it('keeps five quiz rows with original age, works offline, and Done changes no loop', async () => {
    const objects = Object.fromEntries(Array.from({
      length: 8
    }, (_, i) => {
      const item = loop({
        id: 'loop.sample-' + i,
        title: 'Task ' + i
      });
      return [item.id, item];
    }));
    const d = setup({
        objects
      }),
      morning = await delivered(d);
    expect((await select(d)).queuedCount).toBe(5);
    const p = d.principal('debrief:ask');
    const quiz = await d.service.nextQuiz({
      principal: p,
      asOf: AS_OF + 1000
    });
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.sendAllowed).toBe(true);
    await d.service.recordDelivery({
      username: 'sample',
      deliveryId: quiz.deliveryId,
      botMessageId: '100',
      asOf: AS_OF + 1000
    });
    const before = (await d.store.read({
      username: 'sample'
    })).objects;
    const done = actionData(quiz, 'done', d);
    await d.service.done({
      principal: d.principal(done, {
        messageId: '100',
        callbackId: 'done-1'
      }),
      asOf: AS_OF + 2000
    });
    expect((await d.store.read({
      username: 'sample'
    })).objects).toEqual(before);
    expect((await d.store.read({
      username: 'sample'
    })).state.quizSession).toBeNull();
  });
  it('prepares a bounded echo from validated normal loops and accepts only its acknowledged looks-right token', async () => {
    const item = loop(),
      privateItem = loop({
        id: 'loop.private',
        title: 'Private secret',
        sensitivity: 'private',
        ask_policy: 'never'
      });
    const d = setup({
      objects: {
        [item.id]: item,
        [privateItem.id]: privateItem
      },
      state: {
        echoCandidates: {
          'extract-1': {
            runId: 'extract-1',
            objectIds: [item.id, privateItem.id],
            reviewCount: 1,
            createdAt: AS_OF,
            status: 'ready'
          }
        }
      }
    });
    const delivery = await d.service.prepareEcho({
      username: 'sample',
      runId: 'extract-1',
      asOf: AS_OF
    });
    expect(delivery.questions).toHaveLength(1);
    expect(delivery.questions[0].text).toContain('Sample reply');
    expect(delivery.questions[0].text).not.toContain('Private secret');
    await expect(reply(d, delivery, 'looks_right')).rejects.toThrow();
    await d.service.recordDelivery({
      username: 'sample',
      deliveryId: delivery.deliveryId,
      botMessageId: '99',
      asOf: AS_OF
    });
    expect((await reply(d, delivery, 'looks_right')).status).toBe('applied');
    const snapshot = await d.store.read({
      username: 'sample'
    });
    expect(snapshot.asks).toEqual([]);
    expect(snapshot.objects).toEqual({
      [item.id]: item,
      [privateItem.id]: privateItem
    });
    expect((await d.service.prepareEcho({
      username: 'sample',
      runId: 'extract-1',
      asOf: AS_OF
    })).sendAllowed).toBe(false);
  });
  it('prepares one private Monday review after05:00 and binds confirmation to its own token', async () => {
    const monday = Date.parse('2026-11-09T13:00Z'),
      person = {
        ...loop({
          id: 'person.sample',
          kind: 'person',
          title: 'Sample',
          status: 'candidate'
        }),
        names: ['Sample'],
        aliases: []
      };
    const d = setup({
      objects: {
        [person.id]: person
      },
      state: {
        pendingReviews: [{
          id: 'review-1',
          reason: 'person_confirmation',
          proposal: {
            id: 'review-1',
            op: 'propose_entity',
            target: person.id,
            evidenceRef: 'journalist:msg:source-1',
            quote: 'Sample',
            fields: {
              kind: 'person',
              name: 'Sample'
            }
          },
          createdAt: AS_OF
        }]
      },
      health: {
        available: true,
        conflicted: false,
        recovering: false,
        lastSweepAt: monday
      }
    });
    expect(await d.service.prepareWeeklyReview({
      username: 'sample',
      asOf: monday - 1
    })).toMatchObject({
      status: 'not_due'
    });
    const delivery = await d.service.prepareWeeklyReview({
      username: 'sample',
      asOf: monday
    });
    expect(delivery.sendAllowed).toBe(true);
    expect(delivery.questions).toHaveLength(1);
    expect((await d.service.prepareWeeklyReview({
      username: 'sample',
      asOf: monday
    })).sendAllowed).toBe(false);
    await expect(reply(d, delivery, 'confirm', {
      asOf: monday
    })).rejects.toThrow();
    await d.service.recordDelivery({
      username: 'sample',
      deliveryId: delivery.deliveryId,
      botMessageId: '99',
      asOf: monday
    });
    expect((await reply(d, delivery, 'confirm', {
      asOf: monday + 1000
    })).status).toBe('applied');
    expect((await d.store.read({
      username: 'sample'
    })).objects[person.id].status).toBe('active');
    expect((await d.store.read({
      username: 'sample'
    })).asks).toEqual([]);
  });
  it('binds existing quiz controls to the active acknowledged quiz message', async () => {
    const objects = Object.fromEntries(Array.from({
        length: 4
      }, (_, i) => {
        const item = loop({
          id: 'loop.control-' + i
        });
        return [item.id, item];
      })),
      d = setup({
        objects
      });
    await delivered(d);
    const quiz = await d.service.nextQuiz({
      principal: d.principal('debrief:ask'),
      asOf: AS_OF
    });
    await d.service.recordDelivery({
      username: 'sample',
      deliveryId: quiz.deliveryId,
      botMessageId: '100',
      asOf: AS_OF
    });
    await expect(d.service.quizControl({
      principal: d.principal('journal:skip', {
        messageId: '99'
      }),
      asOf: AS_OF + 1000
    })).rejects.toThrow();
    const principal = d.principal('journal:skip', {
      messageId: '100',
      callbackId: 'skip-control'
    });
    expect((await d.service.quizControl({
      principal,
      asOf: AS_OF + 1000
    })).action).toBe('skip');
    const updated = (await d.store.read({
      username: 'sample'
    })).objects[quiz.questions[0].objectId];
    expect(updated.loop.ask.deferred_until).toBe('2026-11-06');
    expect(await d.service.hasActiveQuiz({
      principal
    })).toBe(false);
  });
  it('expires a seven-day quiz backlog without refreshing its original age', async () => {
    const objects = Object.fromEntries(Array.from({
      length: 4
    }, (_, i) => {
      const item = loop({
        id: 'loop.aged-' + i
      });
      return [item.id, item];
    }));
    const d = setup({
      objects
    });
    await delivered(d);
    const initial = (await d.store.read({
      username: 'sample'
    })).quiz;
    expect(initial).toHaveLength(2);
    const later = AS_OF + 7 * 86400000,
      stored = d.store.users.get('sample');
    stored.health.lastSweepAt = later;
    const selection = await d.service.selectForMorning({
      username: 'sample',
      askDate: '2026-11-10',
      asOf: later
    });
    expect(selection.queuedCount).toBe(2);
    const refreshed = (await d.store.read({
      username: 'sample'
    })).quiz;
    expect(refreshed.some(row => initial.some(old => old.objectId === row.objectId))).toBe(false);
    expect((await d.store.read({
      username: 'sample'
    })).state.quizHistory[initial[0].objectId].enqueuedAt).toBe(AS_OF);
  });
  it('keeps concurrent users deliveries and callbacks independent', async () => {
    const d = setup();
    const selections = await Promise.all(['sample', 'other'].map(username => d.service.selectForMorning({
      username,
      askDate: '2026-11-03',
      asOf: AS_OF
    })));
    const deliveries = await Promise.all(selections.map((selection, i) => {
      const username = i ? 'other' : 'sample';
      return d.service.prepareDelivery({
        username,
        conversationId: d.identityForUser(username).conversationId,
        selectionId: selection.selectionId,
        askDate: '2026-11-03',
        channel: 'morning',
        questionIds: selection.questions.map(q => q.id),
        asOf: AS_OF
      });
    }));
    await Promise.all(deliveries.map((delivery, i) => d.service.recordDelivery({
      username: i ? 'other' : 'sample',
      deliveryId: delivery.deliveryId,
      botMessageId: '99',
      asOf: AS_OF
    })));
    await Promise.all([reply(d, deliveries[0], 'yes'), reply(d, deliveries[1], 'drop', {
      username: 'other'
    })]);
    expect((await d.store.read({
      username: 'sample'
    })).objects['loop.application-reply'].status).toBe('answered');
    expect((await d.store.read({
      username: 'other'
    })).objects['loop.application-reply'].status).toBe('dropped');
  });
  it('attributes direct replies first, then the 36h window; an ambiguous window is engagement without an answer', async () => {
    const d = setup(),
      delivery = await delivered(d);
    const p = d.principal('', {
      type: 'text',
      messageId: '120',
      replyToMessageId: '99'
    });
    expect((await d.service.attributeEntry({
      principal: p,
      sourceId: 'source-new',
      length: 20,
      asOf: AS_OF + 1000
    })).attribution).toBe('reply_to');
    const other = setup({
      objects: {
        'loop.one': loop({
          id: 'loop.one'
        }),
        'loop.two': loop({
          id: 'loop.two'
        })
      }
    });
    await delivered(other);
    expect((await other.service.attributeEntry({
      principal: other.principal('', {
        type: 'text',
        messageId: '120'
      }),
      sourceId: 'source-new',
      length: 20,
      asOf: AS_OF + 1000
    })).attribution).toBe('window');
  });
});
it('rechecks due-date and morning ask-policy edits made after selection before preparing tokens', async () => {
  for (const edit of [object => {
    object.loop.due = '2026-11-10';
  }, object => {
    object.ask_policy = 'user_initiated';
  }]) {
    const d = setup(),
      selection = await select(d);
    edit(d.store.users.get('sample').objects['loop.application-reply']);
    const delivery = await d.service.prepareDelivery({
      username: 'sample',
      conversationId: 'telegram:b42_c101',
      selectionId: selection.selectionId,
      askDate: '2026-11-03',
      channel: 'morning',
      questionIds: selection.questions.map(q => q.id),
      asOf: AS_OF
    });
    expect(delivery.questions).toEqual([]);
    expect(delivery.choices).toEqual([]);
  }
});
it.each(['prepared', 'delivered'])('clears an expired %s quiz so a current-day Ask can continue', async status => {
  const objects = Object.fromEntries(Array.from({
      length: 4
    }, (_, i) => {
      const item = loop({
        id: 'loop.expiry-' + i
      });
      return [item.id, item];
    })),
    d = setup({
      objects
    });
  await delivered(d);
  const old = await d.service.nextQuiz({
    principal: d.principal('debrief:ask'),
    asOf: AS_OF
  });
  if (status === 'delivered') await d.service.recordDelivery({
    username: 'sample',
    deliveryId: old.deliveryId,
    botMessageId: '100',
    asOf: AS_OF
  });
  const later = AS_OF + 8 * 86400000;
  d.store.users.get('sample').health.lastSweepAt = later;
  const selected = await d.service.selectForMorning({
    username: 'sample',
    askDate: '2026-11-11',
    asOf: later
  });
  const morning = await d.service.prepareDelivery({
    username: 'sample',
    conversationId: 'telegram:b42_c101',
    selectionId: selected.selectionId,
    askDate: '2026-11-11',
    channel: 'morning',
    questionIds: selected.questions.map(q => q.id),
    asOf: later
  });
  await d.service.recordDelivery({
    username: 'sample',
    deliveryId: morning.deliveryId,
    botMessageId: '101',
    asOf: later
  });
  const next = await d.service.nextQuiz({
    principal: d.principal('debrief:ask', {
      messageId: '101'
    }),
    asOf: later
  });
  expect(next.sendAllowed).toBe(true);
  expect(next.deliveryId).not.toBe(old.deliveryId);
  expect((await d.store.read({
    username: 'sample'
  })).state.deliveries[old.deliveryId].status).toBe('expired');
});
it('returns an explicit expired outcome for an old morning Ask instead of using another day queue', async () => {
  const d = setup({
    objects: {
      'loop.one': loop({
        id: 'loop.one'
      }),
      'loop.two': loop({
        id: 'loop.two'
      }),
      'loop.three': loop({
        id: 'loop.three'
      })
    }
  });
  await delivered(d);
  const later = AS_OF + 86400000;
  d.store.users.get('sample').health.lastSweepAt = later;
  expect(await d.service.nextQuiz({
    principal: d.principal('debrief:ask'),
    asOf: later
  })).toMatchObject({
    status: 'expired',
    sendAllowed: false
  });
  expect((await d.store.read({
    username: 'sample'
  })).state.quizSession).toBeUndefined();
});
it('records engagement and short-answer extraction eligibility for a two-question reply without answering either loop', async () => {
  const d = setup({
    objects: {
      'loop.one': loop({
        id: 'loop.one'
      }),
      'loop.two': loop({
        id: 'loop.two'
      })
    }
  });
  await delivered(d);
  const result = await d.service.attributeEntry({
    principal: d.principal('', {
      type: 'text',
      messageId: '120',
      replyToMessageId: '99'
    }),
    sourceId: 'short-answer',
    length: 3,
    asOf: AS_OF + 1000
  });
  expect(result).toMatchObject({
    attribution: 'reply_to',
    attributedAnswer: true,
    askIds: []
  });
  const snapshot = await d.store.read({
    username: 'sample'
  });
  // Engaged, not answered: neither loop's status or answer changes.
  expect(snapshot.asks.map(row => row.response?.action)).toEqual(['engaged', 'engaged']);
  expect(Object.values(snapshot.state.messageReplies)).toHaveLength(1);
});
it('withdraws a selected question when a journal edit revokes its only evidence before delivery', async () => {
  const d = setup(),
    selection = await select(d);
  d.sources.readRevocations = async () => ['journalist:msg:source-old'];
  const delivery = await d.service.prepareDelivery({
    username: 'sample',
    conversationId: 'telegram:b42_c101',
    selectionId: selection.selectionId,
    askDate: '2026-11-03',
    channel: 'morning',
    questionIds: selection.questions.map(q => q.id),
    asOf: AS_OF
  });
  expect(delivery.questions).toEqual([]);
  expect((await d.store.read({
    username: 'sample'
  })).objects['loop.application-reply'].evidence[0].quote).toBe('I will wait for a reply');
});
it('checks shared attention before preparing KB controls and leaves no receipt on denial', async () => {
  const attentionBudget = {
    reserve: vi.fn(async () => ({
      allowed: false,
      reason: 'daily_budget'
    }))
  };
  const d = setup({
    attentionBudget
  });
  expect(await prepared(d)).toMatchObject({
    sendAllowed: false,
    status: 'attention_denied'
  });
  expect(Object.keys((await d.store.read({
    username: 'sample'
  })).state.deliveries ?? {})).toHaveLength(0);
});
it('correlates the KB receipt with shared reservation and acknowledges only after delivery', async () => {
  const attentionBudget = {
    reserve: vi.fn(async () => ({
      allowed: true,
      reservationId: 'attention-shared'
    })),
    acknowledge: vi.fn(async () => ({
      applied: true
    })),
    fail: vi.fn()
  };
  const d = setup({
    attentionBudget
  });
  const p = await prepared(d);
  expect(p.attentionReservationId).toBe('attention-shared');
  expect(attentionBudget.acknowledge).not.toHaveBeenCalled();
  await d.service.recordDelivery({
    username: 'sample',
    deliveryId: p.deliveryId,
    botMessageId: '99',
    asOf: AS_OF
  });
  expect(attentionBudget.acknowledge).toHaveBeenCalledWith(expect.objectContaining({
    reservationId: 'attention-shared',
    botMessageId: '99'
  }));
  const h = await d.service.attentionHistory({
    username: 'sample',
    askDate: '2026-11-03',
    asOf: AS_OF
  });
  expect(h.deliveries).toHaveLength(1);
  expect(h.deliveries[0]).toMatchObject({
    reservationId: 'attention-shared',
    questionUnits: 1,
    day: '2026-11-03'
  });
  expect(JSON.stringify(h)).not.toContain('Application reply');
});
it('preserves an acknowledged KB send when Work ACK storage fails and prevents another send', async () => {
  const attentionBudget = {
    reserve: vi.fn(async () => ({
      allowed: true,
      reservationId: 'shared'
    })),
    acknowledge: vi.fn(async () => {
      throw Error('work disk');
    }),
    fail: vi.fn()
  };
  const d = setup({
      attentionBudget
    }),
    p = await prepared(d);
  await expect(d.service.recordDelivery({
    username: 'sample',
    deliveryId: p.deliveryId,
    botMessageId: '99',
    asOf: AS_OF
  })).rejects.toThrow('work disk');
  expect((await prepared(d)).sendAllowed).toBe(false);
  expect((await d.service.attentionHistory({
    username: 'sample',
    askDate: '2026-11-03',
    asOf: AS_OF
  })).deliveries).toHaveLength(1);
});
it('quarantines the shared reservation on uncertain KB send failure', async () => {
  const attentionBudget = {
    reserve: vi.fn(async () => ({
      allowed: true,
      reservationId: 'shared'
    })),
    acknowledge: vi.fn(),
    fail: vi.fn(async () => ({
      applied: true
    }))
  };
  const d = setup({
      attentionBudget
    }),
    p = await prepared(d);
  await d.service.recordDeliveryFailure({
    username: 'sample',
    deliveryId: p.deliveryId,
    uncertain: true,
    asOf: AS_OF
  });
  expect(attentionBudget.fail).toHaveBeenCalledWith(expect.objectContaining({
    reservationId: 'shared',
    uncertain: true
  }));
  expect((await prepared(d)).sendAllowed).toBe(false);
});
function pendingReviewFixture(count = 5) {
  const objects = {},
    pendingReviews = [];
  for (let n = 0; n < count; n++) {
    const id = 'person.sample' + n;
    objects[id] = {
      ...loop({
        id,
        kind: 'person',
        title: 'Sample' + n,
        status: 'candidate'
      }),
      names: ['Sample' + n],
      aliases: []
    };
    pendingReviews.push({
      id: 'review-' + n,
      reason: 'person_confirmation',
      createdAt: AS_OF,
      proposal: {
        id: 'review-' + n,
        op: 'propose_entity',
        target: id,
        evidenceRef: 'journalist:msg:source-1',
        quote: 'Sample' + n,
        fields: {
          kind: 'person',
          name: 'Sample' + n
        }
      }
    });
  }
  const d = setup({
    objects,
    state: {
      pendingReviews
    }
  });
  d.sources.readByRefs.mockResolvedValue([evidence({
    content: 'I met ' + Array.from({
      length: count
    }, (_, n) => 'Sample' + n).join(' ') + '.'
  })]);
  return d;
}
it('publishes only bounded eligible review IDs and requires an independently verified KB principal to open controls', async () => {
  const d = pendingReviewFixture(),
    pending = await d.service.pendingReview({
      username: 'sample',
      asOf: AS_OF,
      max: 5
    });
  expect(pending.ids).toHaveLength(5);
  expect(JSON.stringify(pending)).not.toContain('Sample0');
  expect((await d.store.read({
    username: 'sample'
  })).state.deliveries).toBeUndefined();
  await expect(d.service.openReview({
    principal: {
      username: 'sample',
      authored: true
    },
    ids: pending.ids,
    asOf: AS_OF
  })).rejects.toThrow();
  const p = d.principal('w1:bound-optin');
  const delivery = await d.service.openReview({
    principal: p,
    ids: pending.ids,
    asOf: AS_OF
  });
  expect(delivery.questions).toHaveLength(5);
  expect(delivery.sendAllowed).toBe(true);
  expect((await d.store.read({
    username: 'sample'
  })).objects['person.sample0'].status).toBe('candidate');
});
it('keeps review revision semantic across unrelated receipts and honors revocations plus local exclusions', async () => {
  const d = pendingReviewFixture(),
    first = await d.service.pendingReview({
      username: 'sample',
      asOf: AS_OF,
      max: 5
    });
  const s = await d.store.read({
    username: 'sample'
  });
  s.revision++;
  s.state.unrelated = 'bookkeeping';
  d.store.users.set('sample', s);
  expect((await d.service.pendingReview({
    username: 'sample',
    asOf: AS_OF,
    max: 5
  })).revision).toBe(first.revision);
  expect((await d.service.pendingReview({
    username: 'sample',
    asOf: AS_OF,
    max: 5,
    excludeIds: first.ids
  })).ids).toHaveLength(0);
  s.state.invalidatedRefs = ['journalist:msg:source-1'];
  d.store.users.set('sample', s);
  expect((await d.service.pendingReview({
    username: 'sample',
    asOf: AS_OF,
    max: 5
  })).ids).toHaveLength(0);
});
it('exposes a strict linked Work eligibility mask with no private KB content', async () => {
  const d = setup({
    objects: {
      'loop.private': loop({
        id: 'loop.private',
        ask_policy: 'never'
      })
    }
  });
  const mask = await d.service.attentionEligibility({
    username: 'sample',
    kbObjectIds: ['loop.private', 'loop.missing'],
    asOf: AS_OF
  });
  expect(mask['loop.private'].allowed).toBe(false);
  expect(mask['loop.missing'].allowed).toBe(false);
  expect(JSON.stringify(mask)).not.toContain('Sample reply');
});
it('an opted-in review receipt cannot prepare and send the same private suggestions twice', async () => {
  const d = pendingReviewFixture(),
    pending = await d.service.pendingReview({
      username: 'sample',
      asOf: AS_OF
    }),
    p = d.principal('w1:review-once');
  const first = await d.service.openReview({
    principal: p,
    ids: pending.ids,
    asOf: AS_OF
  });
  await d.service.recordDelivery({
    username: 'sample',
    deliveryId: first.deliveryId,
    botMessageId: '99',
    asOf: AS_OF
  });
  expect((await d.service.openReview({
    principal: p,
    ids: pending.ids,
    asOf: AS_OF
  })).sendAllowed).toBe(false);
});
it('keeps the five private review controls after opt-in outside unsolicited attention history', async () => {
  const d = pendingReviewFixture(),
    pending = await d.service.pendingReview({
      username: 'sample',
      asOf: AS_OF
    }),
    delivery = await d.service.openReview({
      principal: d.principal('w1:opt-in'),
      ids: pending.ids,
      asOf: AS_OF
    });
  await d.service.recordDelivery({
    username: 'sample',
    deliveryId: delivery.deliveryId,
    botMessageId: '99',
    asOf: AS_OF
  });
  expect((await d.service.attentionHistory({
    username: 'sample',
    asOf: AS_OF
  })).deliveries).toHaveLength(0);
});
it('returns only normal, grounded link choices to the configured private destination', async () => {
  const object = loop({
      evidence: [{
        ref: 'journalist:msg:source-1',
        date: '2026-11-02',
        quote: 'I will contact Sample on Monday',
        source: 'user'
      }]
    }),
    d = setup({
      objects: {
        [object.id]: object,
        'loop.secret': loop({
          id: 'loop.secret',
          sensitivity: 'sensitive'
        }),
        'loop.never': loop({
          id: 'loop.never',
          ask_policy: 'never'
        })
      }
    }),
    input = {
      username: 'sample',
      senderId: '101',
      conversationId: 'telegram:b42_c101',
      asOf: AS_OF,
      max: 3,
      cursor: 0
    };
  input.principal = d.principal(null, {
    type: 'text'
  });
  const result = await d.service.linkCandidates(input);
  expect(result.items).toHaveLength(1);
  expect(result.items[0]).toMatchObject({
    id: object.id,
    basisRefs: ['journalist:msg:source-1']
  });
  expect(JSON.stringify(result)).not.toContain('I will contact');
  expect((await d.service.linkCandidates({
    ...input,
    conversationId: 'other'
  })).items).toHaveLength(0);
});
it('caller explicitRequest cannot bypass a spent shared budget', async () => {
  const reserve = vi.fn(async () => ({
    allowed: false,
    reason: 'daily_budget'
  }));
  const d = setup({
    attentionBudget: {
      reserve
    }
  });
  const selection = await d.service.selectForMorning({
    username: 'sample',
    askDate: '2026-11-03',
    asOf: AS_OF
  });
  const result = await d.service.prepareDelivery({
    username: 'sample',
    conversationId: 'telegram:b42_c101',
    selectionId: selection.selectionId,
    askDate: '2026-11-03',
    channel: 'morning',
    questionIds: selection.questions.map(q => q.id),
    asOf: AS_OF,
    explicitRequest: true
  });
  expect(result.sendAllowed).toBe(false);
  expect(reserve).toHaveBeenCalled();
});
it('opens exactly the owner-eligible filtered review IDs rather than the first unfiltered batch', async () => {
  const d = pendingReviewFixture(6);
  const selected = await d.service.pendingReview({
    username: 'sample',
    asOf: AS_OF,
    max: 1,
    excludeIds: ['review-0', 'review-1', 'review-2', 'review-3', 'review-4']
  });
  expect(selected.ids).toEqual(['review-5']);
  await expect(d.service.openReview({
    principal: d.principal('w1:review'),
    ids: selected.ids,
    asOf: AS_OF
  })).resolves.toMatchObject({
    sendAllowed: true
  });
});
it('requires attested owner authority before exposing private link candidates', async () => {
  const d = setup();
  expect((await d.service.linkCandidates({
    username: 'sample',
    senderId: '101',
    conversationId: 'telegram:b42_c101',
    asOf: AS_OF
  })).available).toBe(false);
});
it('owner backoff reports zero weekday and one weekend total allowance independently of selected rows', async () => {
  const d = setup({
    state: {
      backoff: {
        until: '2026-11-20'
      }
    }
  });
  expect(await d.service.attentionGate({
    username: 'sample',
    askDate: '2026-11-03',
    asOf: AS_OF
  })).toMatchObject({
    maxQuestionUnits: 0
  });
});
it('withdrawn review evidence is revalidated after an opt-in selection and before presentation', async () => {
  const d = pendingReviewFixture();
  const original = d.sources.readByRefs.getMockImplementation();
  let calls = 0;
  d.sources.readByRefs.mockImplementation(async (...args) => ++calls === 1 ? original(...args) : []);
  const result = await d.service.openReview({
    principal: d.principal('w1:review'),
    ids: ['review-0'],
    asOf: AS_OF
  });
  expect(result.questions).toHaveLength(0);
});

it('lets a dated arm override replace a stored selection of the other arm, once', async () => {
  const armOverrides = {};
  const d = setup({ armOverrides });
  const first = await select(d);
  expect(first.mode).toBe('knowledge');
  expect(first.override).toBeUndefined();
  armOverrides['2026-11-03'] = 'legacy';
  const forced = await select(d);
  expect(forced).toMatchObject({ mode: 'legacy', reason: 'control', override: true, questions: [] });
  expect(forced.selectionId).not.toBe(first.selectionId);
  const again = await select(d);
  expect(again.selectionId).toBe(forced.selectionId);
});

it('offers progress buttons for an ongoing loop and keeps it open on Made progress', async () => {
  const item = loop({ loop: { ...loop().loop, kind_of: 'progress' } });
  const d = setup({ objects: { [item.id]: item } });
  const delivery = await delivered(d);
  expect(delivery.choices.flat().map(button => button.text)).toEqual(['Yes, some', 'Not this week', 'Wrapped up', 'Let it go']);
  await reply(d, delivery, 'progress');
  const after = await d.store.read({ username: 'sample' });
  expect(after.objects[item.id].status).toBe('open');
  expect(after.objects[item.id].loop.progress).toHaveLength(1);
});

describe('per-question messages, undo and stale buttons', () => {
  const tap = (d, data, action, messageId, at) => {
    const decoded = d.tokens.decode(data), principal = d.principal(data, { messageId, callbackId: 'cb-' + action + '-' + at });
    return d.service.reply({ principal, token: decoded.nonce, action, botMessageId: messageId, receiptId: principal.receiptId, asOf: at });
  };
  async function ownMessage(objectOverrides = {}) {
    const item = loop(objectOverrides);
    const d = setup({ objects: { [item.id]: item } });
    const delivery = await prepared(d);
    await d.service.recordDelivery({ username: 'sample', deliveryId: delivery.deliveryId, botMessageId: '99', questionMessageIds: { [delivery.items[0].questionId]: '100' }, asOf: AS_OF });
    return { d, item, delivery, buttons: delivery.items[0].choices };
  }
  it('returns each morning question as an item with a two-row keyboard and binds it to its own message', async () => {
    const { d, delivery, buttons } = await ownMessage();
    expect(buttons.map(row => row.map(b => b.text))).toEqual([['Done', 'Not yet'], ['Later…', 'Let it go']]);
    const snapshot = await d.store.read({ username: 'sample' });
    expect(snapshot.asks.find(a => a.deliveryId === delivery.deliveryId).botMessageId).toBe('100');
  });
  it('applies a tap on the question message, then Undo restores the loop and re-arms the buttons', async () => {
    const { d, item, buttons } = await ownMessage();
    const yes = buttons[0][0].callback_data;
    const applied = await tap(d, yes, 'yes', '100', AS_OF + 1000);
    expect(applied).toMatchObject({ status: 'applied', ownMessage: true, outcome: 'marked done' });
    expect((await d.store.read({ username: 'sample' })).objects[item.id].status).toBe('answered');
    const undone = await tap(d, applied.undo, 'undo', '100', AS_OF + 2000);
    expect(undone).toMatchObject({ status: 'undone', ownMessage: true });
    expect(undone.question.choices).toEqual(buttons);
    const after = await d.store.read({ username: 'sample' });
    expect(after.objects[item.id].status).toBe(item.status);
    expect(after.asks.find(a => a.objectId === item.id).response).toBeNull();
    expect(await tap(d, buttons[0][1].callback_data, 'not_yet', '100', AS_OF + 3000)).toMatchObject({ status: 'applied', outcome: 'still open' });
  });
  it('refuses Undo once something else changed the item, keeping that change', async () => {
    const item = loop({ loop: { ...loop().loop, kind_of: 'progress' } });
    const d = setup({ objects: { [item.id]: item } });
    const delivery = await prepared(d);
    await d.service.recordDelivery({ username: 'sample', deliveryId: delivery.deliveryId, botMessageId: '99', questionMessageIds: { [delivery.items[0].questionId]: '100' }, asOf: AS_OF });
    const applied = await tap(d, delivery.items[0].choices[0][0].callback_data, 'progress', '100', AS_OF + 1000);
    const sourceId = 'after-tap';
    const evidence = { ref: 'journalist:msg:' + sourceId, sourceId, localDate: '2026-11-03', at: AS_OF + 2000, content: 'Drafted the post.' };
    await d.service.attributeEntry({ principal: d.principal('', { type: 'text', messageId: '130', replyToMessageId: '100' }), sourceId, length: 17, evidence, asOf: AS_OF + 2000 });
    expect(await tap(d, applied.undo, 'undo', '100', AS_OF + 3000)).toMatchObject({ status: 'undo_unavailable', reason: 'changed' });
    expect((await d.store.read({ username: 'sample' })).objects[item.id].loop.progress.at(-1)).toMatchObject({ noteRef: evidence.ref });
  });
  it('refuses Undo after a day', async () => {
    const { d, buttons } = await ownMessage();
    const applied = await tap(d, buttons[0][0].callback_data, 'yes', '100', AS_OF + 1000);
    expect(await tap(d, applied.undo, 'undo', '100', AS_OF + 1000 + 86400001)).toMatchObject({ status: 'undo_unavailable' });
  });
  it('does not apply a tap from buttons sent under a different question form', async () => {
    const { d, item, buttons } = await ownMessage();
    const snapshot = await d.store.read({ username: 'sample' });
    await d.store.commit({ username: 'sample', expectedRevision: snapshot.revision, runId: 'form-change', batch: { events: [], moves: [], statePatch: {}, previewOnly: false, upserts: [{ ...snapshot.objects[item.id], loop: { ...snapshot.objects[item.id].loop, kind_of: 'progress' } }] } });
    const redrawn = await tap(d, buttons[0][0].callback_data, 'yes', '100', AS_OF + 1000);
    expect(redrawn).toMatchObject({ status: 'menu', ownMessage: true });
    expect(redrawn.question.text).toMatch(/Any progress\?$/);
    expect(redrawn.question.choices.flat().map(b => b.text)).toEqual(['Yes, some', 'Not this week', 'Wrapped up', 'Let it go']);
    expect((await d.store.read({ username: 'sample' })).objects[item.id].status).toBe(item.status);
    // The redrawn buttons answer the question in its current form.
    expect(await tap(d, redrawn.question.choices[0][0].callback_data, 'progress', '100', AS_OF + 2000)).toMatchObject({ status: 'applied', outcome: 'progress logged' });
  });
});

describe('reply notes', () => {
  it('saves a direct reply to a progress question as that loop\'s note and defers the next ask', async () => {
    const item = loop({ loop: { ...loop().loop, kind_of: 'progress' } });
    const d = setup({ objects: { [item.id]: item } });
    const delivery = await prepared(d);
    await d.service.recordDelivery({ username: 'sample', deliveryId: delivery.deliveryId, botMessageId: '99', questionMessageIds: { [delivery.items[0].questionId]: '100' }, asOf: AS_OF });
    const principal = d.principal(null, { type: 'text', messageId: '120', replyToMessageId: '100' });
    const sourceId = 'reply-source';
    const evidence = { ref: 'journalist:msg:' + sourceId, sourceId, localDate: '2026-11-03', at: AS_OF + 5000, content: 'Drafted the launch post.' };
    const result = await d.service.attributeEntry({ principal, sourceId, length: evidence.content.length, evidence, asOf: AS_OF + 6000 });
    expect(result).toMatchObject({ attribution: 'reply_to', notedObjectId: item.id });
    const loopAfter = (await d.store.read({ username: 'sample' })).objects[item.id];
    expect(loopAfter.evidence.at(-1)).toMatchObject({ ref: evidence.ref, quote: 'Drafted the launch post.', source: 'user' });
    expect(loopAfter.loop.progress.at(-1)).toMatchObject({ on: '2026-11-03', noteRef: evidence.ref });
    expect(loopAfter.loop.ask.eligible_from).toBe('2026-11-10');
  });
});

describe('reply notes on pinned loops', () => {
  it('stores the note and moves a hand-pinned ask date, as an owner decision', async () => {
    const base = loop({ loop: { ...loop().loop, kind_of: 'progress' } });
    const item = { ...base, pinned: ['loop.kind_of', 'status', 'loop.ask.eligible_from'] };
    const d = setup({ objects: { [item.id]: item } });
    const delivery = await prepared(d);
    await d.service.recordDelivery({ username: 'sample', deliveryId: delivery.deliveryId, botMessageId: '99', questionMessageIds: { [delivery.items[0].questionId]: '100' }, asOf: AS_OF });
    const principal = d.principal(null, { type: 'text', messageId: '121', replyToMessageId: '100' });
    const sourceId = 'pinned-reply';
    const evidence = { ref: 'journalist:msg:' + sourceId, sourceId, localDate: '2026-11-04', at: AS_OF + 86400000, content: 'Sent the newsletter.' };
    expect(await d.service.attributeEntry({ principal, sourceId, length: evidence.content.length, evidence, asOf: AS_OF + 86400000 })).toMatchObject({ attribution: 'reply_to', notedObjectId: item.id });
    const after = (await d.store.read({ username: 'sample' })).objects[item.id];
    expect(after.loop.ask.eligible_from).toBe('2026-11-11');
    expect(after.user_edits.filter(e => e.by === 'reply').map(e => e.path)).toContain('loop.ask');
    expect(after.user_edits.some(e => e.path === 'loop')).toBe(false);
  });
});

describe('owner-worded question messages and Later', () => {
  it('shows the title, the latest words with their date, and a short question', async () => {
    const d = setup();
    const item = (await prepared(d)).items[0];
    expect(item.text.split('\n')).toEqual([expect.any(String), expect.stringMatching(/^You wrote on Oct 26: “.+”$/), 'Done?']);
    expect(item.html).toMatch(/^<b>.+<\/b>\n<i>You wrote on Oct 26: .+<\/i>\n\nDone\?$/);
  });
  it('opens the Later menu without recording anything, then defers without counting as ignored', async () => {
    const item = loop();
    const d = setup({ objects: { [item.id]: item } });
    const delivery = await prepared(d);
    await d.service.recordDelivery({ username: 'sample', deliveryId: delivery.deliveryId, botMessageId: '99', questionMessageIds: { [delivery.items[0].questionId]: '100' }, asOf: AS_OF });
    const press = (data, action, at) => {
      const decoded = d.tokens.decode(data), principal = d.principal(data, { messageId: '100', callbackId: 'cb-' + action + '-' + at });
      return d.service.reply({ principal, token: decoded.nonce, action, botMessageId: '100', receiptId: principal.receiptId, asOf: at });
    };
    const menu = await press(delivery.items[0].choices[1][0].callback_data, 'later', AS_OF + 1000);
    expect(menu).toMatchObject({ status: 'menu', ownMessage: true });
    expect(menu.question.choices.map(row => row.map(b => b.text))).toEqual([['Tomorrow', 'Next week', 'Next month'], ['‹ Back']]);
    expect((await d.store.read({ username: 'sample' })).asks[0].response).toBeNull();
    const deferred = await press(menu.question.choices[0][1].callback_data, 'later_1w', AS_OF + 2000);
    expect(deferred).toMatchObject({ status: 'applied', outcome: 'asking again next week' });
    const after = await d.store.read({ username: 'sample' });
    expect(after.objects[item.id].status).toBe(item.status);
    expect(after.objects[item.id].loop.ask.deferred_until).toBe('2026-11-10');
  });
});

it('makes a fresh same-arm selection once for a numbered override', async () => {
  const armOverrides = {};
  const d = setup({ armOverrides });
  const first = await select(d);
  armOverrides['2026-11-03'] = 'knowledge';
  expect((await select(d)).selectionId).toBe(first.selectionId);
  armOverrides['2026-11-03'] = 'knowledge:2';
  const fresh = await select(d);
  expect(fresh).toMatchObject({ mode: 'knowledge', override: true, overrideKey: 'knowledge:2' });
  expect(fresh.selectionId).not.toBe(first.selectionId);
  expect((await select(d)).selectionId).toBe(fresh.selectionId);
});

describe('engagement without a specific answer', () => {
  const twoLoops = async () => {
    const a = loop(), b = loop({ id: 'loop.second-sample', title: 'Second sample' });
    const d = setup({ objects: { [a.id]: a, [b.id]: b } });
    const delivery = await prepared(d);
    expect(delivery.items).toHaveLength(2);
    await d.service.recordDelivery({ username: 'sample', deliveryId: delivery.deliveryId, botMessageId: '99', questionMessageIds: Object.fromEntries(delivery.items.map((item, i) => [item.questionId, String(100 + i)])), asOf: AS_OF });
    return { d, delivery };
  };
  const write = (d, extra, sourceId) => d.service.attributeEntry({ principal: d.principal('', { type: 'text', messageId: String(200 + sourceId.length), ...extra }), sourceId, length: 40, asOf: AS_OF + 5000 });
  it('counts a reply to the debrief as engagement with every open question in it', async () => {
    const { d } = await twoLoops();
    expect(await write(d, { replyToMessageId: '99' }, 'debrief-reply')).toMatchObject({ attribution: 'reply_to', askIds: [], engagedAskIds: expect.any(Array) });
    const asks = (await d.store.read({ username: 'sample' })).asks;
    expect(asks.map(ask => ask.response?.action)).toEqual(['engaged', 'engaged']);
  });
  it('counts plain text on a two-question morning as engagement, and a later tap replaces it', async () => {
    const { d, delivery } = await twoLoops();
    expect(await write(d, {}, 'plain')).toMatchObject({ attribution: 'window', askIds: [] });
    const data = delivery.items[0].choices[0][1].callback_data, decoded = d.tokens.decode(data), principal = d.principal(data, { messageId: '100', callbackId: 'cb-after-engaged' });
    await d.service.reply({ principal, token: decoded.nonce, action: 'not_yet', botMessageId: '100', receiptId: principal.receiptId, asOf: AS_OF + 6000 });
    const asks = (await d.store.read({ username: 'sample' })).asks;
    expect(asks.map(ask => ask.response?.action)).toEqual(['not_yet', 'engaged']);
  });
});

it('creates no ask and leaves no live buttons for a question whose message never arrived', async () => {
  const a = loop(), b = loop({ id: 'loop.second-sample', title: 'Second sample' });
  const d = setup({ objects: { [a.id]: a, [b.id]: b } });
  const delivery = await prepared(d);
  const [sent, lost] = delivery.items;
  await d.service.recordDelivery({ username: 'sample', deliveryId: delivery.deliveryId, botMessageId: '99', questionMessageIds: { [sent.questionId]: '100' }, unsentQuestionIds: [lost.questionId], asOf: AS_OF });
  const snapshot = await d.store.read({ username: 'sample' });
  expect(snapshot.asks.map(ask => ask.questionId)).toEqual([sent.questionId]);
  const lostNonce = d.tokens.decode(lost.choices[0][0].callback_data).nonce;
  expect(snapshot.state.callbackTokens[lostNonce].status).toBe('unsent');
});

it('lets a quiz answer be undone, re-opening the loop', async () => {
  const objects = Object.fromEntries(Array.from({ length: 4 }, (_, i) => { const item = loop({ id: 'loop.quiz-' + i, title: 'Quiz task ' + i }); return [item.id, item]; }));
  const d = setup({ objects });
  await delivered(d);
  const quiz = await d.service.nextQuiz({ principal: d.principal('debrief:ask'), asOf: AS_OF + 1000 });
  await d.service.recordDelivery({ username: 'sample', deliveryId: quiz.deliveryId, botMessageId: '100', asOf: AS_OF + 1000 });
  const objectId = quiz.questions[0].objectId, before = (await d.store.read({ username: 'sample' })).objects[objectId];
  const applied = await reply(d, quiz, 'drop', { messageId: '100', callbackId: 'quiz-drop', asOf: AS_OF + 2000 });
  expect(applied).toMatchObject({ status: 'applied', channel: 'quiz', undo: expect.any(String) });
  expect((await d.store.read({ username: 'sample' })).objects[objectId].status).not.toBe(before.status);
  const undoData = applied.undo, decoded = d.tokens.decode(undoData), principal = d.principal(undoData, { messageId: '100', callbackId: 'quiz-undo' });
  expect(await d.service.reply({ principal, token: decoded.nonce, action: 'undo', botMessageId: '100', receiptId: principal.receiptId, asOf: AS_OF + 3000 })).toMatchObject({ status: 'undone' });
  expect((await d.store.read({ username: 'sample' })).objects[objectId].status).toBe(before.status);
});

it('restores an earlier engagement on Undo, and lets a direct reply upgrade one', async () => {
  const a = loop(), b = loop({ id: 'loop.second-sample', title: 'Second sample' });
  const d = setup({ objects: { [a.id]: a, [b.id]: b } });
  const delivery = await prepared(d);
  await d.service.recordDelivery({ username: 'sample', deliveryId: delivery.deliveryId, botMessageId: '99', questionMessageIds: { [delivery.items[0].questionId]: '100', [delivery.items[1].questionId]: '101' }, asOf: AS_OF });
  await d.service.attributeEntry({ principal: d.principal('', { type: 'text', messageId: '140' }), sourceId: 'general', length: 30, asOf: AS_OF + 1000 });
  const press = async (data, action, at) => { const decoded = d.tokens.decode(data), principal = d.principal(data, { messageId: '100', callbackId: 'cb-' + at }); return d.service.reply({ principal, token: decoded.nonce, action, botMessageId: '100', receiptId: principal.receiptId, asOf: at }); };
  const applied = await press(delivery.items[0].choices[0][1].callback_data, 'not_yet', AS_OF + 2000);
  await press(applied.undo, 'undo', AS_OF + 3000);
  const asks = (await d.store.read({ username: 'sample' })).asks;
  expect(asks.map(ask => ask.response?.action)).toEqual(['engaged', 'engaged']);
  const result = await d.service.attributeEntry({ principal: d.principal('', { type: 'text', messageId: '141', replyToMessageId: '101' }), sourceId: 'direct', length: 20, asOf: AS_OF + 4000 });
  expect(result.askIds).toHaveLength(1);
  expect((await d.store.read({ username: 'sample' })).asks.map(ask => ask.response?.action)).toEqual(['engaged', 'text']);
});

describe('Monday open-items card', () => {
  const monday = Date.parse('2026-11-09T15:00Z');
  const cardSetup = () => {
    const open = loop({ id: 'loop.open-sample', title: 'Open sample' });
    const retired = loop({ id: 'loop.retired-sample', title: 'Retired sample', status: 'stale', closedOn: '2026-11-05' });
    const old = loop({ id: 'loop.old-sample', title: 'Old sample', status: 'stale', closedOn: '2026-10-01' });
    const d = setup({ objects: { [open.id]: open, [retired.id]: retired, [old.id]: old }, health: { available: true, conflicted: false, recovering: false, lastSweepAt: monday } });
    return { d, open, retired };
  };
  const press = async (d, data, action, at) => {
    const decoded = d.tokens.decode(data), principal = d.principal(data, { messageId: '300', callbackId: 'card-' + action + '-' + at });
    return d.service.reply({ principal, token: decoded.nonce, action, botMessageId: '300', receiptId: principal.receiptId, asOf: at });
  };
  it('lists open items and recent retirements once per Monday, and asks nothing', async () => {
    const { d } = cardSetup();
    expect(await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday - 3 * 3600000 })).toMatchObject({ status: 'not_due' });
    const card = await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday });
    expect(card.sendAllowed).toBe(true);
    expect(card.html).toMatch(/<b>Open items \(1\)<\/b>\n• Open sample/);
    expect(card.html).toMatch(/Recently retired or let go \(1\)<\/b>\n• Retired sample <i>\(retired Nov 5, unanswered\)<\/i>/);
    expect(card.html).not.toContain('Old sample');
    expect(card.choices.map(row => row.map(b => b.text))).toEqual([['✓ Open sample', 'Let go'], ['↺ Revive: Retired sample']]);
    expect(await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday + 1000 })).toMatchObject({ sendAllowed: false });
    await d.service.recordDelivery({ username: 'sample', deliveryId: card.deliveryId, botMessageId: '300', asOf: monday });
    expect((await d.store.read({ username: 'sample' })).asks).toHaveLength(0);
  });
  it('closes, revives and undoes from the card, redrawing it each time', async () => {
    const { d, open, retired } = cardSetup();
    const card = await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday });
    await d.service.recordDelivery({ username: 'sample', deliveryId: card.deliveryId, botMessageId: '300', asOf: monday });
    const done = await press(d, card.choices[0][0].callback_data, 'yes', monday + 1000);
    expect(done).toMatchObject({ status: 'applied', channel: 'card' });
    expect(done.card.html).toContain('• <s>Open sample</s>: marked done');
    expect(done.card.choices[0].map(b => b.text)).toEqual(['Undo: Open sample']);
    const revived = await press(d, card.choices[1][0].callback_data, 'revive', monday + 2000);
    expect(revived.card.html).toContain('<s>Retired sample</s>: brought back');
    let state = await d.store.read({ username: 'sample' });
    expect(state.objects[open.id].status).toBe('answered');
    expect(state.objects[retired.id]).toMatchObject({ status: 'open', closedOn: null });
    expect(state.objects[retired.id].loop.ask.eligible_from).toBe('2026-11-10');
    const undone = await press(d, revived.card.choices[1][0].callback_data, 'undo', monday + 3000);
    expect(undone).toMatchObject({ status: 'undone' });
    expect(undone.card.choices[1].map(b => b.text)).toEqual(['↺ Revive: Retired sample']);
    state = await d.store.read({ username: 'sample' });
    expect(state.objects[retired.id]).toMatchObject({ status: 'stale', closedOn: '2026-11-05' });
  });
  it('keeps tap history small: each tap records only the fields it changed', async () => {
    const item = loop({ loop: { ...loop().loop, kind_of: 'progress' } });
    const { applyUserReply } = await import('../../domain/knowledge/reduceKnowledge.mjs');
    let object = item;
    for (let i = 0; i < 12; i++) object = applyUserReply({ object, action: 'progress', receiptId: 'r' + i, asOf: AS_OF + i * 7 * 86400000, timezone: 'America/Los_Angeles' });
    expect(object.user_edits.some(edit => edit.path === 'loop')).toBe(false);
    expect(JSON.stringify(object.user_edits).length).toBeLessThan(12000);
  });
});

describe('card follow-ups', () => {
  const monday = Date.parse('2026-11-09T15:00Z');
  const health = { available: true, conflicted: false, recovering: false, lastSweepAt: monday };
  const press = async (d, data, action, at) => {
    const decoded = d.tokens.decode(data), principal = d.principal(data, { messageId: '300', callbackId: 'cf-' + action + '-' + at });
    return d.service.reply({ principal, token: decoded.nonce, action, botMessageId: '300', receiptId: principal.receiptId, asOf: at });
  };
  it('keeps an age-retired loop open after revive through the next sweep, and labels it', async () => {
    const { sweepKnowledge } = await import('../../domain/knowledge/sweepKnowledge.mjs');
    const aged = loop({ id: 'loop.aged', title: 'Aged sample', status: 'stale', closedOn: '2026-11-06', touched: '2026-08-01', loop: { ...loop().loop, due: '2026-08-15' } });
    const d = setup({ objects: { [aged.id]: aged }, health });
    const card = await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday });
    expect(card.html).toContain('retired Nov 6, long past due');
    await d.service.recordDelivery({ username: 'sample', deliveryId: card.deliveryId, botMessageId: '300', asOf: monday });
    await press(d, card.choices[0][0].callback_data, 'revive', monday + 1000);
    const snapshot = await d.store.read({ username: 'sample' });
    const batch = sweepKnowledge({ snapshot, asOf: monday + 20 * 3600000, timezone: 'America/Los_Angeles' });
    expect(batch.upserts.find(o => o.id === aged.id)?.status ?? snapshot.objects[aged.id].status).toBe('open');
  });
  it('redraws instead of applying when the item changed elsewhere, and counts card taps as engagement', async () => {
    const open = loop({ id: 'loop.card-open', title: 'Card open' });
    const d = setup({ objects: { [open.id]: open }, health });
    const card = await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday });
    await d.service.recordDelivery({ username: 'sample', deliveryId: card.deliveryId, botMessageId: '300', asOf: monday });
    const snapshot = await d.store.read({ username: 'sample' });
    await d.store.commit({ username: 'sample', expectedRevision: snapshot.revision, runId: 'answered-elsewhere', batch: { events: [], moves: [], statePatch: {}, previewOnly: false, upserts: [{ ...snapshot.objects[open.id], status: 'answered', closedOn: '2026-11-09' }] } });
    const result = await press(d, card.choices[0][1].callback_data, 'drop', monday + 1000);
    expect(result).toMatchObject({ status: 'already_applied', channel: 'card' });
    expect(result.card.html).toContain('<s>Card open</s>: done');
    expect((await d.store.read({ username: 'sample' })).objects[open.id].status).toBe('answered');
  });
  it('allows one same-day retry when the first card send failed', async () => {
    const d = setup({ objects: { 'loop.r': loop({ id: 'loop.r', title: 'Retry sample' }) }, health });
    const first = await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday });
    await d.service.recordDeliveryFailure({ username: 'sample', deliveryId: first.deliveryId, uncertain: true, asOf: monday });
    const second = await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday + 1000 });
    expect(second.sendAllowed).toBe(true);
    await d.service.recordDeliveryFailure({ username: 'sample', deliveryId: second.deliveryId, uncertain: true, asOf: monday + 1000 });
    expect((await d.service.prepareOpenLoopsCard({ username: 'sample', asOf: monday + 2000 })).sendAllowed).toBe(false);
  });
  it('keeps history small once the progress window starts rolling, and still undoes exactly', async () => {
    const { applyUserReply, undoUserReply } = await import('../../domain/knowledge/reduceKnowledge.mjs');
    let object = loop({ loop: { ...loop().loop, kind_of: 'progress' } });
    for (let i = 0; i < 24; i++) object = applyUserReply({ object, action: 'progress', receiptId: 'r' + i, asOf: AS_OF + i * 7 * 86400000, timezone: 'America/Los_Angeles' });
    // Growth is linear and small per tap: no entry carries a full copy of a list or the loop.
    expect(Math.max(...object.user_edits.map(edit => JSON.stringify(edit).length))).toBeLessThan(400);
    const before = structuredClone(object.loop.progress);
    const tapped = applyUserReply({ object, action: 'progress', receiptId: 'r-last', asOf: AS_OF + 30 * 7 * 86400000, timezone: 'America/Los_Angeles' });
    expect(undoUserReply({ object: tapped, receiptId: 'r-last', undoReceiptId: 'u-last', asOf: AS_OF + 30 * 7 * 86400000 + 1 }).loop.progress).toEqual(before);
  });
});
