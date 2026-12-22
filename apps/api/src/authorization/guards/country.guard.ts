import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../../audit/audit.service';
import { IS_PUBLIC_KEY, REQUIRE_COUNTRY_KEY } from '../decorators/auth.decorators';
import { type AuthenticatedExpressRequest } from './rbac.guard';

@Injectable()
export class CountryGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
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

    const metadata = this.reflector.getAllAndOverride<{ param?: string } | undefined>(
      REQUIRE_COUNTRY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (metadata === undefined) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedExpressRequest>();
    const ctx = request.securityContext;

    if (!ctx) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Authenticated security context is required',
      });
    }

    const isGlobalAdmin = ctx.roleCodes.includes(UserRole.GLOBAL_ADMIN);

    if (!ctx.countryId && !isGlobalAdmin) {
      await this.auditService.recordEvent({
        actorPersonId: ctx.personId,
        actorRole: ctx.roleCodes[0] ?? 'AUTHENTICATED_USER',
        action: 'COUNTRY_CONTEXT_MISSING_DENIED',
        objectType: 'AuthSession',
        objectId: ctx.authSessionId,
        reason: 'Route requires an active authorized country context',
        requestId: request.requestId,
      });
      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: 'An authorized active country context is required',
      });
    }

    const paramName = metadata.param ?? 'countryId';
    const requestedCountryId =
      request.params?.[paramName] ??
      request.query?.[paramName] ??
      (typeof request.body?.[paramName] === 'string' ? request.body[paramName] : undefined);

    if (requestedCountryId && requestedCountryId !== ctx.countryId && !isGlobalAdmin) {
      await this.auditService.recordEvent({
        actorPersonId: ctx.personId,
        actorRole: ctx.roleCodes[0] ?? 'AUTHENTICATED_USER',
        action: 'COUNTRY_CROSS_ACCESS_DENIED',
        countryId: ctx.countryId,
        objectType: 'Country',
        objectId: requestedCountryId,
        reason: 'Cross-country parameter access blocked',
        requestId: request.requestId,
      });
      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: 'Cross-country access is prohibited',
      });
    }

    return true;
  }
}
