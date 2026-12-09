/**
 * Speech capability composition: reads the household `speech` config, picks
 * the provider adapter, and wires the use case and router.
 *
 * Config (`data/household/speech/config.yml`):
 *   enabled: true
 *   provider: openai | polly
 *   voice: <the provider's voice name>
 *   style: <how to speak; providers that cannot use it ignore it>
 *   openai: { model }            # optional
 *   polly:  { region, engine }   # optional; credentials come from secrets
 *
 * Absent, disabled, or a provider that cannot be built: the module answers
 * `enabled: false` and the router 503s, so screens fall back to their own
 * voice. Never throws at boot.
 */
import { GetSpokenClip } from './application/usecases/GetSpokenClip.mjs';
import { VoiceProfile } from './domain/VoiceProfile.mjs';
import { createSpeechRouter } from './api/speechRouter.mjs';
import { OpenAISpeechGateway } from './adapters/openai/OpenAISpeechGateway.mjs';
import { PollySpeechGateway } from './adapters/polly/PollySpeechGateway.mjs';
import { FileSpokenClipRepository } from './adapters/FileSpokenClipRepository.mjs';

/**
 * @param {object} deps
 * @param {object|null} deps.config the household `speech` block
 * @param {object|null} [deps.openaiSpeechClient] `OpenAITTSAdapter` (or a scoped view of it)
 * @param {object|null} [deps.httpClient] `{downloadBuffer}` for providers called directly
 * @param {(name: string) => string|null} [deps.secret] reads a named secret
 * @param {string|null} deps.clipRoot absolute directory for kept clips
 * @param {object} [deps.logger]
 * @returns {{enabled: boolean, provider: string|null, router: import('express').Router, getSpokenClip: GetSpokenClip|null}}
 */
export function createSpeechModule({
  config = null, openaiSpeechClient = null, httpClient = null, secret = () => null, clipRoot = null, logger = console,
} = {}) {
  const log = logger.child?.({ module: 'speech' }) ?? logger;
  const off = (reason) => {
    if (reason) log.warn?.('speech.disabled', { reason });
    return { enabled: false, provider: null, router: createSpeechRouter({ getSpokenClip: null }), getSpokenClip: null };
  };

  if (!config || config.enabled === false) return off(null);
  if (!clipRoot) return off('no-clip-root');
  const provider = String(config.provider ?? 'openai');

  let gateway = null;
  try {
    if (provider === 'openai') {
      if (!openaiSpeechClient?.isConfigured?.()) return off('openai-not-configured');
      gateway = new OpenAISpeechGateway({ client: openaiSpeechClient, ...(config.openai?.model ? { model: config.openai.model } : {}) });
    } else if (provider === 'polly') {
      const accessKeyId = secret('AWS_POLLY_ACCESS_KEY_ID');
      const secretAccessKey = secret('AWS_POLLY_SECRET_ACCESS_KEY');
      if (!accessKeyId || !secretAccessKey || !httpClient) return off('polly-not-configured');
      gateway = new PollySpeechGateway({
        httpClient,
        credentials: { accessKeyId, secretAccessKey },
        ...(config.polly?.region ? { region: config.polly.region } : {}),
        ...(config.polly?.engine ? { engine: config.polly.engine } : {}),
      });
    } else {
      return off(`unknown-provider:${provider}`);
    }
  } catch (err) {
    return off(`provider-failed:${err?.message ?? err}`);
  }

  const getSpokenClip = new GetSpokenClip({
    gateway,
    repository: new FileSpokenClipRepository({ root: clipRoot }),
    profile: new VoiceProfile({ voice: config.voice ?? null, style: config.style ?? null }),
    logger: log,
  });
  log.info?.('speech.enabled', { provider, source: gateway.sourceId });
  return { enabled: true, provider, router: createSpeechRouter({ getSpokenClip }), getSpokenClip };
}

export default createSpeechModule;
