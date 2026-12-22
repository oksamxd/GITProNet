import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../../audit/audit.service';
import { IS_PUBLIC_KEY } from '../../authorization/decorators/auth.decorators';
import { loadApiEnv } from '../../config/env.loader';
import { CryptoTokenService } from '../crypto-token.service';
import { type SessionRequest } from './auth-session.guard';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cryptoTokenService: CryptoTokenService,
    private readonly auditService: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<SessionRequest>();
    if (SAFE_METHODS.has(request.method.toUpperCase())) {
      return true;
    }

    const env = loadApiEnv();
    const allowedOrigins = new Set(
      [...env.CORS_ORIGIN.split(',').map((o) => o.trim()), env.FRONTEND_URL].filter(Boolean),
    );

    const originHeader = request.header('origin');
    if (originHeader && !allowedOrigins.has(originHeader)) {
      await this.auditCsrfFailure(request, 'Origin header not in allowlist');
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'CSRF origin validation failed',
      });
    }

    const csrfToken = request.header('x-csrf-token');
    const expectedHash = request.sessionCsrfTokenHash;

    if (
      !csrfToken ||
      !expectedHash ||
      !this.cryptoTokenService.verifyHashMatch(csrfToken, expectedHash)
    ) {
      await this.auditCsrfFailure(request, 'Missing or invalid x-csrf-token');
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Invalid or missing CSRF token',
      });
    }

    return true;
  }

  private async auditCsrfFailure(request: SessionRequest, reason: string): Promise<void> {
    await this.auditService.recordEvent({
      actorPersonId: request.securityContext?.personId ?? null,
      actorRole: request.securityContext?.roleCodes[0] ?? null,
      action: 'AUTH_CSRF_VALIDATION_FAILED',
      countryId: request.securityContext?.countryId ?? null,
      objectType: 'AuthSession',
      objectId: request.securityContext?.authSessionId ?? 'unknown',
      reason,
      requestId: request.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(request.ip),
    });
  }
}
