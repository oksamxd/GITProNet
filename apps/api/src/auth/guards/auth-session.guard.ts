import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type Request } from 'express';
import { AuditService } from '../../audit/audit.service';
import { IS_PUBLIC_KEY } from '../../authorization/decorators/auth.decorators';
import { type RequestSecurityContext } from '../../common/context/security-context';
import { loadApiEnv } from '../../config/env.loader';
import { CryptoTokenService } from '../crypto-token.service';
import { SessionService } from '../session.service';

export interface SessionRequest extends Request {
  requestId?: string;
  securityContext?: RequestSecurityContext;
  sessionCsrfTokenHash?: string;
}

@Injectable()
export class AuthSessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessionService: SessionService,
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
    // Prevent duplicate database/session work if a route also declares @UseGuards(AuthSessionGuard)
    if (request.securityContext && request.sessionCsrfTokenHash) {
      return true;
    }
    const env = loadApiEnv();
    const rawToken =
      typeof request.cookies?.[env.COOKIE_NAME] === 'string'
        ? request.cookies[env.COOKIE_NAME]
        : '';

    try {
      const validated = await this.sessionService.validateSessionAndBuildContext(rawToken, {
        requestId: request.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(request.ip) ?? undefined,
      });

      request.securityContext = validated.securityContext;
      request.sessionCsrfTokenHash = validated.csrfTokenHash;
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        await this.auditService.recordEvent({
          action: 'AUTH_SESSION_REJECTED',
          objectType: 'AuthSession',
          objectId: 'unknown',
          reason: error.message,
          requestId: request.requestId,
          ipHash: this.cryptoTokenService.hashTelemetry(request.ip),
        });
      }
      throw error;
    }
  }
}
