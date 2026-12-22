import { SetMetadata } from '@nestjs/common';
import { type UserRole } from '@gitpronet/types';

export const IS_PUBLIC_KEY = 'gitpronet:is_public';
export const ALLOW_AUTHENTICATED_SELF_KEY = 'gitpronet:authenticated_self';
export const ROLES_KEY = 'gitpronet:roles';
export const PERMISSIONS_KEY = 'gitpronet:permissions';
export const REQUIRE_COUNTRY_KEY = 'gitpronet:require_country';
export const REQUIRE_LOCALITY_PARAM_KEY = 'gitpronet:require_locality_param';
export const REQUIRE_SENSITIVE_INCLUSION_KEY = 'gitpronet:require_sensitive_inclusion';

/** Marks a route or controller as intentionally unauthenticated (e.g., health, OIDC login/callback). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Opt-in for self-service session endpoints (`/auth/me`, `/auth/switch-country`, `/auth/logout`)
 * that require an authenticated session even before roles/country membership exist.
 * Protected business routes must NEVER use this; they must declare `@Roles` / `@RequirePermissions`.
 */
export const AuthenticatedSelfService = () => SetMetadata(ALLOW_AUTHENTICATED_SELF_KEY, true);
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
export const RequireCountry = (options?: { param?: string }) =>
  SetMetadata(REQUIRE_COUNTRY_KEY, options ?? {});
export const RequireLocality = (paramName = 'locationId') =>
  SetMetadata(REQUIRE_LOCALITY_PARAM_KEY, paramName);
export const RequireSensitiveInclusion = () => SetMetadata(REQUIRE_SENSITIVE_INCLUSION_KEY, true);
