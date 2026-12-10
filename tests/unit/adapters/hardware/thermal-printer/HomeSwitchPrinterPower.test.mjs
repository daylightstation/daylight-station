import { describe, it, expect, vi } from 'vitest';
import { HomeSwitchPrinterPower } from '#adapters/hardware/thermal-printer/HomeSwitchPrinterPower.mjs';

describe('HomeSwitchPrinterPower', () => {
  it('turns the configured switch off and on', async () => {
    const callService = vi.fn(async () => ({ ok: true }));
    const power = new HomeSwitchPrinterPower({ gateway: () => ({ callService }), entityId: 'switch.desk_printer' });
    await power.setPower(false);
    await power.setPower(true);
    expect(callService.mock.calls).toEqual([
      ['switch', 'turn_off', { entity_id: 'switch.desk_printer' }],
      ['switch', 'turn_on', { entity_id: 'switch.desk_printer' }],
    ]);
  });

  it('throws when the hub refuses or is not configured', async () => {
    const refused = new HomeSwitchPrinterPower({ gateway: () => ({ callService: async () => ({ ok: false, error: 'nope' }) }), entityId: 'switch.x' });
    await expect(refused.setPower(true)).rejects.toThrow('nope');
    const absent = new HomeSwitchPrinterPower({ gateway: () => null, entityId: 'switch.x' });
    await expect(absent.setPower(true)).rejects.toThrow(/not configured/);
  });
});
