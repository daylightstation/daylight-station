import { describe, it, expect } from 'vitest';
import { NotificationAttention, ATTENTION_LEVELS, VIBRATIONS } from './NotificationAttention.mjs';

describe('NotificationAttention', () => {
  it('holds a level, a vibration, a sound, a timeout and critical', () => {
    const a = new NotificationAttention({ level: 'full-screen', vibration: 'car-here', sound: 'alarm', timeoutSec: 120, critical: true });
    expect(a.toJSON()).toEqual({ level: 'full-screen', vibration: 'car-here', sound: 'alarm', timeoutSec: 120, critical: true });
  });
  it('defaults: no vibration of its own, the default sound, stays until dismissed, not critical', () => {
    expect(new NotificationAttention({ level: 'wake' }).toJSON()).toEqual({ level: 'wake', vibration: 'none', sound: 'default', timeoutSec: 0, critical: false });
  });
  it('the closed lists', () => {
    expect(ATTENTION_LEVELS).toEqual(['passive', 'heads-up', 'wake', 'full-screen']);
    expect(VIBRATIONS).toEqual(['none', 'tick', 'double', 'long', 'car-here', 'alarm']);
  });
  it('rejects an unknown level', () => {
    expect(() => new NotificationAttention({ level: 'loud' })).toThrow(/level/);
  });
  it('rejects an unknown vibration pattern', () => {
    expect(() => new NotificationAttention({ level: 'heads-up', vibration: 'buzz' })).toThrow(/vibration/);
  });
  it('rejects an unknown sound', () => {
    expect(() => new NotificationAttention({ level: 'heads-up', sound: 'siren' })).toThrow(/sound/);
  });
  it('rejects a timeout outside 0-3600 or not whole', () => {
    expect(() => new NotificationAttention({ level: 'heads-up', timeoutSec: 3601 })).toThrow(/timeoutSec/);
    expect(() => new NotificationAttention({ level: 'heads-up', timeoutSec: -1 })).toThrow(/timeoutSec/);
    expect(() => new NotificationAttention({ level: 'heads-up', timeoutSec: 1.5 })).toThrow(/timeoutSec/);
  });
  it('is frozen', () => {
    expect(Object.isFrozen(new NotificationAttention({ level: 'passive' }))).toBe(true);
  });
  describe('from', () => {
    it('absent: heads-up when the presentation is high importance', () => {
      expect(NotificationAttention.from(null, { importance: 'high' }).level).toBe('heads-up');
    });
    it('absent: passive otherwise', () => {
      expect(NotificationAttention.from(undefined, { importance: 'default' }).level).toBe('passive');
      expect(NotificationAttention.from(undefined).level).toBe('passive');
    });
    it('a given level without other fields keeps the defaults', () => {
      expect(NotificationAttention.from({ level: 'full-screen' }, { importance: 'low' }).toJSON())
        .toEqual({ level: 'full-screen', vibration: 'none', sound: 'default', timeoutSec: 0, critical: false });
    });
    it('a block without a level takes the level from importance', () => {
      expect(NotificationAttention.from({ vibration: 'double' }, { importance: 'high' }).toJSON())
        .toMatchObject({ level: 'heads-up', vibration: 'double' });
    });
    it('passes an instance through', () => {
      const a = new NotificationAttention({ level: 'wake' });
      expect(NotificationAttention.from(a)).toBe(a);
    });
  });
  it('isLoud: wake and full-screen ask more than a card', () => {
    expect(new NotificationAttention({ level: 'wake' }).isLoud).toBe(true);
    expect(new NotificationAttention({ level: 'full-screen' }).isLoud).toBe(true);
    expect(new NotificationAttention({ level: 'heads-up' }).isLoud).toBe(false);
  });
});
