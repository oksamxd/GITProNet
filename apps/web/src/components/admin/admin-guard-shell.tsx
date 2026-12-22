'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getOidcLoginUrl } from '@/lib/auth-client';

interface AdminNavItem {
  href: string;
  label: string;
  permission?: string;
}

const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/registrations', label: 'Registrations', permission: 'registration:review:read' },
  { href: '/admin/countries', label: 'Countries', permission: 'country:read' },
  { href: '/admin/locations', label: 'Locations', permission: 'location:read' },
  { href: '/admin/chapters', label: 'Chapters', permission: 'chapter:read' },
  { href: '/admin/coordinators', label: 'Coordinators', permission: 'coordinator:read' },
];

export function AdminGuardShell({
  title,
  description,
  requiredPermission,
  children,
}: {
  title: string;
  description: string;
  requiredPermission?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const pathname = usePathname();
  const { loading, user } = useAuth();

  const permissions = user?.permissions ?? [];
  const hasPermission = !requiredPermission || permissions.includes(requiredPermission);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">Phase 4 Administration</Badge>
            {user?.activeCountry ? (
              <Badge variant="secondary">
                {user.activeCountry.code} · {user.activeCountry.name}
              </Badge>
            ) : null}
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>

        <nav aria-label="Administration sections" className="flex flex-wrap gap-2">
          {ADMIN_NAV_ITEMS.filter(
            (item) => !item.permission || !user || permissions.includes(item.permission),
          ).map((item) => {
            const active =
              item.href === '/admin'
                ? pathname === '/admin'
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {loading ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Verifying authenticated session and permissions...
          </CardContent>
        </Card>
      ) : !user ? (
        <Card>
          <CardHeader>
            <CardTitle>Authentication Required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Sign in with OpenID Connect to access Country, Location, Chapter, and Coordinator
              administration.
            </p>
            <Button asChild>
              <a href={getOidcLoginUrl(pathname)}>Continue with OpenID Connect</a>
            </Button>
          </CardContent>
        </Card>
      ) : !hasPermission ? (
        <Card>
          <CardHeader>
            <CardTitle>Access Denied</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground" role="alert">
              Your active security context lacks required permission{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">{requiredPermission}</code>.
              All operations are independently enforced by the backend API.
            </p>
          </CardContent>
        </Card>
      ) : (
        children
      )}
    </div>
  );
}
