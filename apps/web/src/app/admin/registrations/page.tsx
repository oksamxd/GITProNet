'use client';

import * as React from 'react';
import Link from 'next/link';
import { type RegistrationApplicationItem } from '@gitpronet/types';
import { AdminGuardShell } from '@/components/admin/admin-guard-shell';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ApiClientError } from '@/lib/admin-client';
import { fetchAdminRegistrations } from '@/lib/registrations-client';

function statusBadgeVariant(
  status: string,
): 'default' | 'secondary' | 'outline' | 'destructive' | 'warning' {
  if (status === 'APPROVED') return 'default';
  if (status === 'SUBMITTED' || status === 'UNDER_REVIEW') return 'secondary';
  if (status === 'NEEDS_CORRECTION') return 'warning';
  if (status === 'REJECTED') return 'destructive';
  return 'outline';
}

export default function AdminRegistrationsQueuePage(): React.JSX.Element {
  const { user } = useAuth();
  const permissions = user?.permissions ?? [];
  const canRead = permissions.includes('registration:review:read');

  const [items, setItems] = React.useState<RegistrationApplicationItem[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [statusFilter, setStatusFilter] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadQueue = React.useCallback(async () => {
    if (!user || !canRead) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminRegistrations({
        countryId: user.activeCountry?.id,
        status: statusFilter || undefined,
        search: search.trim() || undefined,
        page,
        limit: 15,
      });
      setItems(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load registration queue');
    } finally {
      setLoading(false);
    }
  }, [user, canRead, statusFilter, search, page]);

  React.useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  return (
    <AdminGuardShell
      title="Registration & Onboarding Review Queue"
      description="Inspect submitted applications within your country and locality jurisdiction, request corrections, or issue approval/rejection decisions."
      requiredPermission="registration:review:read"
    >
      {error ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Submitted & In-Review Applications</CardTitle>
          <CardDescription>
            Showing {items.length} of {total} applications in active country scope.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <Input
              aria-label="Search applications"
              placeholder="Search by application number or name..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="max-w-xs"
            />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="">All active review statuses</option>
              <option value="SUBMITTED">SUBMITTED</option>
              <option value="UNDER_REVIEW">UNDER_REVIEW</option>
              <option value="NEEDS_CORRECTION">NEEDS_CORRECTION</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REJECTED">REJECTED</option>
              <option value="DRAFT">DRAFT</option>
            </select>
            <Button type="button" variant="outline" onClick={() => void loadQueue()}>
              Refresh
            </Button>
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading registrations...</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No registration applications match the current filters.
            </p>
          ) : (
            <div className="space-y-3">
              {items.map((app) => (
                <div
                  key={app.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-md border p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold">
                        {app.applicationNumber}
                      </span>
                      <Badge variant={statusBadgeVariant(app.status)}>{app.status}</Badge>
                      <Badge variant="outline">
                        {app.countryCode} · {app.membershipType}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-foreground">
                      {app.fullName || 'Unnamed Applicant'} · Lang:{' '}
                      {app.preferredLanguage.toUpperCase()}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Submitted:{' '}
                      {app.submittedAt
                        ? new Date(app.submittedAt).toLocaleString()
                        : 'Not submitted'}{' '}
                      · Docs: {app.documents.length}
                    </p>
                  </div>
                  <Button asChild size="sm">
                    <Link href={`/admin/registrations/${app.id}`}>Inspect Application</Link>
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </AdminGuardShell>
  );
}
