'use client';

import * as React from 'react';
import {
  createCoordinatorAssignmentSchema,
  revokeCoordinatorAssignmentSchema,
  updateCoordinatorAssignmentSchema,
} from '@gitpronet/validation';
import {
  type ChapterItem,
  type CoordinatorAssignmentItem,
  type CoordinatorPersonSummary,
  type CountrySummaryItem,
  type LocationItem,
} from '@gitpronet/types';
import { AdminGuardShell } from '@/components/admin/admin-guard-shell';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  ApiClientError,
  createCoordinatorAssignment,
  fetchChapters,
  fetchCoordinatorAssignments,
  fetchCoordinatorCandidates,
  fetchCountries,
  fetchLocations,
  revokeCoordinatorAssignment,
  updateCoordinatorAssignment,
} from '@/lib/admin-client';

function personLabel(p: CoordinatorPersonSummary): string {
  return p.preferredName || p.legalName || p.id.slice(0, 8);
}

export default function AdminCoordinatorsPage(): React.JSX.Element {
  const { user } = useAuth();
  const permissions = user?.permissions ?? [];
  const canManage = permissions.includes('coordinator:manage');
  const canReadCountries = permissions.includes('country:read');
  const canReadLocations = permissions.includes('location:read');
  const canReadChapters = permissions.includes('chapter:read');

  const [countries, setCountries] = React.useState<CountrySummaryItem[]>([]);
  const [selectedCountryId, setSelectedCountryId] = React.useState<string>('');
  const [locations, setLocations] = React.useState<LocationItem[]>([]);
  const [chapters, setChapters] = React.useState<ChapterItem[]>([]);
  const [candidates, setCandidates] = React.useState<CoordinatorPersonSummary[]>([]);

  const [assignments, setAssignments] = React.useState<CoordinatorAssignmentItem[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [filterLocationId, setFilterLocationId] = React.useState('');
  const [filterChapterId, setFilterChapterId] = React.useState('');

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  // Create form
  const [showCreate, setShowCreate] = React.useState(false);
  const [personId, setPersonId] = React.useState('');
  const [locationId, setLocationId] = React.useState('');
  const [chapterId, setChapterId] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  // Edit panel
  const [selectedAssignment, setSelectedAssignment] =
    React.useState<CoordinatorAssignmentItem | null>(null);
  const [editLocationId, setEditLocationId] = React.useState('');
  const [editChapterId, setEditChapterId] = React.useState('');
  const [editReason, setEditReason] = React.useState('');

  // Revoke confirmation modal state
  const [revokeTarget, setRevokeTarget] = React.useState<CoordinatorAssignmentItem | null>(null);
  const [revokeReason, setRevokeReason] = React.useState('Assignment concluded by administrator');
  const [revokeStatus, setRevokeStatus] = React.useState<'ENDED' | 'SUSPENDED' | 'TRANSFERRED'>(
    'ENDED',
  );
  const [handoverToId, setHandoverToId] = React.useState('');
  const [actionBusy, setActionBusy] = React.useState(false);

  React.useEffect(() => {
    const init = async () => {
      if (!user) return;
      if (canReadCountries) {
        try {
          const res = await fetchCountries({ limit: 100 });
          setCountries(res.items);
          if (user.activeCountry?.id) {
            setSelectedCountryId(user.activeCountry.id);
          } else if (res.items.length > 0) {
            setSelectedCountryId(res.items[0]!.id);
          }
          return;
        } catch {
          // Fall back to user authorized countries
        }
      }
      if (user.activeCountry?.id) {
        setSelectedCountryId(user.activeCountry.id);
      } else if (user.authorizedCountries.length > 0) {
        setSelectedCountryId(user.authorizedCountries[0]!.id);
      }
    };
    void init();
  }, [user, canReadCountries]);

  const loadData = React.useCallback(async () => {
    if (!user || !permissions.includes('coordinator:read') || !selectedCountryId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [assignRes, locsRes, chapRes, candRes] = await Promise.all([
        fetchCoordinatorAssignments({
          countryId: selectedCountryId,
          page,
          limit: 12,
          search: search.trim() || undefined,
          status: statusFilter || undefined,
          locationId: filterLocationId || undefined,
          chapterId: filterChapterId || undefined,
        }),
        canReadLocations
          ? fetchLocations({ countryId: selectedCountryId, limit: 100 })
          : Promise.resolve({ items: [], page: 1, limit: 100, total: 0, totalPages: 1 }),
        canReadChapters
          ? fetchChapters({ countryId: selectedCountryId, limit: 100 })
          : Promise.resolve({ items: [], page: 1, limit: 100, total: 0, totalPages: 1 }),
        canManage ? fetchCoordinatorCandidates() : Promise.resolve([]),
      ]);
      setAssignments(assignRes.items);
      setTotalPages(assignRes.totalPages);
      setLocations(locsRes.items);
      setChapters(chapRes.items);
      setCandidates(candRes);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load coordinator assignments',
      );
    } finally {
      setLoading(false);
    }
  }, [
    user,
    permissions,
    selectedCountryId,
    page,
    search,
    statusFilter,
    filterLocationId,
    filterChapterId,
    canReadLocations,
    canReadChapters,
    canManage,
  ]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectAssignment = (item: CoordinatorAssignmentItem): void => {
    setSelectedAssignment(item);
    setEditLocationId(item.locationId ?? '');
    setEditChapterId(item.chapterId ?? '');
    setEditReason(item.reason);
  };

  const handleCreateAssignment = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const parsed = createCoordinatorAssignmentSchema.safeParse({
      countryId: selectedCountryId || undefined,
      personId,
      locationId: locationId || null,
      chapterId: chapterId || null,
      reason,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createCoordinatorAssignment(parsed.data);
      setFeedback(`Assigned ${personLabel(created.person)} as coordinator.`);
      setPersonId('');
      setLocationId('');
      setChapterId('');
      setReason('');
      setShowCreate(false);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to create coordinator assignment',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedAssignment) return;
    setError(null);
    setFeedback(null);

    const parsed = updateCoordinatorAssignmentSchema.safeParse({
      locationId: editLocationId || null,
      chapterId: editChapterId || null,
      reason: editReason,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setActionBusy(true);
    try {
      const updated = await updateCoordinatorAssignment(selectedAssignment.id, parsed.data);
      setSelectedAssignment(updated);
      setFeedback(`Updated coordinator assignment for ${personLabel(updated.person)}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update assignment');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmRevoke = async (): Promise<void> => {
    if (!revokeTarget) return;
    const parsed = revokeCoordinatorAssignmentSchema.safeParse({
      status: revokeStatus,
      reason: revokeReason,
      handoverToAssignmentId: handoverToId || null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      setRevokeTarget(null);
      return;
    }

    setActionBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const revoked = await revokeCoordinatorAssignment(revokeTarget.id, parsed.data);
      setFeedback(
        `Coordinator assignment for ${personLabel(revoked.person)} marked ${revoked.status}.`,
      );
      setRevokeTarget(null);
      if (selectedAssignment?.id === revoked.id) {
        setSelectedAssignment(revoked);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to revoke assignment');
      setRevokeTarget(null);
    } finally {
      setActionBusy(false);
    }
  };

  const countryOptions =
    countries.length > 0
      ? countries.map((c) => ({ id: c.id, label: `${c.code} · ${c.name}` }))
      : (user?.authorizedCountries ?? []).map((c) => ({
          id: c.id,
          label: `${c.code} · ${c.name}`,
        }));

  return (
    <AdminGuardShell
      title="Coordinator Assignments"
      description="Assign, scope, update, and revoke local coordinator jurisdictions while preventing self-assignment."
      requiredPermission="coordinator:read"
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
          <select
            aria-label="Select country"
            value={selectedCountryId}
            onChange={(e) => {
              setSelectedCountryId(e.target.value);
              setSelectedAssignment(null);
              setPage(1);
            }}
            className="h-9 rounded-md border bg-background px-3 text-sm"
          >
            {countryOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <Input
            aria-label="Search coordinator assignments"
            placeholder="Search person, location, or reason..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-60"
          />

          <select
            aria-label="Filter assignment status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border bg-background px-3 text-sm"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="ENDED">ENDED</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="TRANSFERRED">TRANSFERRED</option>
          </select>

          {locations.length > 0 ? (
            <select
              aria-label="Filter by location"
              value={filterLocationId}
              onChange={(e) => {
                setFilterLocationId(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">All locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} [{loc.level}]
                </option>
              ))}
            </select>
          ) : null}

          {chapters.length > 0 ? (
            <select
              aria-label="Filter by chapter"
              value={filterChapterId}
              onChange={(e) => {
                setFilterChapterId(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">All chapters</option>
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {canManage ? (
          <Button onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? 'Close Form' : 'Assign Coordinator'}
          </Button>
        ) : null}
      </div>

      {showCreate && canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Create Coordinator Assignment</CardTitle>
            <CardDescription>
              Select an existing person (other than yourself) and assign a same-country location or
              chapter jurisdiction.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateAssignment} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="coord-person" className="mb-1 block text-xs font-medium">
                  Candidate Person
                </label>
                <select
                  id="coord-person"
                  value={personId}
                  onChange={(e) => setPersonId(e.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  required
                >
                  <option value="">Select person...</option>
                  {candidates.map((cand) => (
                    <option key={cand.id} value={cand.id}>
                      {personLabel(cand)} ({cand.id.slice(0, 8)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="coord-location" className="mb-1 block text-xs font-medium">
                  Location Scope (optional if chapter set)
                </label>
                <select
                  id="coord-location"
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">None</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} [{loc.level}]
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="coord-chapter" className="mb-1 block text-xs font-medium">
                  Chapter Scope (optional if location set)
                </label>
                <select
                  id="coord-chapter"
                  value={chapterId}
                  onChange={(e) => setChapterId(e.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">None</option>
                  {chapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name} ({ch.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="coord-reason" className="mb-1 block text-xs font-medium">
                  Assignment Reason
                </label>
                <Input
                  id="coord-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Appointed local coordinator for district onboarding"
                  required
                />
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Assigning...' : 'Save Assignment'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-lg">Assignments</CardTitle>
            <CardDescription>
              Coordinator assignments visible inside your country and locality jurisdiction.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-6 text-sm text-muted-foreground">Loading assignments...</p>
            ) : assignments.length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">
                No coordinator assignments matched your filters.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th className="py-2 pr-3">Coordinator</th>
                      <th className="py-2 pr-3">Scope</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignments.map((item) => (
                      <tr
                        key={item.id}
                        onClick={() => handleSelectAssignment(item)}
                        className={`cursor-pointer border-b last:border-b-0 hover:bg-accent/50 ${
                          selectedAssignment?.id === item.id ? 'bg-accent/40' : ''
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <div className="font-medium">{personLabel(item.person)}</div>
                          <div className="text-[11px] text-muted-foreground">{item.reason}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <div>
                            {item.location ? `${item.location.name} [${item.location.level}]` : '—'}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {item.chapter ? item.chapter.name : 'No chapter'}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={item.status === 'ACTIVE' ? 'default' : 'outline'}>
                            {item.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                          {canManage && item.status === 'ACTIVE' ? (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => {
                                setRevokeTarget(item);
                                setRevokeStatus('ENDED');
                                setRevokeReason('Assignment concluded by administrator');
                                setHandoverToId('');
                              }}
                            >
                              Revoke
                            </Button>
                          ) : null}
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

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-lg">
              {selectedAssignment ? personLabel(selectedAssignment.person) : 'Assignment Details'}
            </CardTitle>
            <CardDescription>
              {selectedAssignment
                ? `Status: ${selectedAssignment.status} · Started ${new Date(
                    selectedAssignment.startDate,
                  ).toLocaleDateString()}`
                : 'Select an assignment to review or update its scope.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!selectedAssignment ? (
              <p className="text-sm text-muted-foreground">No assignment selected.</p>
            ) : (
              <form onSubmit={handleSaveEdit} className="space-y-4">
                <div>
                  <label htmlFor="edit-assign-loc" className="mb-1 block text-xs font-medium">
                    Location Scope
                  </label>
                  <select
                    id="edit-assign-loc"
                    value={editLocationId}
                    onChange={(e) => setEditLocationId(e.target.value)}
                    disabled={!canManage}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="">None</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} [{loc.level}]
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-assign-chap" className="mb-1 block text-xs font-medium">
                    Chapter Scope
                  </label>
                  <select
                    id="edit-assign-chap"
                    value={editChapterId}
                    onChange={(e) => setEditChapterId(e.target.value)}
                    disabled={!canManage}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="">None</option>
                    {chapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-assign-reason" className="mb-1 block text-xs font-medium">
                    Reason
                  </label>
                  <Input
                    id="edit-assign-reason"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    disabled={!canManage}
                  />
                </div>
                {canManage ? (
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={actionBusy}>
                      Update Assignment
                    </Button>
                  </div>
                ) : null}
              </form>
            )}
          </CardContent>
        </Card>
      </div>

      {revokeTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-dialog-title"
        >
          <div className="w-full max-w-md rounded-lg border bg-card p-6 shadow-lg space-y-4">
            <h2 id="revoke-dialog-title" className="text-lg font-semibold">
              Revoke Coordinator Assignment
            </h2>
            <p className="text-sm text-muted-foreground">
              End or transfer {personLabel(revokeTarget.person)}&apos;s coordinator jurisdiction and
              record an audit trail.
            </p>
            <div className="space-y-3">
              <div>
                <label htmlFor="revoke-status" className="mb-1 block text-xs font-medium">
                  Final Status
                </label>
                <select
                  id="revoke-status"
                  value={revokeStatus}
                  onChange={(e) =>
                    setRevokeStatus(e.target.value as 'ENDED' | 'SUSPENDED' | 'TRANSFERRED')
                  }
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="ENDED">ENDED</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="TRANSFERRED">TRANSFERRED</option>
                </select>
              </div>
              <div>
                <label htmlFor="revoke-reason" className="mb-1 block text-xs font-medium">
                  Revocation Reason
                </label>
                <Input
                  id="revoke-reason"
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="revoke-handover" className="mb-1 block text-xs font-medium">
                  Handover To Assignment (optional)
                </label>
                <select
                  id="revoke-handover"
                  value={handoverToId}
                  onChange={(e) => setHandoverToId(e.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">No handover assignment</option>
                  {assignments
                    .filter((a) => a.id !== revokeTarget.id && a.status === 'ACTIVE')
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {personLabel(a.person)} (
                        {a.location?.name ?? a.chapter?.name ?? a.id.slice(0, 6)})
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={actionBusy}
                onClick={() => setRevokeTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={actionBusy}
                onClick={handleConfirmRevoke}
              >
                {actionBusy ? 'Revoking...' : 'Confirm Revoke'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </AdminGuardShell>
  );
}
