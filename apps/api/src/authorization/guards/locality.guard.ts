import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@gitpronet/shared';
import { IS_PUBLIC_KEY, REQUIRE_LOCALITY_PARAM_KEY } from '../decorators/auth.decorators';
import { LocationScopeService } from '../location-scope.service';
import { type AuthenticatedExpressRequest } from './rbac.guard';

@Injectable()
export class LocalityGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly locationScopeService: LocationScopeService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const paramName = this.reflector.getAllAndOverride<string | undefined>(
      REQUIRE_LOCALITY_PARAM_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!paramName) {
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

    const locationId =
      request.params?.[paramName] ??
      request.query?.[paramName] ??
      (typeof request.body?.[paramName] === 'string' ? request.body[paramName] : undefined);

    if (!locationId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
        message: `Required locality identifier '${paramName}' is missing`,
      });
    }

    await this.locationScopeService.assertLocationAuthorized(ctx, locationId, {
      requestId: request.requestId,
    });

    return true;
  }
}
