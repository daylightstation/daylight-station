import { describe, it, expect, vi, afterEach } from 'vitest';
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
    expect(by['playback-hub']).toMatchObject({ detail: '1 speaker', opens: 'speakers' });
    expect(by['livingroom-nfc']).toMatchObject({ name: 'Living-room NFC reader', state: 'online' });
    expect(by['upstairs-eink']).toMatchObject({ name: 'Upstairs e-ink panel', state: 'online', detail: 'Battery 41% · wakes every 6 h' });
    const hub = await fleet.detail('playback-hub');
    expect(hub.info.map((i) => i.label)).not.toContain('Yoto lane');
  });

  describe('a board polled over HTTP', () => {
    afterEach(() => vi.unstubAllGlobals());
    const make = () => createFleetStatus({
      eventBus: bus,
      dataService: household({ 'hardware/fleet': { polled: [
        { id: 'office-ir', name: 'Office IR blaster', health: 'http://board.example/health', via: 'Home Assistant' },
        { id: 'bad', name: 'Bad', health: 'file:///etc/passwd' },
      ] } }),
    });

    it('is online while its health page answers, with its uptime and what it sent', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ uptime_ms: 7_200_000, sends: 3, last_code: 'power', codes: ['power', 'hdmi1'] }) })));
      const fleet = make();
      const { members } = await fleet.status();
      expect(members.map((m) => m.id)).not.toContain('bad');
      expect(members.find((m) => m.id === 'office-ir')).toMatchObject({ state: 'online', detail: 'Board up 2 h' });
      const d = await fleet.detail('office-ir');
      expect(d.info).toContainEqual({ label: 'Sent since boot', value: '3 (last: power)' });
      expect(d.logs.available).toBe(false);
    });

    it('is offline when it does not answer, keeping when it last did', async () => {
      const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ uptime_ms: 60_000 }) }));
      vi.stubGlobal('fetch', fetch);
      const fleet = make();
      await fleet.status();
      fetch.mockRejectedValue(new Error('timeout'));
      const row = (await fleet.status()).members.find((m) => m.id === 'office-ir');
      expect(row.state).toBe('offline');
      expect(row.lastSeenAt).not.toBeNull();
    });
  });
});
