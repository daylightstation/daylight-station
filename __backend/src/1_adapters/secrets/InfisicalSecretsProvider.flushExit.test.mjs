import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A CLI saves a token and awaits flush(). With Infisical failing, nothing but
// the provider's timers is left on the event loop: they must keep the process
// alive until flush() answers, and the answer must say what did not land.

const providerUrl = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'InfisicalSecretsProvider.mjs')).href;
let dir;

function script({ failFirst }) {
  return `
import { InfisicalSecretsProvider } from ${JSON.stringify(providerUrl)};
let n = 0;
const client = {
  listFolders: async () => ['user_alice'],
  listSecrets: async () => [],
  upsertSecret: async () => {
    n += 1;
    if (n <= ${failFirst}) throw Object.assign(new Error('fetch failed'), { name: 'TypeError', code: 'ECONNREFUSED' });
  },
  deleteSecret: async () => {},
};
const provider = new InfisicalSecretsProvider({ client, bootTimeoutMs: 200, writeRetryFirstMs: 50 });
await provider.initialize();
provider.setUserAuth('alice', 'strava', { refresh: 'new-token' });
const result = await provider.flush({ timeoutMs: 600 });
console.log(JSON.stringify(result));
process.exit(result?.pending ? 3 : 0);
`;
}

function run(name, body) {
  const file = path.join(dir, `${name}.mjs`);
  fs.writeFileSync(file, body);
  return spawnSync(process.execPath, [file], { encoding: 'utf8', timeout: 15_000 });
}

describe('flush keeps a CLI alive until it answers (I1)', () => {
  beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flush-exit-')); });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('cli_flush_with_failing_infisical_reports_pending_and_exits_nonzero', () => {
    const out = run('always-fails', script({ failFirst: 1000 }));
    expect(out.stdout.trim()).toBe('{"pending":1}');
    expect(out.status).toBe(3);
  });

  it('cli_flush_retries_while_waiting_and_lands', () => {
    const out = run('fails-once', script({ failFirst: 1 }));
    expect(out.stdout.trim()).toBe('{"pending":0}');
    expect(out.status).toBe(0);
  });
});
