/**
 * Device trust capability: the only entry other owners import.
 * Reference: __docs/reference/device-trust/README.md.
 *
 * @typedef {import('./application/contracts/deviceProof.mjs').VerifyProof} VerifyProof
 * @typedef {import('./application/contracts/deviceProof.mjs').IssueProofChallenge} IssueProofChallenge
 * @typedef {import('./application/contracts/deviceProof.mjs').HasActiveKey} HasActiveKey
 * @typedef {import('./application/contracts/deviceProof.mjs').DeviceProof} DeviceProof
 * @typedef {import('./application/contracts/deviceProof.mjs').DeviceActor} DeviceActor
 */
export { createDeviceTrustModule } from './composition.mjs';
