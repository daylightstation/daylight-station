import { describe, it, expect, vi } from 'vitest';
import { bootstrapNotifications } from '#composition/modules/notifications.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const quiet = { debug() {}, warn() {}, info() {}, child() { return quiet; } };

describe('bootstrapNotifications calendar reminders wiring', () => {
  it('reads the rules from notifications.yml and the events from current/calendar, and pushes', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-cal-'));
    try {
      const config = { quiet_hours: { enabled: false }, calendar_reminders: [{ user: 'kim', lead_minutes: 5, attention: { level: 'full-screen', vibration: 'double' } }] };
      const callService = vi.fn().mockResolvedValue({});
      const loadCurrent = vi.fn(() => [{ id: 'e1', summary: 'Dentist', startDateTime: '2026-12-07T18:04:00-08:00', allday: false }]);
      const { calendarReminders } = bootstrapNotifications({
        eventBus: { publish() {} },
        configService: { reloadHouseholdAppConfig: () => config },
        haGateway: { callService },
        resolveNotifyService: () => 'mobile_app_kim',
        loadCurrent,
        timezone: () => 'America/Los_Angeles',
        dataPath: dir,
        clock: { now: () => new Date('2026-12-07T18:00:00-08:00') },
        logger: quiet,
      });
      expect(await calendarReminders.run()).toEqual({ sent: 1, rules: 1 });
      expect(loadCurrent).toHaveBeenCalledWith('kim', 'calendar');
      expect(callService).toHaveBeenCalledWith('notify', 'mobile_app_kim', expect.objectContaining({
        title: 'Dentist', message: 'Starts at 6:04 PM',
        data: expect.objectContaining({ priority: 'high', ttl: 0, vibrationPattern: '0, 80, 120, 80' }),
      }));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('without a current-state reader there are no calendar reminders', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-cal-'));
    try {
      expect(bootstrapNotifications({ eventBus: { publish() {} }, dataPath: dir, logger: quiet }).calendarReminders).toBeNull();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
