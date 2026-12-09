/**
 * YamlSpeechSpendLedger — what each voice account has cost, kept in one YAML
 * file so a restart never resets a month's spend.
 *
 *   months:
 *     '2026-12':
 *       openai: { usd, chars, lines, days: { '2026-12-09': { usd, chars, lines } } }
 *
 * Writes are serialized in-process and atomic on disk. Thirteen months are
 * kept. A missing file is zero spend; an unreadable or corrupt one throws
 * (the use case then refuses new lines rather than guess).
 */
import { loadYaml, saveYaml } from '#system/utils/FileIO.mjs';
import { ISpeechSpendLedger } from '../application/ports/ISpeechSpendLedger.mjs';

const KEEP_MONTHS = 13;
const round = (n) => Math.round(n * 1e6) / 1e6;

export class YamlSpeechSpendLedger extends ISpeechSpendLedger {
  #basePath;
  #chain = Promise.resolve();

  /** @param {{basePath: string}} deps the file path without extension */
  constructor({ basePath } = {}) {
    super();
    if (typeof basePath !== 'string' || !basePath) throw new Error('YamlSpeechSpendLedger requires a basePath');
    this.#basePath = basePath;
  }

  #read() {
    const doc = loadYaml(this.#basePath);
    return doc && typeof doc === 'object' ? doc : {};
  }

  async spent(account, { day, month }) {
    await this.#chain;
    const entry = this.#read().months?.[month]?.[account];
    return { dayUsd: Number(entry?.days?.[day]?.usd) || 0, monthUsd: Number(entry?.usd) || 0 };
  }

  async record(account, { day, month, usd, chars = 0 }) {
    const run = this.#chain.then(() => {
      const doc = this.#read();
      const months = { ...(doc.months ?? {}) };
      const acct = { usd: 0, chars: 0, lines: 0, days: {}, ...(months[month]?.[account] ?? {}) };
      const today = { usd: 0, chars: 0, lines: 0, ...(acct.days?.[day] ?? {}) };
      const add = Number(usd) || 0;
      months[month] = {
        ...(months[month] ?? {}),
        [account]: {
          usd: round(acct.usd + add), chars: acct.chars + chars, lines: acct.lines + 1,
          days: { ...(acct.days ?? {}), [day]: { usd: round(today.usd + add), chars: today.chars + chars, lines: today.lines + 1 } },
        },
      };
      const kept = Object.keys(months).sort().slice(-KEEP_MONTHS);
      saveYaml(this.#basePath, { months: Object.fromEntries(kept.map((m) => [m, months[m]])) });
    });
    this.#chain = run.catch(() => {});
    return run;
  }
}

export default YamlSpeechSpendLedger;
