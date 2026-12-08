import { describe, it, expect } from 'vitest';
import { createFleetStatus } from './fleetMembers.mjs';

const bus = { onClientMessage() {}, onClientDisconnection() {} };
const household = (files) => ({ household: { read: (a) => { if (a in files) return files[a]; const e = new Error('nope'); e.code = 'ENOENT'; throw e; } } });

describe('fleet members', () => {
  it('splits the machine from the app, counts paired speakers, and finds the e-ink panels and HA readers', async () => {
    const recent = new Date(Date.now() - 3_600_000).toISOString();
    const fleet = createFleetStatus({
      eventBus: bus,
      playbackHubContainer: { broadcaster: { getLastSnapshot: () => ({ fetchedAt: new Date(), devices: [
        { color: 'green', status_code: 'playing', status: 'Playing' },
        { color: 'yoto', status_code: 'unpaired', status: 'No speaker paired' },
      ] }) } },
      haGateway: { getState: async () => ({ state: 'on', lastChanged: recent }) },
      dataService: household({
        'hardware/fleet': { readers: [{ id: 'livingroom-nfc', name: 'Living-room NFC reader', ha_status: 'binary_sensor.reader_status', trigger_location: 'livingroom' }] },
        'hardware/eink/telemetry': { 'upstairs-eink': { at: recent, batteryPercent: 41 } },
        'screens/upstairs-eink': { refresh: { interval: '6h' }, hardware: { device: 'reterminal-e1004' } },
      }),
    });
    const { members } = await fleet.status();
    const by = Object.fromEntries(members.map((m) => [m.id, m]));
    expect(by.server.detail).toMatch(/^Machine up /);
    expect(by.app.detail).toMatch(/^Up /);
    expect(by['playback-hub']).toMatchObject({ detail: '1 speaker · 1 lane with none paired', opens: 'speakers' });
    expect(by['livingroom-nfc']).toMatchObject({ name: 'Living-room NFC reader', state: 'online' });
    expect(by['upstairs-eink']).toMatchObject({ name: 'Upstairs e-ink panel', state: 'online', detail: 'Battery 41% · wakes every 6 h' });
    const hub = await fleet.detail('playback-hub');
    expect(hub.info).toContainEqual({ label: 'Yoto lane', value: 'No speaker paired' });
  });
});
