export type JiangxuErrorCode =
  | 'INVALID_INPUT'
  | 'REVISION_CONFLICT'
  | 'WORKSPACE_ACCESS_DENIED'
  | 'SCRIPT_PARSE_ERROR'
  | 'BLOCKING_ERROR'
  | 'LOGIN_REQUIRED'
  | 'SCOPE_CHANGED'
  | 'PLATFORM_TRANSPORT_ERROR'
  | 'PLATFORM_API_ERROR'
  | 'ASSET_BINDING_PENDING'
  | 'ASSET_BINDING_FAILED'
  | 'QUOTE_EXPIRED'
  | 'BUDGET_EXCEEDED'
  | 'SUBMISSION_UNKNOWN'
  | 'MEDIA_UNTRUSTED_DOMAIN'
  | 'CONTINUITY_EXTRACT_ERROR'
  | 'LOCK_BUSY';

export class JiangxuError extends Error {
  readonly code: JiangxuErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: JiangxuErrorCode, message: string, details?: Record<string, unknown>, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'JiangxuError';
    this.code = code;
    this.details = details;
  }
}

export function assertCondition(
  condition: unknown,
  code: JiangxuErrorCode,
  message: string,
  details?: Record<string, unknown>
): asserts condition {
  if (!condition) {
    throw new JiangxuError(code, message, details);
  }
}

export function redactSecrets(input: string, secret?: string | null): string {
  if (!secret) return input;
  return input.split(secret).join('[REDACTED]');
}
