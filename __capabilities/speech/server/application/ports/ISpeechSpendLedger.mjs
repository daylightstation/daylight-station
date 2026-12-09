/**
 * ISpeechSpendLedger — what each voice account has cost, by day and month.
 *
 * Durable: a restart must not reset a month's spend. `account` is the
 * gateway's own name for the bill a line goes on; `day` is `YYYY-MM-DD` and
 * `month` `YYYY-MM` in the household's time zone.
 *
 * @interface
 */
export class ISpeechSpendLedger {
  /** @returns {Promise<{dayUsd: number, monthUsd: number}>} */
  async spent(_account, { day, month }) { throw new Error('ISpeechSpendLedger.spent must be implemented'); }

  /** @returns {Promise<void>} */
  async record(_account, { day, month, usd, chars }) { throw new Error('ISpeechSpendLedger.record must be implemented'); }
}

export default ISpeechSpendLedger;
