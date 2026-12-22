'use client';

import * as React from 'react';
import Link from 'next/link';
import { type UserRole } from '@gitpronet/types';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getOidcLoginUrl } from '@/lib/auth-client';

export interface WorkspacePlaceholderProps {
  title: string;
  roleLabel: string;
  phaseLabel: string;
  summary: string;
  plannedCapabilities: readonly string[];
  accessNote: string;
  requiredRoles?: readonly UserRole[];
  workspacePath?: string;
}

export function WorkspacePlaceholder({
  title,
  roleLabel,
  phaseLabel,
  summary,
  plannedCapabilities,
  accessNote,
  requiredRoles,
  workspacePath = '/',
}: WorkspacePlaceholderProps): React.JSX.Element {
  const { loading, user } = useAuth();
  const userRoles = user?.effectiveRoles.map((r) => r.roleCode) ?? [];
  const hasExpectedRole =
    !requiredRoles ||
    requiredRoles.length === 0 ||
    requiredRoles.some((role) => userRoles.includes(role));

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Badge variant="secondary">{roleLabel}</Badge>
            <Badge variant="outline">{phaseLabel}</Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{title}</h1>
        </div>
        <Link
          href="/"
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Back to Public Portal
        </Link>
      </div>

      {!loading && requiredRoles && requiredRoles.length > 0 ? (
        <div className="mb-6">
          {!user ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
              <div>
                <p className="font-semibold">Authentication Required</p>
                <p className="mt-1">
                  Sign in with your OpenID Connect identity to access this workspace. All access is
                  enforced by backend session and RBAC guards.
                </p>
              </div>
              <Button asChild size="sm">
                <a href={getOidcLoginUrl(workspacePath)}>Sign in with OIDC</a>
              </Button>
            </div>
          ) : user.onboardingPending ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">Onboarding Pending</p>
              <p className="mt-1">
                Your OIDC identity is authenticated (Person ID: <code>{user.personId}</code>), but
                no membership or role assignments exist yet. Resumable registration activates in
                Phase 5.
              </p>
            </div>
          ) : !hasExpectedRole ? (
            <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <p className="font-semibold">Role Authorization Notice</p>
              <p className="mt-1">
                Your current active country roles ({userRoles.join(', ') || 'none'}) do not match
                this workspace&apos;s target roles ({requiredRoles.join(', ')}). Backend API
                endpoints enforce this boundary with HTTP 403.
              </p>
            </div>
          ) : (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
              <p className="font-semibold">Authenticated Security Context Active</p>
              <p className="mt-1">
                Person <code>{user.personId}</code> · Country:{' '}
                <strong>{user.activeCountry?.code ?? 'Unselected'}</strong> · Effective Roles:{' '}
                <code>{userRoles.join(', ')}</code> · Locality Scope Count:{' '}
                <code>{user.localityScopeIds.length}</code>
              </p>
            </div>
          )}
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Workspace Shell Status</CardTitle>
            <CardDescription>{summary}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">Phase 3 Scope Notice</p>
              <p className="mt-1">
                Authentication, session management, country selection, and RBAC/locality
                authorization are active at the API layer. Business workflows for this workspace are
                scheduled for {phaseLabel}. No synthetic counts or mock records are displayed.
              </p>
            </div>

            <div>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Planned Functional Scope
              </h2>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-foreground">
                {plannedCapabilities.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Access &amp; Isolation</CardTitle>
            <CardDescription>Server-enforced RBAC &amp; PostgreSQL RLS</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>{accessNote}</p>
            <p className="border-t pt-3 text-xs">
              Frontend navigation is for UX convenience only; all authorization decisions and
              PostgreSQL RLS variables are derived strictly on the backend from database records.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
