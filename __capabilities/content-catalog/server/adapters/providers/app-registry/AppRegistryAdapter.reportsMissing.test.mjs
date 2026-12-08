import { describe, expect, it } from 'vitest';
import { AppRegistryAdapter } from './AppRegistryAdapter.mjs';

describe('AppRegistryAdapter presence', () => {
  it('reports missing apps: null means the household has no such app', async () => {
    const adapter = new AppRegistryAdapter({ apps: { webcam: { label: 'Webcam' } } });
    expect(adapter.reportsMissing).toBe(true);
    expect(await adapter.getItem('app:nope', { strict: true })).toBeNull();
    expect(await adapter.getItem('app:webcam', { strict: true })).toMatchObject({ title: 'Webcam' });
  });
});
