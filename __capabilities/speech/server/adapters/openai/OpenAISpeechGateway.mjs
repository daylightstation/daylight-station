/**
 * OpenAISpeechGateway — the household voice from OpenAI's speech API.
 *
 * The anti-corruption layer between the neutral `VoiceProfile` and OpenAI:
 * `voice` is an OpenAI voice name, `style` becomes the model's spoken-style
 * instructions. The HTTP call, retries and the usage ledger stay in the
 * injected client (`__backend/src/1_adapters/ai/OpenAITTSAdapter.mjs`);
 * this file never imports it.
 */
import { ISpeechSynthesisGateway } from '../../application/ports/ISpeechSynthesisGateway.mjs';

export const OPENAI_SPEECH_DEFAULTS = Object.freeze({ model: 'gpt-4o-mini-tts', voice: 'nova' });

/**
 * USD per 1M input characters. gpt-4o-mini-tts bills per audio minute
 * (~$0.015); at ~1,000 spoken characters a minute that is ~$15 per 1M. An
 * unknown model is priced at the dearest rate, so a budget is never
 * under-counted.
 */
const OPENAI_USD_PER_MILLION_CHARS = Object.freeze({ 'gpt-4o-mini-tts': 15, 'tts-1': 15, 'tts-1-hd': 30 });
const OPENAI_DEAREST = 30;

export class OpenAISpeechGateway extends ISpeechSynthesisGateway {
  #client; #model; #defaultVoice;

  /**
   * @param {object} deps
   * @param {{generateSpeechBuffer: (text: string, options: object) => Promise<Uint8Array>}} deps.client
   * @param {string} [deps.model]
   * @param {string} [deps.defaultVoice] used when the profile names no voice
   */
  constructor({ client, model = OPENAI_SPEECH_DEFAULTS.model, defaultVoice = OPENAI_SPEECH_DEFAULTS.voice } = {}) {
    super();
    if (!client || typeof client.generateSpeechBuffer !== 'function') throw new Error('OpenAISpeechGateway requires a speech client');
    this.#client = client;
    this.#model = model;
    this.#defaultVoice = defaultVoice;
  }

  /** Model and default voice: a change to either must not answer with old clips. */
  get sourceId() { return `openai:${this.#model}:${this.#defaultVoice}`; }

  get account() { return 'openai'; }

  estimateCostUsd(line) {
    const rate = OPENAI_USD_PER_MILLION_CHARS[this.#model] ?? OPENAI_DEAREST;
    return (line.length / 1_000_000) * rate;
  }

  async synthesize(line, profile) {
    const audio = await this.#client.generateSpeechBuffer(line.text, {
      model: this.#model,
      voice: profile?.voice ?? this.#defaultVoice,
      ...(profile?.style ? { instructions: profile.style } : {}),
      responseFormat: 'mp3',
      usageTags: { app: 'speech' },
    });
    return { audio, contentType: 'audio/mpeg' };
  }
}

export default OpenAISpeechGateway;
