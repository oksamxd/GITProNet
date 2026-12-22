import { ErrorCode, createApiErrorPayload } from '../errors';
import { StructuredLogger } from '../logger';
import { safeErrorMessage } from '../utils';

describe('Shared utilities and logger', () => {
  it('formats structured log entries with metadata and requestId while redacting secrets', () => {
    const logger = new StructuredLogger('test-service', 'info');
    const entry = logger.formatEntry('info', 'Auth check', {
      requestId: 'req-123',
      latencyMs: 4.2,
      authorization: 'Bearer secret',
      cookie: 'gitpronet_session=abc',
      idToken: 'eyJ...',
      codeVerifier: 'verifier-secret',
      nested: { clientSecret: 'shhh', safeField: 'ok' },
    });

    expect(entry.service).toBe('test-service');
    expect(entry.level).toBe('info');
    expect(entry.requestId).toBe('req-123');
    expect(entry.metadata).toEqual({
      requestId: 'req-123',
      latencyMs: 4.2,
      authorization: '[REDACTED]',
      cookie: '[REDACTED]',
      idToken: '[REDACTED]',
      codeVerifier: '[REDACTED]',
      nested: { clientSecret: '[REDACTED]', safeField: 'ok' },
    });
  });

  it('creates standardized API error payloads', () => {
    const payload = createApiErrorPayload({
      statusCode: 400,
      errorCode: ErrorCode.VALIDATION_FAILED,
      message: 'Validation failed',
      path: '/api/v1/health',
      requestId: 'req-456',
      details: ['field is required'],
    });

    expect(payload.statusCode).toBe(400);
    expect(payload.errorCode).toBe(ErrorCode.VALIDATION_FAILED);
    expect(payload.details).toEqual(['field is required']);
    expect(payload.requestId).toBe('req-456');
  });

  it('safely extracts error messages', () => {
    expect(safeErrorMessage(new Error('boom'))).toBe('boom');
    expect(safeErrorMessage('raw')).toBe('raw');
    expect(safeErrorMessage({ foo: 1 })).toBe('Unknown error');
  });
});
