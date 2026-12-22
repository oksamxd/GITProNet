import { type UserRole } from './domain';

export interface CountryContextSummary {
  id: string;
  code: string;
  name: string;
  currencyCode: string;
  roles: UserRole[];
}

export interface EffectiveRoleSummary {
  id: string;
  roleCode: UserRole;
  countryId: string | null;
  locationId: string | null;
  chapterId: string | null;
  startDate: string;
  endDate: string | null;
}

export interface AuthenticatedUserResponse {
  authenticated: true;
  personId: string;
  authIdentityId: string;
  issuer: string;
  legalName: string | null;
  preferredName: string | null;
  onboardingPending: boolean;
  activeCountry: CountryContextSummary | null;
  authorizedCountries: CountryContextSummary[];
  effectiveRoles: EffectiveRoleSummary[];
  permissions: string[];
  localityScopeIds: string[];
  allowSensitiveInclusion: boolean;
  sessionExpiresAt: string;
}

export interface SwitchCountryResponse {
  activeCountry: CountryContextSummary;
  effectiveRoles: EffectiveRoleSummary[];
  permissions: string[];
  localityScopeIds: string[];
}

export interface LogoutResponse {
  loggedOut: boolean;
  endSessionUrl: string | null;
}
