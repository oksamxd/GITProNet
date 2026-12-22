'use client';

import * as React from 'react';
import Link from 'next/link';
import { UserRole } from '@gitpronet/types';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const BASE_LINKS = [
  { href: '/', label: 'Overview' },
  { href: '/register', label: 'Register' },
] as const;

export function SiteHeader(): React.JSX.Element {
  const { loading, user, switchCountry, logout } = useAuth();
  const [switching, setSwitching] = React.useState(false);

  const userRoles = user?.effectiveRoles.map((r) => r.roleCode) ?? [];
  const permissions = user?.permissions ?? [];
  const showMemberLink =
    !user ||
    userRoles.includes(UserRole.MEMBER) ||
    userRoles.includes(UserRole.STUDENT) ||
    user.onboardingPending;
  const showSponsorLink = !user || userRoles.includes(UserRole.SPONSOR);
  const showAdminLink =
    !user ||
    userRoles.some((r) =>
      [
        UserRole.LOCAL_COORDINATOR,
        UserRole.COUNTRY_ADMIN,
        UserRole.FINANCE_OFFICER,
        UserRole.FINANCE_APPROVER,
        UserRole.GLOBAL_ADMIN,
      ].includes(r),
    );
  const canRegistrations = permissions.includes('registration:review:read');
  const canCountries = permissions.includes('country:read');
  const canLocations = permissions.includes('location:read');
  const canChapters = permissions.includes('chapter:read');
  const canCoordinators = permissions.includes('coordinator:read');

  const handleCountryChange = async (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextCountryId = event.target.value;
    if (!nextCountryId || nextCountryId === user?.activeCountry?.id) {
      return;
    }
    setSwitching(true);
    try {
      await switchCountry(nextCountryId);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
              GP
            </span>
            <span>GITProNet</span>
          </Link>
          <Badge variant="outline" className="hidden sm:inline-flex">
            JANA Framework
          </Badge>
        </div>

        <nav aria-label="Primary navigation" className="hidden items-center gap-5 md:flex">
          {BASE_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
          {showMemberLink ? (
            <Link
              href="/member"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Member
            </Link>
          ) : null}
          {showSponsorLink ? (
            <Link
              href="/sponsor"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Sponsor
            </Link>
          ) : null}
          {showAdminLink ? (
            <Link
              href="/admin"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Admin
            </Link>
          ) : null}
          {canRegistrations ? (
            <Link
              href="/admin/registrations"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Registrations
            </Link>
          ) : null}
          {canCountries ? (
            <Link
              href="/admin/countries"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Countries
            </Link>
          ) : null}
          {canLocations ? (
            <Link
              href="/admin/locations"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Locations
            </Link>
          ) : null}
          {canChapters ? (
            <Link
              href="/admin/chapters"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Chapters
            </Link>
          ) : null}
          {canCoordinators ? (
            <Link
              href="/admin/coordinators"
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Coordinators
            </Link>
          ) : null}
        </nav>

        <div className="flex items-center gap-2">
          {loading ? (
            <Badge variant="secondary">Checking session</Badge>
          ) : user ? (
            <>
              {user.authorizedCountries.length > 0 ? (
                <select
                  aria-label="Active country context"
                  value={user.activeCountry?.id ?? ''}
                  disabled={switching}
                  onChange={(e) => void handleCountryChange(e)}
                  className="h-9 rounded-md border border-input bg-card px-2 text-xs font-medium text-foreground"
                >
                  {!user.activeCountry ? <option value="">Select country...</option> : null}
                  {user.authorizedCountries.map((country) => (
                    <option key={country.id} value={country.id}>
                      {country.code} · {country.name}
                    </option>
                  ))}
                </select>
              ) : (
                <Badge variant="warning">Onboarding Pending</Badge>
              )}
              <span className="hidden text-xs font-medium text-muted-foreground lg:inline">
                {user.preferredName || user.legalName || 'Authenticated'}
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => void logout()}>
                Sign Out
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="outline" size="sm">
                <Link href="/login">Sign In</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/register">Register</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
