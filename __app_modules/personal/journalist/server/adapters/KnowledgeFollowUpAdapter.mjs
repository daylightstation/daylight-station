import { IKnowledgeCompanion } from '../application/ports/IKnowledgeCompanion.mjs';
/** Presentation/transport adapter. No cross-owner internal imports or identity fallbacks. */
const named = title => typeof title === 'string' && title.trim() ? title.trim() : 'That';
/** What the chat shows after a tap on a loop question; null leaves the message alone. */
export function loopTapView(result) {
  const title = named(result?.title);
  if (result?.status === 'applied' && result.outcome) return {
    text: `✓ ${title}: ${result.outcome}.` + (result.action === 'progress' && result.ownMessage ? '\nWhat moved? Reply to this message with a line and I\'ll note it.' : ''),
    choices: result.undo ? [[{ text: 'Undo', callback_data: result.undo }]] : []
  };
  if (['undone', 'menu'].includes(result?.status) && result.question) return result.question.html ? {
    text: result.question.html,
    parseMode: 'HTML',
    choices: result.question.choices
  } : {
    text: result.question.text,
    choices: result.question.choices
  };
  if (result?.status === 'stale_form') return {
    text: `${title}: this question changed after it was sent, so nothing was recorded.`,
    choices: []
  };
  return null;
}
const NOTICES = Object.freeze({
  undo_unavailable: 'That answer can no longer be undone.',
  undo_unavailable_changed: 'That item has changed since, so the answer can no longer be undone here.',
  KNOWLEDGE_TOKEN_EXPIRED: 'That question has expired, so nothing was recorded.',
  // A tap must never do nothing visible: inactive or mismatched buttons say so.
  KNOWLEDGE_DELIVERY_NOT_ACKNOWLEDGED: 'That button is no longer active, so nothing was recorded.',
  KNOWLEDGE_MESSAGE_MISMATCH: 'That button is no longer active, so nothing was recorded.',
  KNOWLEDGE_TOKEN_SCOPE: 'That button does not apply to this question any more, so nothing was recorded.'
});

