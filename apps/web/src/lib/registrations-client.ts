import {
  type PaginatedResult,
  type PresignedUploadResponse,
  type RegistrationApplicationItem,
  type RegistrationContactChallengeResponse,
  type RegistrationContactStatusItem,
  type RegistrationCountryEligibilityOption,
  type RegistrationDocumentItem,
  type SignedDownloadUrlResponse,
} from '@gitpronet/types';
import { ApiClientError } from './admin-client';
import { API_BASE_URL, getCsrfTokenFromCookie } from './auth-client';

async function regRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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

export interface RegistrationLocationOption {
  id: string;
  parentId: string | null;
  level: string;
  code: string;
  name: string;
}

export interface RegistrationInclusionOption {
  id: string;
  categoryType: string;
  code: string;
  label: string;
  parentCategoryCode: string | null;
}

export function fetchRegistrationCountries(): Promise<RegistrationCountryEligibilityOption[]> {
  return regRequest('/registrations/countries');
}

export function fetchRegistrationLocations(
  countryId: string,
): Promise<RegistrationLocationOption[]> {
  return regRequest(`/registrations/countries/${countryId}/locations`);
}

export function fetchRegistrationInclusionCategories(
  countryId: string,
): Promise<RegistrationInclusionOption[]> {
  return regRequest(`/registrations/countries/${countryId}/inclusion-categories`);
}

export function fetchMyRegistrations(): Promise<RegistrationApplicationItem[]> {
  return regRequest('/registrations/me');
}

export function fetchMyRegistration(applicationId: string): Promise<RegistrationApplicationItem> {
  return regRequest(`/registrations/${applicationId}`);
}

export function createRegistrationDraft(body: {
  countryId: string;
  membershipType: 'PROFESSIONAL' | 'STUDENT';
  preferredLanguage?: string;
}): Promise<RegistrationApplicationItem> {
  return regRequest('/registrations/drafts', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateRegistrationDraft(
  applicationId: string,
  body: Record<string, unknown>,
): Promise<RegistrationApplicationItem> {
  return regRequest(`/registrations/${applicationId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function fetchMyContacts(): Promise<RegistrationContactStatusItem[]> {
  return regRequest('/registrations/contacts');
}

export function requestContactOtp(body: {
  contactType: 'EMAIL' | 'PHONE';
  value: string;
}): Promise<RegistrationContactChallengeResponse> {
  return regRequest('/registrations/contacts/request-otp', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function verifyContactOtp(body: {
  challengeId: string;
  otpCode: string;
}): Promise<RegistrationContactStatusItem> {
  return regRequest('/registrations/contacts/verify-otp', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function recordRegistrationConsents(
  applicationId: string,
  body: {
    version: number;
    acceptances: Array<{
      consentScope:
        | 'MEMBERSHIP_TERMS'
        | 'PRIVACY_POLICY'
        | 'INCLUSION_REPORTING'
        | 'EMAIL_CAMPAIGN'
        | 'SMS_CAMPAIGN'
        | 'IN_APP_CAMPAIGN';
      membershipTermsId?: string | null;
      granted: boolean;
    }>;
  },
): Promise<RegistrationApplicationItem> {
  return regRequest(`/registrations/${applicationId}/consents`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function initiateRegistrationDocumentUpload(
  applicationId: string,
  body: {
    version: number;
    documentType: string;
    fileName: string;
    declaredMimeType: string;
    sizeBytes: number;
    replaceDocumentId?: string;
  },
): Promise<PresignedUploadResponse> {
  return regRequest(`/registrations/${applicationId}/documents/presign-upload`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function computeSha256Hex(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function uploadToSignedUrl(
  uploadUrl: string,
  file: File,
  requiredHeaders: Record<string, string>,
): Promise<void> {
  const resolvedUrl = uploadUrl.startsWith('http')
    ? uploadUrl
    : `${API_BASE_URL.replace(/\/api\/v1$/, '')}${uploadUrl}`;

  const response = await fetch(resolvedUrl, {
    method: 'PUT',
    headers: {
      ...requiredHeaders,
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new ApiClientError(
      body.message ?? `Document upload failed with HTTP ${response.status}`,
      response.status,
    );
  }
}

export function finalizeRegistrationDocumentUpload(
  applicationId: string,
  documentId: string,
  sha256: string,
): Promise<RegistrationDocumentItem> {
  return regRequest(`/registrations/${applicationId}/documents/${documentId}/finalize`, {
    method: 'POST',
    body: JSON.stringify({ sha256 }),
  });
}

export function fetchRegistrationDocumentDownloadUrl(
  applicationId: string,
  documentId: string,
): Promise<SignedDownloadUrlResponse> {
  return regRequest(`/registrations/${applicationId}/documents/${documentId}/download-url`);
}

export function deleteRegistrationDocument(
  applicationId: string,
  documentId: string,
): Promise<{ deleted: true; documentId: string }> {
  return regRequest(`/registrations/${applicationId}/documents/${documentId}`, {
    method: 'DELETE',
  });
}

export function submitRegistrationApplication(
  applicationId: string,
  body: { version: number; idempotencyKey: string },
): Promise<RegistrationApplicationItem> {
  return regRequest(`/registrations/${applicationId}/submit`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function withdrawRegistrationApplication(
  applicationId: string,
  body: { version: number; reason: string },
): Promise<RegistrationApplicationItem> {
  return regRequest(`/registrations/${applicationId}/withdraw`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// ---------------- Admin Review Endpoints ----------------

export function fetchAdminRegistrations(params: {
  countryId?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<RegistrationApplicationItem>> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  }
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  return regRequest(`/admin/registrations${qs}`);
}

export function fetchAdminRegistration(
  applicationId: string,
): Promise<RegistrationApplicationItem> {
  return regRequest(`/admin/registrations/${applicationId}`);
}

export function fetchAdminRegistrationDocumentDownloadUrl(
  applicationId: string,
  documentId: string,
): Promise<SignedDownloadUrlResponse> {
  return regRequest(`/admin/registrations/${applicationId}/documents/${documentId}/download-url`);
}

export function startAdminRegistrationReview(
  applicationId: string,
): Promise<RegistrationApplicationItem> {
  return regRequest(`/admin/registrations/${applicationId}/start-review`, {
    method: 'POST',
  });
}

export function requestAdminRegistrationCorrection(
  applicationId: string,
  body: { notes: string; correctionFields: string[] },
): Promise<RegistrationApplicationItem> {
  return regRequest(`/admin/registrations/${applicationId}/request-correction`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function approveAdminRegistration(
  applicationId: string,
  body: { notes?: string },
): Promise<RegistrationApplicationItem> {
  return regRequest(`/admin/registrations/${applicationId}/approve`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function rejectAdminRegistration(
  applicationId: string,
  body: { notes: string },
): Promise<RegistrationApplicationItem> {
  return regRequest(`/admin/registrations/${applicationId}/reject`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
