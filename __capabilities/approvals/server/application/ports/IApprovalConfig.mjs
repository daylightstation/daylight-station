/**
 * IApprovalConfig: the request types in effect. A file that fails validation
 * leaves the last valid config in effect; with none ever valid, there are no types.
 *
 * @module approvals/application/ports/IApprovalConfig
 */
export class IApprovalConfig {
  /** @returns {{types: Map<string, import('../../domain/RequestType.mjs').RequestType>, groups: Object<string, string[]>}} */
  current() { throw new Error('IApprovalConfig.current must be implemented'); }
}
export default IApprovalConfig;
