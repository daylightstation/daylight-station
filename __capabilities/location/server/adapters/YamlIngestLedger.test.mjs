import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { YamlIngestLedger } from './YamlIngestLedger.mjs';

const dirs = [];
function ledgerAt() {
  const dir = mkdtempSync(path.join(tmpdir(), 'location-ledger-'));
  dirs.push(dir);
  const base = path.join(dir, 'location', 'ingest-ledger');
  return { base, ledger: new YamlIngestLedger({ basePath: () => base }) };
}
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

describe('YamlIngestLedger', () => {
  it('an absent file is an empty ledger', () => {
    expect(ledgerAt().ledger.load('member')).toEqual({ batches: {}, events: {} });
  });

  it('saves one user without touching another', () => {
    const { ledger, base } = ledgerAt();
    ledger.save('a', { batches: { 'b-0001-abc': { receivedAt: 'x', live: true, stored: false } }, events: {} });
    ledger.save('b', { batches: {}, events: { 'e-1': 'y' } });
    expect(ledger.load('a').batches['b-0001-abc']).toEqual({ receivedAt: 'x', live: true, stored: false });
    expect(ledger.load('b').events).toEqual({ 'e-1': 'y' });
    expect(readFileSync(`${base}.yml`, 'utf8')).toMatch(/^users:/);
  });

  it('a corrupt file throws instead of reading as empty', () => {
    const { ledger, base } = ledgerAt();
    ledger.save('a', { batches: {}, events: {} });
    writeFileSync(`${base}.yml`, 'users: [unclosed\n');
    expect(() => ledger.load('a')).toThrow();
    expect(() => ledger.save('a', { batches: {}, events: {} })).toThrow();
  });

  it.skipIf(process.getuid?.() === 0)('an unreadable file throws', () => {
    const { ledger, base } = ledgerAt();
    ledger.save('a', { batches: {}, events: {} });
    chmodSync(`${base}.yml`, 0o000);
    try {
      expect(() => ledger.load('a')).toThrow();
    } finally {
      chmodSync(`${base}.yml`, 0o600);
    }
  });
});
