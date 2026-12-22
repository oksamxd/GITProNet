import {
  type AuthenticatedUserResponse,
  type LogoutResponse,
  type SwitchCountryResponse,
} from '@gitpronet/types';
import { sanitizeInternalReturnPath } from '@gitpronet/validation';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api/v1';

const CSRF_COOKIE_NAME = 'gitpronet_csrf';

export function getCsrfTokenFromCookie(): string | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const cookies = document.cookie.split(';');
  for (const raw of cookies) {
    const trimmed = raw.trim();
    if (trimmed.startsWith(`${CSRF_COOKIE_NAME}=`)) {
      return decodeURIComponent(trimmed.slice(CSRF_COOKIE_NAME.length + 1));
    }
  }
  return null;
}

export function sanitizeReturnTo(path: string | null | undefined): string {
  return sanitizeInternalReturnPath(path, '/');
}

export function getOidcLoginUrl(returnTo = '/'): string {
  const safePath = sanitizeReturnTo(returnTo);
  return `${API_BASE_URL}/auth/login?returnTo=${encodeURIComponent(safePath)}`;
}

export async function fetchCurrentSession(): Promise<AuthenticatedUserResponse | null> {
  const response = await fetch(`${API_BASE_URL}/auth/me`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });

  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message ?? `Failed to retrieve session (HTTP ${response.status})`);
  }

  return (await response.json()) as AuthenticatedUserResponse;
}

export async function switchActiveCountry(countryId: string): Promise<SwitchCountryResponse> {
  const csrfToken = getCsrfTokenFromCookie();
  const response = await fetch(`${API_BASE_URL}/auth/switch-country`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
    },
    body: JSON.stringify({ countryId }),
  });

  const body = (await response.json().catch(() => ({}))) as SwitchCountryResponse & {
    message?: string;
  };
  if (!response.ok) {
    throw new Error(body.message ?? `Country switch failed (HTTP ${response.status})`);
  }

  return body;
}

export async function logoutSession(): Promise<LogoutResponse> {
  const csrfToken = getCsrfTokenFromCookie();
  const response = await fetch(`${API_BASE_URL}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
    },
  });

  const body = (await response.json().catch(() => ({}))) as LogoutResponse & {
    message?: string;
  };
  if (!response.ok) {
    throw new Error(body.message ?? `Logout failed (HTTP ${response.status})`);
  }

  return body;
}
