import { describe, it, expect } from 'vitest';
import { APP_REGISTRY } from './appRegistry.js';
import { SCREEN_APP_DEFINITIONS } from '../../../__capabilities/screen-host/portable/appDefinitions.mjs';

describe('the browser app registry and the shared app definitions', () => {
  it('name the same apps with the same labels and parameters', () => {
    const browser = Object.fromEntries(Object.entries(APP_REGISTRY).map(([id, app]) => [id, { label: app.label, param: app.param ?? null }]));
    expect(browser).toEqual(SCREEN_APP_DEFINITIONS);
  });
});
