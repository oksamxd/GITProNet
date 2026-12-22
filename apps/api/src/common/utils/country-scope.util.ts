import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { type RequestSecurityContext } from '../context/security-context';

export function isGlobalAdmin(ctx: RequestSecurityContext): boolean {
  return ctx.roleCodes.includes(UserRole.GLOBAL_ADMIN);
}

/**
 * Resolves the authoritative countryId for country-scoped write/query operations.
 * Non-GLOBAL_ADMIN users can NEVER target a country outside their server-verified session country.
 */
export function resolveAuthoritativeCountryId(
  ctx: RequestSecurityContext,
  requestedCountryId?: string | null,
): string {
  const global = isGlobalAdmin(ctx);

  if (requestedCountryId) {
    if (!global && requestedCountryId !== ctx.countryId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: 'Cross-country operation is prohibited',
      });
    }
    return requestedCountryId;
  }

  if (!ctx.countryId) {
    throw new ForbiddenException({
      errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
      message: 'An authorized active country context is required',
    });
  }

  return ctx.countryId;
}

/**
 * Verifies that an existing entity belonging to `entityCountryId` is accessible
 * under the caller's server-derived security context.
 */
export function assertEntityCountryAccess(
  ctx: RequestSecurityContext,
  entityCountryId: string,
): void {
  if (isGlobalAdmin(ctx)) {
    return;
  }
  if (!ctx.countryId || entityCountryId !== ctx.countryId) {
    throw new ForbiddenException({
      errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
      message: 'Access to resources outside your active country is prohibited',
    });
  }
}

export function buildPaginationMeta(total: number, page: number, limit: number) {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
