'use client';

import * as React from 'react';
import Link from 'next/link';
import { createCountrySchema } from '@gitpronet/validation';
import { type CountryLifecycleStatus, type CountrySummaryItem } from '@gitpronet/types';
import { AdminGuardShell } from '@/components/admin/admin-guard-shell';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import {
  activateCountry,
  ApiClientError,
  createCountry,
  deactivateCountry,
  fetchCountries,
} from '@/lib/admin-client';

function statusVariant(status: CountryLifecycleStatus): 'default' | 'secondary' | 'outline' {
  if (status === 'ACTIVE') return 'default';
  if (status === 'PLANNED') return 'secondary';
  return 'outline';
}

export default function AdminCountriesPage(): React.JSX.Element {
  const { user, refreshSession: refreshAuth } = useAuth();
  const permissions = user?.permissions ?? [];
  const canCreate = permissions.includes('country:create');
  const canManageLifecycle = permissions.includes('country:lifecycle:manage');

  const [items, setItems] = React.useState<CountrySummaryItem[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  // Create form state
  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [currencyCode, setCurrencyCode] = React.useState('INR');
  const [timezone, setTimezone] = React.useState('Asia/Kolkata');
  const [languagesText, setLanguagesText] = React.useState('en');
  const [initialStatus, setInitialStatus] = React.useState<CountryLifecycleStatus>('PLANNED');
  const [primaryHostname, setPrimaryHostname] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Lifecycle confirm modal state
  const [lifecycleTarget, setLifecycleTarget] = React.useState<{
    country: CountrySummaryItem;
    action: 'activate' | 'deactivate';
  } | null>(null);
  const [lifecycleBusy, setLifecycleBusy] = React.useState(false);

  const loadCountries = React.useCallback(async () => {
    if (!user || !permissions.includes('country:read')) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await fetchCountries({
        page,
        limit: 10,
        search: search.trim() || undefined,
        status: statusFilter || undefined,
      });
      setItems(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load countries');
    } finally {
      setLoading(false);
    }
  }, [user, permissions, page, search, statusFilter]);

  React.useEffect(() => {
    void loadCountries();
  }, [loadCountries]);

  const handleCreateCountry = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setFormError(null);
    setFeedback(null);

    const supportedLanguages = languagesText
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const parsed = createCountrySchema.safeParse({
      code,
      name,
      currencyCode,
      timezone,
      supportedLanguages,
      status: initialStatus,
      primaryHostname: primaryHostname.trim() || undefined,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createCountry(parsed.data);
      setFeedback(`Country ${created.code} (${created.name}) created.`);
      setShowCreateForm(false);
      setCode('');
      setName('');
      setPrimaryHostname('');
      setPage(1);
      await loadCountries();
      await refreshAuth();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Failed to create country');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmLifecycle = async (): Promise<void> => {
    if (!lifecycleTarget) return;
    setLifecycleBusy(true);
    setError(null);
    setFeedback(null);

    try {
      const updated =
        lifecycleTarget.action === 'activate'
          ? await activateCountry(lifecycleTarget.country.id)
          : await deactivateCountry(lifecycleTarget.country.id);
      setFeedback(`Country ${updated.code} is now ${updated.status.toLowerCase()}.`);
      setLifecycleTarget(null);
      await loadCountries();
      await refreshAuth();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : `Failed to ${lifecycleTarget.action} country`,
      );
      setLifecycleTarget(null);
    } finally {
      setLifecycleBusy(false);
    }
  };

  return (
    <AdminGuardShell
      title="Country Management"
      description="Manage GITProNet country deployments, ISO currency/timezone settings, domains, policies, and lifecycle state."
      requiredPermission="country:read"
    >
      {feedback ? (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {feedback}
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Search countries"
            placeholder="Search by ISO code or name..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-64"
          />
          <select
            aria-label="Filter country status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border bg-background px-3 text-sm"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="PLANNED">PLANNED</option>
            <option value="INACTIVE">INACTIVE</option>
          </select>
        </div>

        {canCreate ? (
          <Button onClick={() => setShowCreateForm((v) => !v)}>
            {showCreateForm ? 'Close Form' : 'Create Country'}
          </Button>
        ) : null}
      </div>

      {showCreateForm && canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Create New Country</CardTitle>
            <CardDescription>
              Provision a country workspace with initial versioned configuration v1 and optional
              primary hostname.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateCountry} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="country-code" className="mb-1 block text-xs font-medium">
                  ISO Country Code (2 letters)
                </label>
                <Input
                  id="country-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="KE"
                  maxLength={2}
                  required
                />
              </div>
              <div>
                <label htmlFor="country-name" className="mb-1 block text-xs font-medium">
                  Country Name
                </label>
                <Input
                  id="country-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Kenya"
                  required
                />
              </div>
              <div>
                <label htmlFor="country-currency" className="mb-1 block text-xs font-medium">
                  ISO Currency Code (3 letters)
                </label>
                <Input
                  id="country-currency"
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                  placeholder="KES"
                  maxLength={3}
                  required
                />
              </div>
              <div>
                <label htmlFor="country-timezone" className="mb-1 block text-xs font-medium">
                  IANA Timezone
                </label>
                <Input
                  id="country-timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  placeholder="Africa/Nairobi"
                  required
                />
              </div>
              <div>
                <label htmlFor="country-languages" className="mb-1 block text-xs font-medium">
                  Supported Languages (comma-separated)
                </label>
                <Input
                  id="country-languages"
                  value={languagesText}
                  onChange={(e) => setLanguagesText(e.target.value)}
                  placeholder="en, sw"
                  required
                />
              </div>
              <div>
                <label htmlFor="country-status" className="mb-1 block text-xs font-medium">
                  Initial Status
                </label>
                <select
                  id="country-status"
                  value={initialStatus}
                  onChange={(e) => setInitialStatus(e.target.value as CountryLifecycleStatus)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="PLANNED">PLANNED</option>
                  <option value="ACTIVE">ACTIVE</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="country-hostname" className="mb-1 block text-xs font-medium">
                  Primary Hostname (optional)
                </label>
                <Input
                  id="country-hostname"
                  value={primaryHostname}
                  onChange={(e) => setPrimaryHostname(e.target.value.toLowerCase())}
                  placeholder="kenya.gitpronet.org"
                />
              </div>

              {formError ? (
                <div className="sm:col-span-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {formError}
                </div>
              ) : null}

              <div className="sm:col-span-2 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateForm(false)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Creating...' : 'Save Country'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-lg">Authorized Countries</CardTitle>
            <CardDescription>
              {total} {total === 1 ? 'country' : 'countries'} accessible under your authorization
              scope
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="py-6 text-sm text-muted-foreground">Loading countries...</p>
          ) : items.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              No countries matched your search or current authorization scope.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase text-muted-foreground">
                    <th className="py-2 pr-4">Country</th>
                    <th className="py-2 pr-4">Currency</th>
                    <th className="py-2 pr-4">Timezone</th>
                    <th className="py-2 pr-4">Languages</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((country) => (
                    <tr key={country.id} className="border-b last:border-b-0">
                      <td className="py-3 pr-4">
                        <div className="font-medium text-foreground">
                          {country.name} ({country.code})
                        </div>
                        {country.domains && country.domains.length > 0 ? (
                          <div className="text-xs text-muted-foreground">
                            {country.domains.map((d) => d.hostname).join(', ')}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs">{country.currencyCode}</td>
                      <td className="py-3 pr-4 text-xs text-muted-foreground">
                        {country.timezone}
                      </td>
                      <td className="py-3 pr-4 text-xs">{country.supportedLanguages.join(', ')}</td>
                      <td className="py-3 pr-4">
                        <Badge variant={statusVariant(country.status)}>{country.status}</Badge>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          <Button size="sm" variant="outline" asChild>
                            <Link href={`/admin/countries/${country.id}`}>
                              Details &amp; Config
                            </Link>
                          </Button>
                          {canManageLifecycle && country.status !== 'ACTIVE' ? (
                            <Button
                              size="sm"
                              onClick={() => setLifecycleTarget({ country, action: 'activate' })}
                            >
                              Activate
                            </Button>
                          ) : null}
                          {canManageLifecycle && country.status === 'ACTIVE' ? (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => setLifecycleTarget({ country, action: 'deactivate' })}
                            >
                              Deactivate
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 ? (
            <div className="mt-4 flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={lifecycleTarget !== null}
        title={
          lifecycleTarget?.action === 'deactivate'
            ? `Deactivate ${lifecycleTarget.country.name}?`
            : `Activate ${lifecycleTarget?.country.name ?? ''}?`
        }
        description={
          lifecycleTarget?.action === 'deactivate'
            ? 'Deactivation validates that there are no active memberships, locations, chapters, coordinator assignments, or open support cases before changing status to INACTIVE.'
            : 'Activating this country enables operational workflows under this country workspace.'
        }
        confirmLabel={lifecycleTarget?.action === 'deactivate' ? 'Deactivate' : 'Activate'}
        variant={lifecycleTarget?.action === 'deactivate' ? 'destructive' : 'default'}
        busy={lifecycleBusy}
        onConfirm={handleConfirmLifecycle}
        onCancel={() => setLifecycleTarget(null)}
      />
    </AdminGuardShell>
  );
}
