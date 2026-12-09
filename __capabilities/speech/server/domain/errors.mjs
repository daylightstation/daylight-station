/**
 * Speech errors. A line that cannot be spoken is the caller's mistake
 * (`InvalidSpokenLineError`); a voice that cannot be produced right now is
 * not (`SpeechUnavailableError`).
 */
export class InvalidSpokenLineError extends Error {
  constructor(message, { reason } = {}) {
    super(message);
    this.name = 'InvalidSpokenLineError';
    this.code = 'INVALID_SPOKEN_LINE';
    this.reason = reason ?? null;
  }
}

export class SpeechUnavailableError extends Error {
  constructor(message = 'Speech is unavailable', { cause } = {}) {
    super(message);
    this.name = 'SpeechUnavailableError';
    this.code = 'SPEECH_UNAVAILABLE';
    if (cause) this.cause = cause;
  }
}
