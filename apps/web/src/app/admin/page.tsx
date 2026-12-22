'use client';

import * as React from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/auth/auth-provider';
import { AdminGuardShell } from '@/components/admin/admin-guard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function AdminWorkspacePage(): React.JSX.Element {
  const { user } = useAuth();
  const perms = user?.permissions ?? [];

  const modules = [
    {
      href: '/admin/registrations',
      title: 'Registration Reviews',
      permission: 'registration:review:read',
      description:
        'Inspect submitted onboarding applications, review uploaded documents, request corrections, approve memberships, or reject.',
    },
    {
      href: '/admin/countries',
      title: 'Country Management',
      permission: 'country:read',
      description:
        'Create and configure countries, currency & language settings, versioned configurations, and policy versions.',
    },
    {
      href: '/admin/locations',
      title: 'Geographic Locations',
      permission: 'location:read',
      description:
        'Build the Country -> State -> District -> Taluk -> Village/Town -> Ward hierarchy and move subtrees safely.',
    },
    {
      href: '/admin/chapters',
      title: 'Chapters & Scopes',
      permission: 'chapter:read',
      description:
        'Organize local chapters and bind multi-location chapter scopes within country boundaries.',
    },
    {
      href: '/admin/coordinators',
      title: 'Coordinator Assignments',
      permission: 'coordinator:read',
      description:
        'Assign, update, transfer, and revoke locality and chapter coordinators with full auditability.',
    },
  ].filter((m) => !user || perms.includes(m.permission));

  return (
    <AdminGuardShell
      title="Administrator Workspace"
      description="Centralized operational control partitioned strictly by server-verified roles, country context, and locality jurisdiction."
    >
      <div className="grid gap-4 md:grid-cols-2">
        {modules.map((mod) => (
          <Card key={mod.href}>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-lg">{mod.title}</CardTitle>
                <Badge variant="outline">Operational</Badge>
              </div>
              <CardDescription>{mod.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link href={mod.href}>Open {mod.title}</Link>
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      {user ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Active Security Context</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 text-xs">
            <Badge variant="secondary">
              Roles: {user.effectiveRoles.map((r) => r.roleCode).join(', ') || 'None'}
            </Badge>
            <Badge variant="outline">Permissions: {user.permissions.length}</Badge>
            <Badge variant="outline">Locality Scope IDs: {user.localityScopeIds.length}</Badge>
          </CardContent>
        </Card>
      ) : null}
    </AdminGuardShell>
  );
}
