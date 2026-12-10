/** A printer's power, switched through the home automation gateway. */
import { IPrinterPower } from '#apps/printer/ports/IPrinterPower.mjs';

export class HomeSwitchPrinterPower extends IPrinterPower {
  #gateway; #entityId;

  /** @param {{ gateway: () => object|null, entityId: string }} options */
  constructor({ gateway, entityId }) {
    super();
    this.#gateway = gateway;
    this.#entityId = entityId;
  }

  async setPower(on) {
    const gateway = this.#gateway();
    if (!gateway) throw new Error('Home automation is not configured');
    const result = await gateway.callService('switch', on ? 'turn_on' : 'turn_off', { entity_id: this.#entityId });
    if (result?.ok === false) throw new Error(result.error || 'Power switch call failed');
  }
}

export default HomeSwitchPrinterPower;
