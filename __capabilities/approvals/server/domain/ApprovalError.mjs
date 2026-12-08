/**
 * ApprovalError: a refusal by an approvals rule, with the code the API answers.
 *
 * @module approvals/domain/ApprovalError
 */
export class ApprovalError extends Error {
  /** @param {string} code @param {string} [message] */
  constructor(code, message = code) {
    super(message);
    this.name = 'ApprovalError';
    this.code = code;
  }
}

export default ApprovalError;
