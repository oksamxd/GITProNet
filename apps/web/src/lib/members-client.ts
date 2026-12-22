import {
  type MemberPhotoPresignResponse,
  type MemberProfilePhotoItem,
  type MemberWorkspaceProfile,
  type RegistrationContactStatusItem,
  type SignedDownloadUrlResponse,
} from '@gitpronet/types';
import { ApiClientError } from './admin-client';
import { API_BASE_URL, getCsrfTokenFromCookie } from './auth-client';

async function memberRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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

export function fetchMyMemberProfile(): Promise<MemberWorkspaceProfile> {
  return memberRequest('/members/me');
}

export function updateMyMemberProfile(body: {
  version: number;
  fullName: string;
  preferredName?: string | null;
  preferredLanguage: string;
  primaryLocationId: string | null;
  pincode: string | null;
  professionalGroup?: 'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT' | null;
  skills: string[];
  experienceYears?: number | null;
  availabilityStatus?: string | null;
}): Promise<MemberWorkspaceProfile> {
  return memberRequest('/members/me/profile', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function setPrimaryMemberContact(contactId: string): Promise<RegistrationContactStatusItem> {
  return memberRequest(`/members/me/contacts/${contactId}/set-primary`, {
    method: 'POST',
  });
}

export function releaseMemberContact(
  contactId: string,
): Promise<{ released: true; contactId: string }> {
  return memberRequest(`/members/me/contacts/${contactId}`, {
    method: 'DELETE',
  });
}

export function initiateMemberPhotoUpload(body: {
  fileName: string;
  declaredMimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
}): Promise<MemberPhotoPresignResponse> {
  return memberRequest('/members/me/photo/presign-upload', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function finalizeMemberPhotoUpload(
  photoId: string,
  sha256: string,
): Promise<MemberProfilePhotoItem> {
  return memberRequest(`/members/me/photo/${photoId}/finalize`, {
    method: 'POST',
    body: JSON.stringify({ sha256 }),
  });
}

export function fetchMemberPhotoDownloadUrl(photoId: string): Promise<SignedDownloadUrlResponse> {
  return memberRequest(`/members/me/photo/${photoId}/download-url`);
}

export function deleteMemberPhoto(photoId: string): Promise<{ deleted: true; photoId: string }> {
  return memberRequest(`/members/me/photo/${photoId}`, {
    method: 'DELETE',
  });
}

export function resolveApiTransferUrl(rawUrl: string): string {
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return rawUrl;
  }
  return `${API_BASE_URL.replace(/\/api\/v1$/, '')}${rawUrl}`;
}
