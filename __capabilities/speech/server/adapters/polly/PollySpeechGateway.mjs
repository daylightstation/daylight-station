/**
 * PollySpeechGateway — the household voice from Amazon Polly.
 *
 * One call: `SynthesizeSpeech` (POST /v1/speech), mp3, signed with SigV4.
 * `voice` is a Polly VoiceId; `style` has no Polly equivalent and is not
 * sent. The IAM principal needs `polly:SynthesizeSpeech` and nothing else
 * (policy in __docs/reference/speech/README.md).
 */
import { ISpeechSynthesisGateway } from '../../application/ports/ISpeechSynthesisGateway.mjs';
import { signRequest } from './sigv4.mjs';

export const POLLY_SPEECH_DEFAULTS = Object.freeze({ region: 'us-west-2', engine: 'neural', voice: 'Ivy' });

/** USD per 1M characters by engine (AWS list prices); unknown → the dearest. */
const POLLY_USD_PER_MILLION_CHARS = Object.freeze({ standard: 4, neural: 16, generative: 30, 'long-form': 100 });
const POLLY_DEAREST = 100;

export class PollySpeechGateway extends ISpeechSynthesisGateway {
  #http; #credentials; #region; #engine; #defaultVoice; #now;

  /**
   * @param {object} deps
   * @param {{downloadBuffer: (url: string, options: object) => Promise<Uint8Array>}} deps.httpClient
   * @param {{accessKeyId: string, secretAccessKey: string, sessionToken?: string}} deps.credentials
   * @param {string} [deps.region]
   * @param {string} [deps.engine] standard | neural | long-form | generative
   * @param {string} [deps.defaultVoice]
   * @param {() => Date} [deps.now]
   */
  constructor({
    httpClient, credentials, region = POLLY_SPEECH_DEFAULTS.region, engine = POLLY_SPEECH_DEFAULTS.engine,
    defaultVoice = POLLY_SPEECH_DEFAULTS.voice, now = () => new Date(),
  } = {}) {
    super();
    if (!httpClient || typeof httpClient.downloadBuffer !== 'function') throw new Error('PollySpeechGateway requires an http client');
    if (!credentials?.accessKeyId || !credentials?.secretAccessKey) throw new Error('PollySpeechGateway requires credentials');
    this.#http = httpClient;
    this.#credentials = credentials;
    this.#region = region;
    this.#engine = engine;
    this.#defaultVoice = defaultVoice;
    this.#now = now;
  }

  /** Engine and default voice: a change to either must not answer with old clips. */
  get sourceId() { return `polly:${this.#engine}:${this.#defaultVoice}`; }

  get account() { return 'polly'; }

  estimateCostUsd(line) {
    const rate = POLLY_USD_PER_MILLION_CHARS[this.#engine] ?? POLLY_DEAREST;
    return (line.length / 1_000_000) * rate;
  }

  async synthesize(line, profile) {
    const url = `https://polly.${this.#region}.amazonaws.com/v1/speech`;
    const body = JSON.stringify({
      Engine: this.#engine,
      OutputFormat: 'mp3',
      Text: line.text,
      TextType: 'text',
      VoiceId: profile?.voice ?? this.#defaultVoice,
    });
    const headers = signRequest(
      { method: 'POST', url, headers: { 'content-type': 'application/json' }, body },
      this.#credentials,
      { region: this.#region, service: 'polly', now: this.#now() },
    );
    const audio = await this.#http.downloadBuffer(url, { method: 'POST', headers, body });
    return { audio, contentType: 'audio/mpeg' };
  }
}

export default PollySpeechGateway;