export class KnowledgeFollowUpAdapter extends IKnowledgeCompanion {
  #runtime;
  #send;
  #clock;
  constructor({
    runtime,
    conversationStateStore,
    send,
    clock
  }) {
    super();
    this.#runtime = runtime;
    this.#send = send;
    this.#clock = clock;
  }
  capturePrincipal(input) {
    return this.#runtime.companion.capturePrincipal(input);
  }
  shouldSuppressFollowUp(input) {
    return this.#runtime.companion.shouldSuppressFollowUp?.(input) === true;
  }
  sourceForEntry({
    principal,
    chatId,
    messageId,
    senderId
  }) {
    const p = this.#runtime.companion.verifyPrincipal(principal);
    if (!p || !p.authored || !['text', 'voice'].includes(p.kind) || p.conversationId !== chatId || p.messageId !== String(messageId) || p.senderId !== String(senderId)) return null;
    return {
      platform: 'telegram',
      conversationId: chatId,
      messageId: p.messageId,
      senderId: p.senderId,
      replyToMessageId: p.replyToMessageId,
      verified: true,
      ...(p.edited ? {
        edited: true,
        editDate: p.editDate,
        updateId: p.updateId
      } : {})
    };
  }
  selectForMorning(input) {
    return this.#runtime.followUps.selectForMorning(input);
  }
  dispatchDelivery(input) {
    return this.#runtime.followUps.dispatchDelivery(input);
  }
  prepareDelivery(input) {
    return this.#runtime.followUps.prepareDelivery(input);
  }
  recordDelivery(input) {
    return this.#runtime.followUps.recordDelivery(input);
  }
  recordDeliveryFailure(input) {
    return this.#runtime.followUps.recordDeliveryFailure(input);
  }
  onEntrySaved(input) {
    return this.#runtime.companion.onEntrySaved(input);
  }
  async #deliver(principal, delivery, responseContext) {
    if (!delivery?.sendAllowed) return delivery;
    try {
      const text = delivery.questions.map(q => q.text).join('\n\n');
      const receipt = responseContext ? await responseContext.sendMessage(text, {
        choices: delivery.choices,
        inline: true
      }) : await this.#send({
        username: principal.username,
        text,
        choices: delivery.choices,
        parseMode: null
      });
      if (!receipt?.messageId) throw Error('Knowledge message not acknowledged');
      await this.recordDelivery({
        username: principal.username,
        deliveryId: delivery.deliveryId,
        botMessageId: receipt.messageId,
        asOf: this.#clock()
      });
      return {
        status: 'sent',
        messageId: receipt.messageId
      };
    } catch (error) {
      try {
        await this.recordDeliveryFailure({
          username: principal.username,
          deliveryId: delivery.deliveryId,
          uncertain: true,
          asOf: this.#clock()
        });
      } catch {/* Durable pending state still suppresses another send. */}
      throw error;
    }
  }
  /**
   * A question with its own message is edited in place: the answer replaces the
   * buttons, with Undo. A question sharing the debrief message gets a short reply
   * instead, so the debrief text is never overwritten.
   */
  async #showTap(principal, result, responseContext) {
    const notice = NOTICES[result.status + (result.reason ? '_' + result.reason : '')] ?? NOTICES[result.status];
    if (notice) return this.#notify(principal, notice, responseContext);
    const view = loopTapView(result);
    if (!view) return;
    try {
      if (result.ownMessage && responseContext?.updateMessage) await responseContext.updateMessage(principal.messageId, {
        text: view.text,
        ...(view.parseMode ? { parseMode: view.parseMode } : {}),
        ...(view.choices.length ? { choices: view.choices } : {})
      });else if (!['undone', 'menu'].includes(result.status)) await this.#notify(principal, view.text, responseContext);
    } catch {
      // The answer is already recorded; a failed edit must not undo it.
    }
  }
  async #notify(principal, text, responseContext, choices = []) {
    try {
      if (responseContext) await responseContext.sendMessage(text, choices.length ? { choices, inline: true } : {});else await this.#send({
        username: principal.username,
        text,
        parseMode: null,
        ...(choices.length ? { choices } : {})
      });
    } catch {
      // Informational only.
    }
  }
  async #expired(principal, responseContext) {
    const text = "This question list has expired. Open today's debrief for more.";
    if (responseContext) await responseContext.sendMessage(text, {});else await this.#send({
      username: principal.username,
      text,
      choices: [],
      parseMode: null
    });
    return {
      status: 'expired',
      sendAllowed: false
    };
  }
  async openReview({
    principal,
    ids,
    responseContext
  }) {
    const p = this.#runtime.companion.verifyPrincipal(principal);
    if (!p) return {
      status: 'rejected'
    };
    const delivery = await this.#runtime.companion.openReview({
      principal: p,
      ids,
      asOf: this.#clock()
    });
    return this.#deliver(p, delivery, responseContext);
  }
  async nextQuiz({
    principal,
    responseContext
  }) {
    const delivery = await this.#runtime.companion.nextQuiz({
      principal,
      asOf: this.#clock()
    });
    if (delivery.status === 'expired') return this.#expired(principal, responseContext);
    return this.#deliver(principal, delivery, responseContext);
  }
  done({
    principal
  }) {
    return this.#runtime.companion.done({
      principal,
      asOf: this.#clock()
    });
  }
  async handleCallback({
    principal,
    callbackData,
    conversationId,
    responseContext
  }) {
    const isToken = callbackData?.startsWith('kb1:'),
      isAsk = callbackData === 'debrief:ask',
      isControl = ['journal:change', 'journal:skip', 'journal:done'].includes(callbackData);
    if (!isToken && !isAsk && !isControl) return {
      handled: false
    };
    const p = this.#runtime.companion.verifyPrincipal(principal);
    if (!p || p.kind !== 'callback' || !p.authored || p.conversationId !== conversationId) return {
      handled: true,
      status: 'rejected'
    };
    if (isAsk) {
      const origin = await this.#runtime.companion.askOrigin({
        principal: p,
        asOf: this.#clock()
      });
      if (origin.mode !== 'knowledge') return {
        handled: false
      };
      if (origin.status === 'expired') return {
        handled: true,
        ...(await this.#expired(p, responseContext))
      };
      return {
        handled: true,
        ...(await this.nextQuiz({
          principal: p,
          responseContext
        }))
      };
    }
    if (isControl && !(await this.#runtime.companion.hasActiveQuiz({
      principal: p
    }))) return {
      handled: false
    };
    let result;
    try {
      result = await this.#runtime.companion.handleCallback({
        principal: p,
        callbackData,
        asOf: this.#clock()
      });
    } catch (error) {
      if (!NOTICES[error?.code]) throw error;
      await this.#notify(p, NOTICES[error.code], responseContext);
      return {
        handled: true,
        status: 'rejected',
        reason: error.code
      };
    }
    if (result.channel === 'card' && result.card && responseContext?.updateMessage) await responseContext.updateMessage(p.messageId, {
      text: result.card.html,
      parseMode: 'HTML',
      ...(result.card.choices.length ? { choices: result.card.choices } : {})
    });else if (result.channel === 'quiz' && result.status === 'applied' && result.action !== 'done') {
      // A quiz answer can close a loop, so its message becomes the receipt with Undo, edited
      // in place: the Undo token is bound to that message, not to a new one.
      const view = result.outcome ? loopTapView(result) : null;
      if (view && responseContext?.updateMessage) await responseContext.updateMessage(p.messageId, {
        text: view.text,
        ...(view.choices.length ? { choices: view.choices } : {})
      });
      await this.nextQuiz({
        principal: p,
        responseContext
      });
    } else if (result.channel === 'quiz' && result.status === 'undone') {
      const text = `Undone: ${named(result.title)} is back as it was. It will come up again.`;
      if (responseContext?.updateMessage) await responseContext.updateMessage(p.messageId, { text });else await this.#notify(p, text, responseContext);
    } else if (result.scope === 'loop' || NOTICES[result.status]) await this.#showTap(p, result, responseContext);
    return {
      handled: true,
      ...result
    };
  }
}
