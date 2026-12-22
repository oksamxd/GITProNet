import {
  type ChapterItem,
  type ChapterScopeItem,
  type CoordinatorAssignmentItem,
  type CoordinatorPersonSummary,
  type CountryConfigurationResponse,
  type CountryPolicyVersionItem,
  type CountrySummaryItem,
  type LocationItem,
  type LocationTreeNode,
  type PaginatedResult,
} from '@gitpronet/types';
import { API_BASE_URL, getCsrfTokenFromCookie } from './auth-client';

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const csrfToken = isMutating ? getCsrfTokenFromCookie() : null;

  const headers: Record<string, string> = {
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    method,
    credentials: 'include',
    cache: 'no-store',
    headers,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    message?: string;
    details?: unknown;
  };

  if (!response.ok) {
    throw new ApiClientError(
      payload.message ?? `Request failed with HTTP ${response.status}`,
      response.status,
      payload.details,
    );
  }

  return payload as T;
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

// ---------------- Countries ----------------

export function fetchCountries(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
}): Promise<PaginatedResult<CountrySummaryItem>> {
  return apiRequest(`/countries${buildQuery(params)}`);
}

export function fetchCountry(countryId: string): Promise<CountrySummaryItem> {
  return apiRequest(`/countries/${countryId}`);
}

export function createCountry(body: {
  code: string;
  name: string;
  currencyCode: string;
  timezone: string;
  supportedLanguages: string[];
  status?: 'PLANNED' | 'ACTIVE' | 'INACTIVE';
  primaryHostname?: string;
}): Promise<CountrySummaryItem> {
  return apiRequest('/countries', { method: 'POST', body: JSON.stringify(body) });
}

export function updateCountry(
  countryId: string,
  body: {
    name?: string;
    currencyCode?: string;
    timezone?: string;
    supportedLanguages?: string[];
  },
): Promise<CountrySummaryItem> {
  return apiRequest(`/countries/${countryId}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function activateCountry(countryId: string): Promise<CountrySummaryItem> {
  return apiRequest(`/countries/${countryId}/activate`, { method: 'POST' });
}

export function deactivateCountry(countryId: string): Promise<CountrySummaryItem> {
  return apiRequest(`/countries/${countryId}/deactivate`, { method: 'POST' });
}

export function fetchCountryConfiguration(
  countryId: string,
): Promise<CountryConfigurationResponse> {
  return apiRequest(`/countries/${countryId}/configuration`);
}

export function updateCountryConfiguration(
  countryId: string,
  body: {
    membershipConfig: Record<string, unknown>;
    campaignConfig: Record<string, unknown>;
    domains?: Array<{ hostname: string; isPrimary: boolean; isActive: boolean }>;
  },
): Promise<CountryConfigurationResponse> {
  return apiRequest(`/countries/${countryId}/configuration`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function fetchCountryPolicies(countryId: string): Promise<CountryPolicyVersionItem[]> {
  return apiRequest(`/countries/${countryId}/policies`);
}

export function createCountryPolicy(
  countryId: string,
  body: {
    code: string;
    title: string;
    contentHash: string;
    status: 'DRAFT' | 'ACTIVE' | 'SUPERSEDED';
  },
): Promise<CountryPolicyVersionItem> {
  return apiRequest(`/countries/${countryId}/policies`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// ---------------- Locations ----------------

export function fetchLocations(params: {
  countryId?: string;
  search?: string;
  level?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<LocationItem>> {
  return apiRequest(`/locations${buildQuery(params)}`);
}

export function fetchLocationTree(countryId: string): Promise<LocationTreeNode[]> {
  return apiRequest(`/countries/${countryId}/locations/tree`);
}

export function fetchLocation(locationId: string): Promise<LocationItem> {
  return apiRequest(`/locations/${locationId}`);
}

export function fetchLocationDescendants(locationId: string): Promise<LocationItem[]> {
  return apiRequest(`/locations/${locationId}/descendants`);
}

export function createLocation(body: {
  countryId?: string;
  parentId?: string | null;
  level: string;
  code: string;
  name: string;
  isActive?: boolean;
}): Promise<LocationItem> {
  return apiRequest('/locations', { method: 'POST', body: JSON.stringify(body) });
}

export function updateLocation(
  locationId: string,
  body: {
    code?: string;
    name?: string;
    level?: string;
    isActive?: boolean;
  },
): Promise<LocationItem> {
  return apiRequest(`/locations/${locationId}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function moveLocation(
  locationId: string,
  newParentId: string | null,
): Promise<LocationItem> {
  return apiRequest(`/locations/${locationId}/move`, {
    method: 'POST',
    body: JSON.stringify({ newParentId }),
  });
}

// ---------------- Chapters ----------------

export function fetchChapters(params: {
  countryId?: string;
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<ChapterItem>> {
  return apiRequest(`/chapters${buildQuery(params)}`);
}

export function fetchChapter(chapterId: string): Promise<ChapterItem> {
  return apiRequest(`/chapters/${chapterId}`);
}

export function createChapter(body: {
  countryId?: string;
  code: string;
  name: string;
  status?: 'ACTIVE' | 'INACTIVE';
  locationIds?: string[];
}): Promise<ChapterItem> {
  return apiRequest('/chapters', { method: 'POST', body: JSON.stringify(body) });
}

export function updateChapter(
  chapterId: string,
  body: {
    code?: string;
    name?: string;
    status?: 'ACTIVE' | 'INACTIVE';
  },
): Promise<ChapterItem> {
  return apiRequest(`/chapters/${chapterId}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function setChapterScopes(
  chapterId: string,
  locationIds: string[],
): Promise<ChapterScopeItem[]> {
  return apiRequest(`/chapters/${chapterId}/scopes`, {
    method: 'PUT',
    body: JSON.stringify({ locationIds }),
  });
}

// ---------------- Coordinator Assignments ----------------

export function fetchCoordinatorAssignments(params: {
  countryId?: string;
  personId?: string;
  locationId?: string;
  chapterId?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<CoordinatorAssignmentItem>> {
  return apiRequest(`/coordinator-assignments${buildQuery(params)}`);
}

export function fetchCoordinatorCandidates(search?: string): Promise<CoordinatorPersonSummary[]> {
  return apiRequest(`/coordinator-assignments/candidates${buildQuery({ search })}`);
}

export function createCoordinatorAssignment(body: {
  countryId?: string;
  personId: string;
  chapterId?: string | null;
  locationId?: string | null;
  reason: string;
  startDate?: string;
  endDate?: string | null;
}): Promise<CoordinatorAssignmentItem> {
  return apiRequest('/coordinator-assignments', { method: 'POST', body: JSON.stringify(body) });
}

export function updateCoordinatorAssignment(
  assignmentId: string,
  body: {
    chapterId?: string | null;
    locationId?: string | null;
    status?: 'ACTIVE' | 'ENDED' | 'SUSPENDED' | 'TRANSFERRED';
    reason?: string;
    endDate?: string | null;
  },
): Promise<CoordinatorAssignmentItem> {
  return apiRequest(`/coordinator-assignments/${assignmentId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function revokeCoordinatorAssignment(
  assignmentId: string,
  body: {
    status: 'ENDED' | 'SUSPENDED' | 'TRANSFERRED';
    reason: string;
    handoverToAssignmentId?: string | null;
  },
): Promise<CoordinatorAssignmentItem> {
  return apiRequest(`/coordinator-assignments/${assignmentId}/revoke`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
