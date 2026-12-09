import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createHouseholdRouter } from './household.mjs';

const roster = [
  { id: 'kid-a', name: 'Kid A', group_label: null, birthyear: 2015 },
  { id: 'parent-a', name: 'Parent A', group_label: 'Dad', birthyear: 1980 },
];

function app(userService) {
  const a = express();
  a.use('/api/v1/household', createHouseholdRouter({ userService }));
  return a;
}

describe('household router', () => {
  it('answers the household roster in household order', async () => {
    const res = await request(app({ getHouseholdRoster: () => roster })).get('/api/v1/household/roster');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ users: roster });
  });

  it('answers an empty roster as an empty list', async () => {
    const res = await request(app({ getHouseholdRoster: () => null })).get('/api/v1/household/roster');
    expect(res.body).toEqual({ users: [] });
  });

  it('refuses to be built without the roster', () => {
    expect(() => createHouseholdRouter({ userService: {} })).toThrow(/getHouseholdRoster/);
  });
});
