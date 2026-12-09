import { describe, it, expect } from 'vitest';
import { NotificationCar } from './NotificationCar.mjs';

describe('NotificationCar', () => {
  it('holds by default', () => {
    expect(NotificationCar.from(null).toWire()).toEqual({ mode: 'hold', spoken: null });
    expect(NotificationCar.from({ mode: 'never', spoken: 'ignored' }).toWire()).toEqual({ mode: 'never', spoken: null });
  });

  it('speaks only with spoken text written to be heard', () => {
    expect(NotificationCar.from({ mode: 'speak', spoken: ' Garage door has been open 20 minutes. ' }).toWire())
      .toEqual({ mode: 'speak', spoken: 'Garage door has been open 20 minutes.' });
    expect(() => NotificationCar.from({ mode: 'speak' })).toThrow(/spoken text/);
    expect(() => NotificationCar.from({ mode: 'speak', spoken: 'See https://example.org' })).toThrow(/links/);
    expect(() => NotificationCar.from({ mode: 'speak', spoken: 'Done 🎉' })).toThrow(/emoji/);
    expect(() => NotificationCar.from({ mode: 'speak', spoken: 'x'.repeat(241) })).toThrow(/1-240/);
  });

  it('refuses an unknown mode', () => {
    expect(() => NotificationCar.from({ mode: 'shout' })).toThrow(/invalid mode/);
  });
});
