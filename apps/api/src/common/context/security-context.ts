import { AsyncLocalStorage } from 'async_hooks';
import {
  type CountryContextSummary,
  type EffectiveRoleSummary,
  type UserRole,
} from '@gitpronet/types';

export interface DatabaseSecurityContext {
  countryId: string | null;
  personId?: string | null;
  role: string;
  allowSensitiveInclusion: boolean;
  allowSystemAuditWrite?: boolean;
}

export interface RequestSecurityContext {
  personId: string;
  authIdentityId: string;
  issuer: string;
  authSessionId: string;
  legalName: string | null;
  preferredName: string | null;
  onboardingPending: boolean;
  countryId: string | null;
  activeCountry: CountryContextSummary | null;
  authorizedCountries: CountryContextSummary[];
  effectiveRoles: EffectiveRoleSummary[];
  roleCodes: UserRole[];
  permissions: string[];
  localityScopeIds: string[];
  allowSensitiveInclusion: boolean;
  sessionExpiresAt: Date;
}

const contextStorage = new AsyncLocalStorage<RequestSecurityContext>();

export const SecurityContextStore = {
  run<T>(context: RequestSecurityContext, fn: () => T): T {
    return contextStorage.run(context, fn);
  },

  enterWith(context: RequestSecurityContext): void {
    contextStorage.enterWith(context);
  },

  get(): RequestSecurityContext | undefined {
    return contextStorage.getStore();
  },

  require(): RequestSecurityContext {
    const ctx = contextStorage.getStore();
    if (!ctx) {
      throw new Error('Request security context is missing');
    }
    return ctx;
  },
};

export function deriveDatabaseContext(
  ctx: RequestSecurityContext,
  options?: { allowSystemAuditWrite?: boolean },
): DatabaseSecurityContext {
  const isGlobalAdmin = ctx.roleCodes.includes('GLOBAL_ADMIN' as UserRole);
  const primaryRole = isGlobalAdmin ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'AUTHENTICATED_USER');

  return {
    countryId: ctx.countryId,
    personId: ctx.personId,
    role: primaryRole,
    allowSensitiveInclusion: ctx.allowSensitiveInclusion,
    allowSystemAuditWrite: options?.allowSystemAuditWrite ?? false,
  };
}
