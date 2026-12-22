import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type UserRole } from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../../audit/audit.service';
import { type RequestSecurityContext } from '../../common/context/security-context';
import {
  ALLOW_AUTHENTICATED_SELF_KEY,
  IS_PUBLIC_KEY,
  PERMISSIONS_KEY,
  REQUIRE_SENSITIVE_INCLUSION_KEY,
  ROLES_KEY,
} from '../decorators/auth.decorators';

export interface AuthenticatedExpressRequest {
  securityContext?: RequestSecurityContext;
  requestId?: string;
  params?: Record<string, string | undefined>;
  query?: Record<string, string | undefined>;
  body?: Record<string, unknown>;
}

@Injectable()
export class RbacGuard implements CanActivate {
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

    const requiredRoles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPermissions = this.reflector.getAllAndOverride<string[] | undefined>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    const requireSensitiveInclusion = this.reflector.getAllAndOverride<boolean | undefined>(
      REQUIRE_SENSITIVE_INCLUSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    const allowAuthenticatedSelf = this.reflector.getAllAndOverride<boolean | undefined>(
      ALLOW_AUTHENTICATED_SELF_KEY,
      [context.getHandler(), context.getClass()],
    );

    const request = context.switchToHttp().getRequest<AuthenticatedExpressRequest>();
    const ctx = request.securityContext;

    if (!ctx) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Authenticated security context is required',
      });
    }

    const hasExplicitAuthzMetadata =
      Boolean(allowAuthenticatedSelf) ||
      Boolean(requiredRoles && requiredRoles.length > 0) ||
      Boolean(requiredPermissions && requiredPermissions.length > 0) ||
      Boolean(requireSensitiveInclusion);

    // Default-deny: any non-@Public() route must explicitly declare either
    // @AuthenticatedSelfService() or @Roles/@RequirePermissions/@RequireSensitiveInclusion.
    if (!hasExplicitAuthzMetadata) {
      await this.auditDenial(ctx, request.requestId, 'RBAC_MISSING_AUTHZ_METADATA_DENIED', {
        reason:
          'Protected endpoint missing role, permission, or self-service authorization metadata',
      });
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Protected endpoint requires explicit authorization policy (default-deny)',
      });
    }
    if (requiredRoles && requiredRoles.length > 0) {
      const hasRole = requiredRoles.some((role) => ctx.roleCodes.includes(role));
      if (!hasRole) {
        await this.auditDenial(ctx, request.requestId, 'RBAC_ROLE_DENIED', {
          requiredRoles,
          actualRoles: ctx.roleCodes,
        });
        throw new ForbiddenException({
          errorCode: ErrorCode.FORBIDDEN,
          message: 'You do not hold a required role for this resource',
        });
      }
    }

    if (requiredPermissions && requiredPermissions.length > 0) {
      const missing = requiredPermissions.filter((perm) => !ctx.permissions.includes(perm));
      if (missing.length > 0) {
        await this.auditDenial(ctx, request.requestId, 'RBAC_PERMISSION_DENIED', {
          requiredPermissions,
          missingPermissions: missing,
        });
        throw new ForbiddenException({
          errorCode: ErrorCode.FORBIDDEN,
          message: 'You lack required permissions for this operation',
        });
      }
    }

    if (requireSensitiveInclusion) {
      if (!ctx.allowSensitiveInclusion || !ctx.permissions.includes('inclusion:read_restricted')) {
        await this.auditDenial(ctx, request.requestId, 'INCLUSION_SENSITIVE_ACCESS_DENIED', {
          allowSensitiveInclusion: ctx.allowSensitiveInclusion,
        });
        throw new ForbiddenException({
          errorCode: ErrorCode.FORBIDDEN,
          message: 'Explicit restricted inclusion authorization is required',
        });
      }
    }

    return true;
  }

  private async auditDenial(
    ctx: RequestSecurityContext,
    requestId: string | undefined,
    action: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await this.auditService.recordEvent({
      actorPersonId: ctx.personId,
      actorRole: ctx.roleCodes[0] ?? 'AUTHENTICATED_USER',
      action,
      countryId: ctx.countryId,
      objectType: 'Authorization',
      objectId: ctx.authSessionId,
      reason: 'Authorization guard denied access',
      requestId,
      afterState: details,
    });
  }
}
