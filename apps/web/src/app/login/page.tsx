'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getOidcLoginUrl, sanitizeReturnTo } from '@/lib/auth-client';

function LoginCardContent(): React.JSX.Element {
  const searchParams = useSearchParams();
  const { loading, user, error: sessionError, logout } = useAuth();
  const callbackError = searchParams.get('error');
  const returnTo = sanitizeReturnTo(searchParams.get('returnTo'));
  const loginHref = getOidcLoginUrl(returnTo);

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-12 sm:px-6">
      <Card>
        <CardHeader>
          <div className="mb-2 flex items-center gap-2">
            <Badge variant="outline">OpenID Connect</Badge>
            <Badge variant="secondary">PKCE · HTTP-Only Session</Badge>
          </div>
          <CardTitle>Sign in to GITProNet</CardTitle>
          <CardDescription>
            Authentication uses a standards-compliant OpenID Connect Authorization Code Flow with
            PKCE (S256) and revocable server-side sessions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {callbackError ? (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900"
            >
              Authentication failed: <strong>{callbackError}</strong>. Please try signing in again.
            </div>
          ) : null}

          {sessionError ? (
            <div
              role="alert"
              className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
            >
              Session check notice: {sessionError}
            </div>
          ) : null}

          {loading ? (
            <p className="text-sm text-muted-foreground">Checking existing session...</p>
          ) : user ? (
            <div className="space-y-3 rounded-md border bg-muted/40 p-4 text-sm">
              <p className="font-semibold text-foreground">
                Signed in as {user.preferredName || user.legalName || user.personId}
              </p>
              <p className="text-xs text-muted-foreground">
                Active Country: <strong>{user.activeCountry?.name ?? 'None selected'}</strong>
              </p>
              <p className="text-xs text-muted-foreground">
                Roles:{' '}
                <code>
                  {user.effectiveRoles.map((r) => r.roleCode).join(', ') ||
                    (user.onboardingPending ? 'ONBOARDING_PENDING' : 'NONE')}
                </code>
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                <Button asChild size="sm">
                  <Link href={returnTo}>Continue</Link>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => void logout()}>
                  Sign Out
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <Button asChild className="w-full" size="lg">
                <a href={loginHref}>Continue with OpenID Connect</a>
              </Button>
              <p className="text-xs text-muted-foreground">
                You will be redirected to your configured OIDC identity provider (Keycloak in local
                development) and returned with an HTTP-only session cookie.
              </p>
            </div>
          )}

          <p className="pt-2 text-center text-xs text-muted-foreground">
            New to GITProNet?{' '}
            <Link href="/register" className="font-medium text-primary hover:underline">
              View Registration Flow
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function LoginPage(): React.JSX.Element {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-md px-4 py-12 text-sm text-muted-foreground">
          Loading sign-in page...
        </div>
      }
    >
      <LoginCardContent />
    </React.Suspense>
  );
}
