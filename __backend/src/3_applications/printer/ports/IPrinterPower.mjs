/** Switches one printer's mains power. */
export class IPrinterPower {
  async setPower(_on) { throw new Error('IPrinterPower.setPower must be implemented'); }
}
