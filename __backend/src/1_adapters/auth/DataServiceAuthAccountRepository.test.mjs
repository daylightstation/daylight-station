import { describe, it, expect } from 'vitest';
import { DataServiceAuthAccountRepository } from './DataServiceAuthAccountRepository.mjs';

function build({ files = {} } = {}) {
  const writes = [];
  const dataService = {
    user: {
      read: (p, u) => files[`${u}/${p}`] ?? null,
      write: (p, v, u) => { writes.push(`${u}/${p}`); files[`${u}/${p}`] = structuredClone(v); },
    },
    household: { write() {} },
    system: { read: () => null, write() {} },
  };
  const configService = {
    getDefaultHouseholdId: () => 'hh',
    getAllUserProfiles: () => new Map([['alice', { username: 'alice' }]]),
  };
  return { repo: new DataServiceAuthAccountRepository({ dataService, configService }), files, writes };
}

describe('DataServiceAuthAccountRepository login state path', () => {
  it('reads account/login', () => {
    const { repo } = build({ files: { 'alice/profile': { username: 'alice' }, 'alice/account/login': { password_hash: 'new' } } });
    expect(repo.getAccount('alice').passwordDigest).toBe('new');
  });

  it('falls back to legacy auth/login when account/login does not exist', () => {
    const { repo } = build({ files: { 'alice/profile': { username: 'alice' }, 'alice/auth/login': { password_hash: 'old' } } });
    expect(repo.getAccount('alice').passwordDigest).toBe('old');
  });

  it('prefers account/login over legacy', () => {
    const { repo } = build({ files: { 'alice/profile': { username: 'alice' }, 'alice/account/login': { password_hash: 'new' }, 'alice/auth/login': { password_hash: 'old' } } });
    expect(repo.getAccount('alice').passwordDigest).toBe('new');
  });

  it('writes only to account/login, carrying legacy fields forward', () => {
    const { repo, files, writes } = build({ files: { 'alice/profile': { username: 'alice' }, 'alice/auth/login': { password_hash: 'old', invited_by: 'bob' } } });
    repo.recordLogin('alice', '2026-12-09T00:00:00Z');
    expect(writes).toEqual(['alice/account/login']);
    expect(files['alice/account/login']).toMatchObject({ password_hash: 'old', invited_by: 'bob', last_login: '2026-12-09T00:00:00Z' });
  });

  it('setCredentials writes account/login', () => {
    const { repo, writes } = build({ files: { 'alice/profile': { username: 'alice' } } });
    repo.setCredentials('alice', { passwordDigest: 'x', authenticatedAt: 't' });
    expect(writes).toEqual(['alice/account/login']);
  });
});
