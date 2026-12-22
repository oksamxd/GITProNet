import { type ApiErrorResponse } from '@gitpronet/types';

export enum ErrorCode {
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  VALIDATION_FAILED = 'VALIDATION_FAILED',
  NOT_FOUND = 'NOT_FOUND',
  UNAUTHORIZED = 'UNAUTHORIZED',
  FORBIDDEN = 'FORBIDDEN',
  BAD_REQUEST = 'BAD_REQUEST',
  CONFLICT = 'CONFLICT',
  TOO_MANY_REQUESTS = 'TOO_MANY_REQUESTS',
  SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',
  DATABASE_UNAVAILABLE = 'DATABASE_UNAVAILABLE',
  WORKER_UNHEALTHY = 'WORKER_UNHEALTHY',
  IDENTITY_REVOKED = 'IDENTITY_REVOKED',
  INVALID_OIDC_STATE = 'INVALID_OIDC_STATE',
  SESSION_EXPIRED = 'SESSION_EXPIRED',
  COUNTRY_ACCESS_DENIED = 'COUNTRY_ACCESS_DENIED',
  LOCALITY_ACCESS_DENIED = 'LOCALITY_ACCESS_DENIED',
}

export function createApiErrorPayload(params: {
  statusCode: number;
  errorCode: ErrorCode | string;
  message: string;
  path: string;
  requestId: string;
  details?: Record<string, unknown> | string[];
}): ApiErrorResponse {
  return {
    statusCode: params.statusCode,
    errorCode: params.errorCode,
    message: params.message,
    ...(params.details !== undefined ? { details: params.details } : {}),
    timestamp: new Date().toISOString(),
    path: params.path,
    requestId: params.requestId,
  };
}
