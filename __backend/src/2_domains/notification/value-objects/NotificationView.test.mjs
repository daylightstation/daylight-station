import { describe, it, expect } from 'vitest';
import { NotificationView, VIEW_BLOCK_TYPES } from './NotificationView.mjs';

const ride = {
  blocks: [
    { type: 'title', text: 'Your ride is here' },
    { type: 'body', text: 'Blue Prius, front of the house' },
    { type: 'countdown', until: '2026-12-07T18:05:00-08:00', label: 'Waits until' },
    { type: 'actions' },
  ],
};

describe('NotificationView', () => {
  it('holds the blocks in order, and no view-level link by default', () => {
    const v = new NotificationView(ride);
    expect(v.blocks).toEqual(ride.blocks);
    expect(v.deepLink).toBeNull();
  });
  it('the closed list of block types', () => {
    expect(VIEW_BLOCK_TYPES).toEqual(['title', 'body', 'image', 'countdown', 'actions', 'link']);
  });
  it('keeps image, link and a view-level deep link as app paths', () => {
    const v = new NotificationView({
      blocks: [{ type: 'image', url: '/api/v1/img/car.jpg' }, { type: 'link', label: 'Open the map', deepLink: '/home' }],
      deepLink: '/home',
    });
    expect(v.blocks).toEqual([{ type: 'image', url: '/api/v1/img/car.jpg' }, { type: 'link', label: 'Open the map', deepLink: '/home' }]);
    expect(v.deepLink).toBe('/home');
  });
  it('drops keys a block type does not hold', () => {
    const v = new NotificationView({ blocks: [{ type: 'title', text: 'Dinner', colour: 'red' }] });
    expect(v.blocks[0]).toEqual({ type: 'title', text: 'Dinner' });
  });
  it('needs 1 to 8 blocks', () => {
    expect(() => new NotificationView({ blocks: [] })).toThrow(/1-8 blocks/);
    expect(() => new NotificationView({ blocks: Array(9).fill({ type: 'actions' }) })).toThrow(/1-8 blocks/);
    expect(() => new NotificationView({})).toThrow(/1-8 blocks/);
  });
  it('rejects an unknown block type', () => {
    expect(() => new NotificationView({ blocks: [{ type: 'video', url: '/x' }] })).toThrow(/block type/);
  });
  it('rejects oversize text', () => {
    expect(() => new NotificationView({ blocks: [{ type: 'title', text: 'x'.repeat(81) }] })).toThrow(/title/);
    expect(() => new NotificationView({ blocks: [{ type: 'body', text: 'x '.repeat(301) }] })).toThrow(/body/);
    expect(() => new NotificationView({ blocks: [{ type: 'countdown', until: '2026-12-07T18:05:00-08:00', label: 'x'.repeat(41) }] })).toThrow(/label/);
  });
  it('rejects text with a push-standard defect', () => {
    expect(() => new NotificationView({ blocks: [{ type: 'body', text: 'Starts at 2026-12-07T18:05' }] })).toThrow(/iso-timestamp/);
    expect(() => new NotificationView({ blocks: [{ type: 'title', text: 'None' }] })).toThrow(/none/);
  });
  it('rejects an image that is not a backend path', () => {
    expect(() => new NotificationView({ blocks: [{ type: 'image', url: 'https://x/y.png' }] })).toThrow(/image/);
  });
  it('rejects a link or view deep link that is not an app path', () => {
    expect(() => new NotificationView({ blocks: [{ type: 'link', label: 'Go', deepLink: 'https://x' }] })).toThrow(/deepLink/);
    expect(() => new NotificationView({ blocks: [{ type: 'actions' }], deepLink: '//x' })).toThrow(/deepLink/);
  });
  it('a countdown needs a time with its offset', () => {
    expect(() => new NotificationView({ blocks: [{ type: 'countdown', until: '2026-12-07 18:05' }] })).toThrow(/until/);
    expect(() => new NotificationView({ blocks: [{ type: 'countdown', until: '2026-12-07T18:05:00' }] })).toThrow(/until/);
    expect(new NotificationView({ blocks: [{ type: 'countdown', until: '2026-12-08T02:05:00Z' }] }).blocks[0]).toEqual({ type: 'countdown', until: '2026-12-08T02:05:00Z', label: null });
  });
  it('one actions block at most', () => {
    expect(() => new NotificationView({ blocks: [{ type: 'actions' }, { type: 'actions' }] })).toThrow(/actions/);
  });
  it('is frozen, and from() passes an instance through', () => {
    const v = new NotificationView(ride);
    expect(Object.isFrozen(v)).toBe(true);
    expect(Object.isFrozen(v.blocks)).toBe(true);
    expect(NotificationView.from(v)).toBe(v);
    expect(NotificationView.from(null)).toBeNull();
  });
});
