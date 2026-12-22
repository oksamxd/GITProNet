import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { type Response } from 'express';
import {
  ErrorCode,
  type StructuredLogger,
  createApiErrorPayload,
  safeErrorMessage,
} from '@gitpronet/shared';
import { type RequestWithId } from '../middleware/request-logging.middleware';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: StructuredLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithId>();
    const requestId = request.requestId ?? 'unknown';
    const path = request.originalUrl || request.url || '/';

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let errorCode: string = ErrorCode.INTERNAL_ERROR;
    let message = 'An unexpected internal error occurred';
    let details: Record<string, unknown> | string[] | undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      errorCode = this.mapStatusToErrorCode(statusCode);

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const body = exceptionResponse as Record<string, unknown>;
        if (typeof body.errorCode === 'string') {
          errorCode = body.errorCode;
        }
        if (Array.isArray(body.message)) {
          message = 'Request validation failed';
          errorCode = ErrorCode.VALIDATION_FAILED;
          details = body.message.map(String);
        } else if (typeof body.message === 'string') {
          message = body.message;
        }
        if (
          typeof body.details === 'object' &&
          body.details !== null &&
          !Array.isArray(body.details)
        ) {
          details = body.details as Record<string, unknown>;
        }
      }
    }

    const logMetadata: Record<string, unknown> = {
      requestId,
      path,
      statusCode,
      errorCode,
      error: safeErrorMessage(exception),
    };

    if (statusCode >= 500) {
      this.logger.error(message, logMetadata, 'ExceptionsFilter');
    } else {
      this.logger.warn(message, logMetadata, 'ExceptionsFilter');
    }

    const payload = createApiErrorPayload({
      statusCode,
      errorCode,
      message,
      path,
      requestId,
      details,
    });

    response.status(statusCode).json(payload);
  }

  private mapStatusToErrorCode(statusCode: number): ErrorCode {
    switch (statusCode) {
      case HttpStatus.BAD_REQUEST:
        return ErrorCode.BAD_REQUEST;
      case HttpStatus.UNAUTHORIZED:
        return ErrorCode.UNAUTHORIZED;
      case HttpStatus.FORBIDDEN:
        return ErrorCode.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ErrorCode.NOT_FOUND;
      case HttpStatus.CONFLICT:
        return ErrorCode.CONFLICT;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ErrorCode.TOO_MANY_REQUESTS;
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ErrorCode.SERVICE_UNAVAILABLE;
      default:
        return ErrorCode.INTERNAL_ERROR;
    }
  }
}
