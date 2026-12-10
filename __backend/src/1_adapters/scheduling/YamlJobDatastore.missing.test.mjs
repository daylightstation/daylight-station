import { describe, expect, it } from 'vitest';
import { YamlJobDatastore } from './YamlJobDatastore.mjs';

function recordingLogger() {
  const warns = [];
  return { warns, info() {}, warn(event) { warns.push(event); }, error() {}, debug() {} };
}

describe('YamlJobDatastore without a jobs file', () => {
  it('warns once, not on every scheduler tick', async () => {
    const logger = recordingLogger();
    const store = new YamlJobDatastore({ dataService: { system: { read: () => null } }, logger });

    for (let tick = 0; tick < 5; tick += 1) expect(await store.loadJobs()).toEqual([]);

    expect(logger.warns.filter((e) => e === 'scheduler.jobStore.missing')).toHaveLength(1);
  });

  it('still picks up a jobs file created after boot', async () => {
    let jobs = null;
    const store = new YamlJobDatastore({
      dataService: { system: { read: () => jobs } },
      logger: recordingLogger(),
    });

    expect(await store.loadJobs()).toEqual([]);
    jobs = [{ id: 'nightly', name: 'nightly', schedule: '0 3 * * *' }];
    expect((await store.loadJobs()).map((j) => j.id)).toEqual(['nightly']);
  });

  it('treats an empty job list as configured, with no warning', async () => {
    const logger = recordingLogger();
    const store = new YamlJobDatastore({ dataService: { system: { read: () => [] } }, logger });

    expect(await store.loadJobs()).toEqual([]);
    expect(logger.warns).toEqual([]);
  });
});
