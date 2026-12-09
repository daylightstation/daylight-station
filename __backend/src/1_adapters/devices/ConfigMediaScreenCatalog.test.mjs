import { describe, it, expect } from 'vitest';
import { ConfigMediaScreenCatalog } from './ConfigMediaScreenCatalog.mjs';

const devices = {
  devices: {
    'livingroom-tv': { name: 'Living Room TV', location: 'Living Room', type: 'shield-tv', content_control: { provider: 'daylight-android' },
      device_control: { displays: { tv: { provider: 'homeassistant', volume_script: 'script.tv_volume' } } } },
    'garage-tv': { name: 'Garage TV', location: 'Garage', type: 'linux-pc', fleet: {} },
    'kitchen-relay': { name: 'Kitchen Relay', type: 'kitchen-relay' },
    'speaker-red': { name: 'Red Headset', location: "Kids' Rooms", type: 'speaker' },
    doorbell: { name: 'Doorbell Camera', type: 'ip-camera' },
    piano: { name: 'Piano', type: 'midi-keyboard' },
    portal: { type: 'android-tablet', content_control: {}, volume: { provider: 'daylight-android', cap: 55 } },
    'piano-tablet': { name: 'Piano Tablet', type: 'android-tablet', content_control: { provider: 'daylight-android' } },
  },
};

describe('ConfigMediaScreenCatalog', () => {
  it('lists devices.yml media surfaces as fleet: screens with name, room and type', () => {
    const catalog = new ConfigMediaScreenCatalog({ configService: { getHouseholdDevices: () => devices } });
    expect(catalog.list()).toEqual([
      // device_control is the TV's power; its volume_script ignores the level, so it cannot step.
      { id: 'fleet:livingroom-tv', screenId: 'livingroom-tv', name: 'Living Room TV', room: 'Living Room', type: 'shield-tv', wakeable: true, power: 'device', volume: false },
      { id: 'fleet:garage-tv', screenId: 'garage-tv', name: 'Garage TV', room: 'Garage', type: 'linux-pc', wakeable: false, power: null, volume: false },
      // A speaker's volume is the playback hub's, not this list's.
      { id: 'fleet:speaker-red', screenId: 'speaker-red', name: 'Red Headset', room: "Kids' Rooms", type: 'speaker', wakeable: false, power: null, volume: false },
      // A `volume:` block reads its level back, so it steps.
      { id: 'fleet:portal', screenId: 'portal', name: 'portal', room: null, type: 'android-tablet', wakeable: false, power: null, volume: true },
      // Its own display: the Daylight app wakes the screen before content loads, and turns it off and on.
      { id: 'fleet:piano-tablet', screenId: 'piano-tablet', name: 'Piano Tablet', room: null, type: 'android-tablet', wakeable: true, power: 'screen', volume: false },
    ]);
  });
  it('an unreadable device config is an empty list', () => {
    expect(new ConfigMediaScreenCatalog({ configService: { getHouseholdDevices: () => null } }).list()).toEqual([]);
  });
});
