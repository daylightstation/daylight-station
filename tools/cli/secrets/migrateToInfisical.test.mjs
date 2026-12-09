import { describe, it, expect } from 'vitest';
import { planMigration, applyMigration } from './migrateToInfisical.mjs';

const TREE = {
  secrets: { OPENAI_API_KEY: 'flat' },
  system: {
    google: { client_id: 'cid', api_key: 'sys-key' },
    openai: { api_key: 'sk' },
    sessions: { sessions: [] },
  },
  households: {
    default: {
      plex: { token: 'p' },
      google: { GOOGLE_API_KEY: 'sys-key', GOOGLE_BOOKS_API_KEY: 'books', GOOGLE_CSE_ID: 'cse' },
      buxfer: { email: 'e', password: 'pw' },
      foursquare: { token: 'f' },
      memos: { token: 'm' },
      payroll: { base_url: 'u', company: 'c', auth_key: 'only-hh' },
      libby: { token: 'gone' },
    },
  },
  users: {
    alice: {
      strava: { refresh: 'r' },
      buxfer: { email: 'e', password: 'pw' },
      payroll: { base_url: 'u', company: 'c', cookie_name: 'ck' },
      login: { password_hash: 'h' },
      libby: { token: 'gone' },
    },
    'web:alice': { x: { y: 'z' } },
  },
};

const rowsBy = (rows) => Object.fromEntries(rows.map((r) => [`${r.folder} ${r.name}`, r.action]));

describe('planMigration', () => {
  it('maps scopes to folders and applies the de-dup rules', () => {
    const { rows, errors } = planMigration(TREE, {});
    const by = rowsBy(rows);
    expect(by['/system OPENAI_API_KEY']).toBe('create');
    expect(by['/system openai__api_key']).toBe('create');
    expect(by['/system google__books_api_key']).toBe('create');
    expect(by['/system google__cse_id']).toBe('create');
    expect(by['/household plex__token']).toBe('create');
    expect(by['/user_alice strava__refresh']).toBe('create');
    // household payroll fields missing in user payroll are merged in
    expect(by['/user_alice payroll__auth_key']).toBe('create');
    expect(by['/user_alice payroll__cookie_name']).toBe('create');
    // dropped copies and non-secrets never reach Infisical
    const names = rows.map((r) => `${r.folder} ${r.name}`);
    expect(by['/household buxfer__email']).toBe('create');
    for (const gone of ['/household google__GOOGLE_API_KEY', '/household foursquare__token',
      '/household memos__token', '/household payroll__auth_key', '/user_alice buxfer__email', '/user_alice login__password_hash',
      '/household libby__token', '/user_alice libby__token', '/system sessions__sessions']) {
      expect(names).not.toContain(gone);
    }
    expect(errors).toEqual(['username "web:alice" cannot be a folder name']);
  });

  it('a conflicting duplicate is reported, not written', () => {
    const tree = structuredClone(TREE);
    tree.households.default.google.GOOGLE_CSE_ID = 'different';
    tree.system.google.cse_id = 'existing';
    const { rows } = planMigration(tree, {});
    expect(rows.find((r) => r.name === 'google__cse_id')).toMatchObject({ folder: '/system', action: 'skip:conflict' });
  });

  it('compares against what Infisical already holds', () => {
    const { rows } = planMigration(TREE, { '/household': { plex__token: 'p' }, '/system': { openai__api_key: 'old' } });
    const by = rowsBy(rows);
    expect(by['/household plex__token']).toBe('same');
    expect(by['/system openai__api_key']).toBe('update');
  });

  it('rows never carry values', () => {
    const { rows } = planMigration(TREE, {});
    const text = JSON.stringify(rows);
    for (const v of ['flat', 'sk', 'pw', 'only-hh', 'books']) expect(text).not.toContain(`"${v}"`);
  });
});

describe('applyMigration', () => {
  it('writes create and update rows only', async () => {
    const writes = [];
    const client = { upsertSecret: async (a) => writes.push(`${a.path} ${a.name}`) };
    const { rows, values } = planMigration(TREE, { '/household': { plex__token: 'p' } });
    await applyMigration(client, rows, values);
    expect(writes).toContain('/system openai__api_key');
    expect(writes).not.toContain('/household plex__token');
    expect(writes.length).toBe(rows.filter((r) => r.action === 'create' || r.action === 'update').length);
  });
});
