'use client';

import * as React from 'react';
import {
  createChapterSchema,
  setChapterScopesSchema,
  updateChapterSchema,
} from '@gitpronet/validation';
import {
  type ChapterItem,
  type ChapterLifecycleStatus,
  type CountrySummaryItem,
  type LocationItem,
} from '@gitpronet/types';
import { AdminGuardShell } from '@/components/admin/admin-guard-shell';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import {
  ApiClientError,
  createChapter,
  fetchChapter,
  fetchChapters,
  fetchCountries,
  fetchLocations,
  setChapterScopes,
  updateChapter,
} from '@/lib/admin-client';

export default function AdminChaptersPage(): React.JSX.Element {
  const { user } = useAuth();
  const permissions = user?.permissions ?? [];
  const canManage = permissions.includes('chapter:manage');
  const canReadCountries = permissions.includes('country:read');
  const canReadLocations = permissions.includes('location:read');

  const [countries, setCountries] = React.useState<CountrySummaryItem[]>([]);
  const [selectedCountryId, setSelectedCountryId] = React.useState<string>('');

  const [chapters, setChapters] = React.useState<ChapterItem[]>([]);
  const [countryLocations, setCountryLocations] = React.useState<LocationItem[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [selectedChapter, setSelectedChapter] = React.useState<ChapterItem | null>(null);
  const [editCode, setEditCode] = React.useState('');
  const [editName, setEditName] = React.useState('');
  const [editStatus, setEditStatus] = React.useState<ChapterLifecycleStatus>('ACTIVE');
  const [selectedScopeIds, setSelectedScopeIds] = React.useState<string[]>([]);

  // Create form
  const [showCreate, setShowCreate] = React.useState(false);
  const [createCode, setCreateCode] = React.useState('');
  const [createName, setCreateName] = React.useState('');
  const [createLocationIds, setCreateLocationIds] = React.useState<string[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  const [confirmScopeSave, setConfirmScopeSave] = React.useState(false);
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
          // Fall back to session authorized countries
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
    if (!user || !permissions.includes('chapter:read') || !selectedCountryId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [chaptersRes, locsRes] = await Promise.all([
        fetchChapters({
          countryId: selectedCountryId,
          page,
          limit: 12,
          search: search.trim() || undefined,
          status: statusFilter || undefined,
        }),
        canReadLocations
          ? fetchLocations({ countryId: selectedCountryId, limit: 100 })
          : Promise.resolve({ items: [], page: 1, limit: 100, total: 0, totalPages: 1 }),
      ]);
      setChapters(chaptersRes.items);
      setTotalPages(chaptersRes.totalPages);
      setCountryLocations(locsRes.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load chapters');
    } finally {
      setLoading(false);
    }
  }, [user, permissions, selectedCountryId, page, search, statusFilter, canReadLocations]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectChapter = async (chapterId: string): Promise<void> => {
    setError(null);
    try {
      const detail = await fetchChapter(chapterId);
      setSelectedChapter(detail);
      setEditCode(detail.code);
      setEditName(detail.name);
      setEditStatus(detail.status);
      setSelectedScopeIds((detail.scopes ?? []).map((s) => s.locationId));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load chapter details');
    }
  };

  const handleCreateChapter = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const parsed = createChapterSchema.safeParse({
      countryId: selectedCountryId || undefined,
      code: createCode,
      name: createName,
      status: 'ACTIVE',
      locationIds: createLocationIds.length > 0 ? createLocationIds : undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createChapter(parsed.data);
      setFeedback(`Chapter ${created.name} (${created.code}) created.`);
      setCreateCode('');
      setCreateName('');
      setCreateLocationIds([]);
      setShowCreate(false);
      await loadData();
      await handleSelectChapter(created.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create chapter');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveChapter = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedChapter) return;
    setError(null);
    setFeedback(null);

    const parsed = updateChapterSchema.safeParse({
      code: editCode,
      name: editName,
      status: editStatus,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setActionBusy(true);
    try {
      await updateChapter(selectedChapter.id, parsed.data);
      setFeedback(`Chapter ${editName} updated.`);
      await loadData();
      await handleSelectChapter(selectedChapter.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update chapter');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmSaveScopes = async (): Promise<void> => {
    if (!selectedChapter) return;
    const parsed = setChapterScopesSchema.safeParse({ locationIds: selectedScopeIds });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      setConfirmScopeSave(false);
      return;
    }

    setActionBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await setChapterScopes(selectedChapter.id, parsed.data.locationIds);
      setFeedback(`Updated scopes for ${selectedChapter.name}.`);
      setConfirmScopeSave(false);
      await loadData();
      await handleSelectChapter(selectedChapter.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save chapter scopes');
      setConfirmScopeSave(false);
    } finally {
      setActionBusy(false);
    }
  };

  const toggleSelection = (list: string[], id: string, setter: (next: string[]) => void): void => {
    if (list.includes(id)) {
      setter(list.filter((item) => item !== id));
    } else {
      setter([...list, id]);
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
      title="Chapter Management"
      description="Configure organizational chapters and their same-country geographic jurisdiction scopes."
      requiredPermission="chapter:read"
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
              setSelectedChapter(null);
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
            aria-label="Search chapters"
            placeholder="Search chapter code or name..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-60"
          />

          <select
            aria-label="Filter chapter status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border bg-background px-3 text-sm"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="INACTIVE">INACTIVE</option>
          </select>
        </div>

        {canManage ? (
          <Button onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? 'Close Form' : 'Create Chapter'}
          </Button>
        ) : null}
      </div>

      {showCreate && canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Create Chapter</CardTitle>
            <CardDescription>
              Chapters group localities for administrative governance without altering geographic
              boundaries.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateChapter} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="chap-code" className="mb-1 block text-xs font-medium">
                    Chapter Code
                  </label>
                  <Input
                    id="chap-code"
                    value={createCode}
                    onChange={(e) => setCreateCode(e.target.value.toUpperCase())}
                    placeholder="KA_URBAN_01"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="chap-name" className="mb-1 block text-xs font-medium">
                    Chapter Name
                  </label>
                  <Input
                    id="chap-name"
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="Bengaluru Urban Chapter"
                    required
                  />
                </div>
              </div>

              {countryLocations.length > 0 ? (
                <div>
                  <div className="mb-1 text-xs font-medium">Initial Location Scopes (optional)</div>
                  <div className="grid max-h-40 gap-2 overflow-y-auto rounded-md border p-3 sm:grid-cols-2">
                    {countryLocations.map((loc) => (
                      <label key={loc.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={createLocationIds.includes(loc.id)}
                          onChange={() =>
                            toggleSelection(createLocationIds, loc.id, setCreateLocationIds)
                          }
                        />
                        <span>
                          {loc.name}{' '}
                          <span className="font-mono text-muted-foreground">[{loc.level}]</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Creating...' : 'Save Chapter'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle className="text-lg">Chapters</CardTitle>
            <CardDescription>Click a chapter to inspect or configure scopes.</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-6 text-sm text-muted-foreground">Loading chapters...</p>
            ) : chapters.length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">
                No chapters matched your filters.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Code</th>
                      <th className="py-2 pr-3">Scopes</th>
                      <th className="py-2 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chapters.map((ch) => (
                      <tr
                        key={ch.id}
                        onClick={() => void handleSelectChapter(ch.id)}
                        className={`cursor-pointer border-b last:border-b-0 hover:bg-accent/50 ${
                          selectedChapter?.id === ch.id ? 'bg-accent/40' : ''
                        }`}
                      >
                        <td className="py-2.5 pr-3 font-medium">{ch.name}</td>
                        <td className="py-2.5 pr-3 font-mono">{ch.code}</td>
                        <td className="py-2.5 pr-3">{ch.scopeCount ?? 0}</td>
                        <td className="py-2.5 text-right">
                          <Badge variant={ch.status === 'ACTIVE' ? 'default' : 'outline'}>
                            {ch.status}
                          </Badge>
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

        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle className="text-lg">
              {selectedChapter
                ? `${selectedChapter.name} (${selectedChapter.code})`
                : 'Chapter Details'}
            </CardTitle>
            <CardDescription>
              {selectedChapter
                ? 'Edit chapter metadata and manage associated same-country locations.'
                : 'Select a chapter from the list to view or modify details and scopes.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!selectedChapter ? (
              <p className="text-sm text-muted-foreground">No chapter selected.</p>
            ) : (
              <div className="space-y-6">
                <form onSubmit={handleSaveChapter} className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="edit-chap-code" className="mb-1 block text-xs font-medium">
                      Code
                    </label>
                    <Input
                      id="edit-chap-code"
                      value={editCode}
                      onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                      disabled={!canManage}
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-chap-name" className="mb-1 block text-xs font-medium">
                      Name
                    </label>
                    <Input
                      id="edit-chap-name"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      disabled={!canManage}
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-chap-status" className="mb-1 block text-xs font-medium">
                      Status
                    </label>
                    <select
                      id="edit-chap-status"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as ChapterLifecycleStatus)}
                      disabled={!canManage}
                      className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="INACTIVE">INACTIVE</option>
                    </select>
                  </div>
                  {canManage ? (
                    <div className="sm:col-span-3 flex justify-end">
                      <Button type="submit" size="sm" disabled={actionBusy}>
                        Update Chapter
                      </Button>
                    </div>
                  ) : null}
                </form>

                <div className="space-y-3 border-t pt-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">
                      Chapter Scopes ({selectedScopeIds.length})
                    </h3>
                    {canManage ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setConfirmScopeSave(true)}
                        disabled={actionBusy}
                      >
                        Save Scopes
                      </Button>
                    ) : null}
                  </div>

                  {countryLocations.length === 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedChapter.scopes ?? []).length === 0 ? (
                        <p className="text-xs text-muted-foreground">No locations assigned.</p>
                      ) : (
                        selectedChapter.scopes?.map((s) => (
                          <Badge key={s.id} variant="secondary">
                            {s.locationName} ({s.locationLevel})
                          </Badge>
                        ))
                      )}
                    </div>
                  ) : (
                    <div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border p-3 sm:grid-cols-2">
                      {countryLocations.map((loc) => (
                        <label key={loc.id} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            disabled={!canManage}
                            checked={selectedScopeIds.includes(loc.id)}
                            onChange={() =>
                              toggleSelection(selectedScopeIds, loc.id, setSelectedScopeIds)
                            }
                          />
                          <span>
                            {loc.name}{' '}
                            <span className="font-mono text-muted-foreground">[{loc.level}]</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmScopeSave}
        title={`Update scopes for ${selectedChapter?.name ?? 'chapter'}?`}
        description="Saving scopes replaces the active location scope mappings for this chapter and logs an audit event."
        confirmLabel="Save Scopes"
        busy={actionBusy}
        onConfirm={handleConfirmSaveScopes}
        onCancel={() => setConfirmScopeSave(false)}
      />
    </AdminGuardShell>
  );
}
