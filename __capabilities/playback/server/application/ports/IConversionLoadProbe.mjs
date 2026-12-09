/**
 * How busy the media encoder is right now, for capacity admission
 * (domain/playback/decideAdmission.mjs). Vendor-neutral: the provider's own
 * census of running encodes and the host's load stay in adapters.
 *
 * `read()` never throws and never waits past its own deadline. A field it
 * could not establish is null (unknown), never zero.
 *
 * @interface IConversionLoadProbe
 */
export class IConversionLoadProbe {
  /** @returns {Promise<{activeEncodes: number|null, loadPerCore: number|null}>} */
  async read() { throw new Error('IConversionLoadProbe.read must be implemented'); }
}

export default IConversionLoadProbe;
