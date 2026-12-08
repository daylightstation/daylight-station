import { describe, it, expect } from 'vitest';
import { NotificationGovernanceConfigSource } from './NotificationGovernanceConfigSource.mjs';

const source = config => new NotificationGovernanceConfigSource({ configService: { reloadHouseholdAppConfig: () => config } });

describe('NotificationGovernanceConfigSource', () => {
  it('reads calendar_reminders as given', () => {
    const rules = [{ user: 'kim', lead_minutes: 5, attention: { level: 'full-screen' } }];
    expect(source({ calendar_reminders: rules }).read().calendarReminders).toEqual(rules);
  });
  it('no block, or not a list: no reminders', () => {
    expect(source({}).read().calendarReminders).toEqual([]);
    expect(source({ calendar_reminders: { user: 'kim' } }).read().calendarReminders).toEqual([]);
    expect(source(null).read().calendarReminders).toEqual([]);
  });
  it('keeps cooldown defaults', () => {
    expect(source({}).read().cooldowns).toEqual({ default: 60 });
  });
});
