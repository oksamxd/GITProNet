'use client';

import * as React from 'react';
import { createLocationSchema, updateLocationSchema } from '@gitpronet/validation';
import {
  type CountrySummaryItem,
  type LocationHierarchyLevel,
  type LocationItem,
  type LocationTreeNode,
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
  createLocation,
  fetchCountries,
  fetchLocationDescendants,
  fetchLocations,
  fetchLocationTree,
  moveLocation,
  updateLocation,
} from '@/lib/admin-client';

const LOCATION_LEVELS: readonly LocationHierarchyLevel[] = [
  'COUNTRY',
  'STATE',
  'DISTRICT',
  'TALUK',
  'VILLAGE_TOWN',
  'WARD',
];

function collectDescendantIds(nodes: LocationTreeNode[], targetId: string): Set<string> {
  const result = new Set<string>();
  const walkCollect = (node: LocationTreeNode) => {
    result.add(node.id);
    for (const child of node.children) {
      walkCollect(child);
    }
  };
  const findAndWalk = (list: LocationTreeNode[]) => {
    for (const node of list) {
      if (node.id === targetId) {
        walkCollect(node);
        return;
      }
      findAndWalk(node.children);
    }
  };
  findAndWalk(nodes);
  return result;
}

function flattenTree(
  nodes: LocationTreeNode[],
  depth = 0,
): Array<{ node: LocationTreeNode; depth: number }> {
  const rows: Array<{ node: LocationTreeNode; depth: number }> = [];
  for (const node of nodes) {
    rows.push({ node, depth });
    rows.push(...flattenTree(node.children, depth + 1));
  }
  return rows;
}

function LocationTreeBranch({
  nodes,
  selectedId,
  onSelect,
}: {
  nodes: LocationTreeNode[];
  selectedId: string | null;
  onSelect: (loc: LocationTreeNode) => void;
}): React.JSX.Element {
  return (
    <ul className="space-y-1">
      {nodes.map((node) => (
        <li key={node.id}>
          <button
            type="button"
            onClick={() => onSelect(node)}
            className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors ${
              selectedId === node.id
                ? 'bg-primary text-primary-foreground'
                : 'hover:bg-accent text-foreground'
            }`}
          >
            <span>
              <span className="font-mono opacity-75">[{node.level}]</span> {node.name}{' '}
              <span className="font-mono opacity-75">({node.code})</span>
            </span>
            {!node.isActive ? <Badge variant="outline">Inactive</Badge> : null}
          </button>
          {node.children.length > 0 ? (
            <div className="ml-4 border-l pl-2">
              <LocationTreeBranch
                nodes={node.children}
                selectedId={selectedId}
                onSelect={onSelect}
              />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export default function AdminLocationsPage(): React.JSX.Element {
  const { user } = useAuth();
  const permissions = user?.permissions ?? [];
  const canManage = permissions.includes('location:manage');
  const canReadCountries = permissions.includes('country:read');

  const [countries, setCountries] = React.useState<CountrySummaryItem[]>([]);
  const [selectedCountryId, setSelectedCountryId] = React.useState<string>('');

  const [tree, setTree] = React.useState<LocationTreeNode[]>([]);
  const [locations, setLocations] = React.useState<LocationItem[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [search, setSearch] = React.useState('');
  const [levelFilter, setLevelFilter] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [selectedLocation, setSelectedLocation] = React.useState<LocationItem | null>(null);
  const [descendants, setDescendants] = React.useState<LocationItem[]>([]);

  // Create form
  const [showCreate, setShowCreate] = React.useState(false);
  const [createParentId, setCreateParentId] = React.useState('');
  const [createLevel, setCreateLevel] = React.useState<LocationHierarchyLevel>('STATE');
  const [createCode, setCreateCode] = React.useState('');
  const [createName, setCreateName] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  // Edit & Move state
  const [editCode, setEditCode] = React.useState('');
  const [editName, setEditName] = React.useState('');
  const [editLevel, setEditLevel] = React.useState<LocationHierarchyLevel>('STATE');
  const [moveTargetParentId, setMoveTargetParentId] = React.useState<string>('');
  const [confirmMoveOpen, setConfirmMoveOpen] = React.useState(false);
  const [confirmToggleActive, setConfirmToggleActive] = React.useState<boolean | null>(null);
  const [actionBusy, setActionBusy] = React.useState(false);

  React.useEffect(() => {
    const initCountries = async () => {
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
    void initCountries();
  }, [user, canReadCountries]);

  const loadLocationsData = React.useCallback(async () => {
    if (!user || !permissions.includes('location:read') || !selectedCountryId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [treeRes, listRes] = await Promise.all([
        fetchLocationTree(selectedCountryId),
        fetchLocations({
          countryId: selectedCountryId,
          page,
          limit: 15,
          search: search.trim() || undefined,
          level: levelFilter || undefined,
        }),
      ]);
      setTree(treeRes);
      setLocations(listRes.items);
      setTotalPages(listRes.totalPages);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load locations');
    } finally {
      setLoading(false);
    }
  }, [user, permissions, selectedCountryId, page, search, levelFilter]);

  React.useEffect(() => {
    void loadLocationsData();
  }, [loadLocationsData]);

  const handleSelectLocation = async (loc: LocationItem): Promise<void> => {
    setSelectedLocation(loc);
    setEditCode(loc.code);
    setEditName(loc.name);
    setEditLevel(loc.level);
    setMoveTargetParentId(loc.parentId ?? '');
    try {
      const desc = await fetchLocationDescendants(loc.id);
      setDescendants(desc);
    } catch {
      setDescendants([]);
    }
  };

  const handleCreateLocation = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const parsed = createLocationSchema.safeParse({
      countryId: selectedCountryId || undefined,
      parentId: createParentId || null,
      level: createLevel,
      code: createCode,
      name: createName,
      isActive: true,
    });

    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createLocation(parsed.data);
      setFeedback(`Location ${created.name} (${created.code}) created.`);
      setCreateCode('');
      setCreateName('');
      setShowCreate(false);
      await loadLocationsData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create location');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedLocation) return;
    setError(null);
    setFeedback(null);

    const parsed = updateLocationSchema.safeParse({
      code: editCode,
      name: editName,
      level: editLevel,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setActionBusy(true);
    try {
      const updated = await updateLocation(selectedLocation.id, parsed.data);
      setSelectedLocation(updated);
      setFeedback(`Updated location ${updated.name}.`);
      await loadLocationsData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update location');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmMove = async (): Promise<void> => {
    if (!selectedLocation) return;
    setActionBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const moved = await moveLocation(selectedLocation.id, moveTargetParentId || null);
      setFeedback(`Moved ${moved.name} in hierarchy.`);
      setConfirmMoveOpen(false);
      await loadLocationsData();
      await handleSelectLocation(moved);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to move location');
      setConfirmMoveOpen(false);
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmToggleActive = async (): Promise<void> => {
    if (!selectedLocation || confirmToggleActive === null) return;
    setActionBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await updateLocation(selectedLocation.id, {
        isActive: confirmToggleActive,
      });
      setSelectedLocation(updated);
      setFeedback(`${updated.name} is now ${updated.isActive ? 'active' : 'inactive'}.`);
      setConfirmToggleActive(null);
      await loadLocationsData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update location status');
      setConfirmToggleActive(null);
    } finally {
      setActionBusy(false);
    }
  };

  const flatNodes = React.useMemo(() => flattenTree(tree), [tree]);
  const blockedMoveIds = React.useMemo(() => {
    if (!selectedLocation) return new Set<string>();
    return collectDescendantIds(tree, selectedLocation.id);
  }, [tree, selectedLocation]);

  const countryOptions =
    countries.length > 0
      ? countries.map((c) => ({ id: c.id, label: `${c.code} · ${c.name}` }))
      : (user?.authorizedCountries ?? []).map((c) => ({
          id: c.id,
          label: `${c.code} · ${c.name}`,
        }));

  return (
    <AdminGuardShell
      title="Location Hierarchy"
      description="Manage geographic hierarchy (Country → State → District → Taluk → Village/Town → Ward) backed by LocationClosure integrity."
      requiredPermission="location:read"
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
              setSelectedLocation(null);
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
            aria-label="Search locations"
            placeholder="Search name or code..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-56"
          />

          <select
            aria-label="Filter level"
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border bg-background px-3 text-sm"
          >
            <option value="">All levels</option>
            {LOCATION_LEVELS.map((lvl) => (
              <option key={lvl} value={lvl}>
                {lvl}
              </option>
            ))}
          </select>
        </div>

        {canManage ? (
          <Button onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? 'Close Form' : 'Create Location'}
          </Button>
        ) : null}
      </div>

      {showCreate && canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Create Location Node</CardTitle>
            <CardDescription>
              Attach a child node under an existing same-country parent location.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateLocation} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="loc-parent" className="mb-1 block text-xs font-medium">
                  Parent Location
                </label>
                <select
                  id="loc-parent"
                  value={createParentId}
                  onChange={(e) => setCreateParentId(e.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">None (Root Node)</option>
                  {flatNodes.map(({ node, depth }) => (
                    <option key={node.id} value={node.id}>
                      {'— '.repeat(depth)}
                      {node.name} [{node.level}]
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="loc-level" className="mb-1 block text-xs font-medium">
                  Hierarchy Level
                </label>
                <select
                  id="loc-level"
                  value={createLevel}
                  onChange={(e) => setCreateLevel(e.target.value as LocationHierarchyLevel)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  {LOCATION_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="loc-code" className="mb-1 block text-xs font-medium">
                  Location Code
                </label>
                <Input
                  id="loc-code"
                  value={createCode}
                  onChange={(e) => setCreateCode(e.target.value.toUpperCase())}
                  placeholder="KA"
                  required
                />
              </div>
              <div>
                <label htmlFor="loc-name" className="mb-1 block text-xs font-medium">
                  Location Name
                </label>
                <Input
                  id="loc-name"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="Karnataka"
                  required
                />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Saving...' : 'Create Location'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-lg">Hierarchy Tree</CardTitle>
            <CardDescription>Click any node to inspect, edit, or move subtrees.</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading hierarchy...</p>
            ) : tree.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No locations accessible in this country.
              </p>
            ) : (
              <LocationTreeBranch
                nodes={tree}
                selectedId={selectedLocation?.id ?? null}
                onSelect={(node) => void handleSelectLocation(node)}
              />
            )}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-7">
          {selectedLocation ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg">
                      {selectedLocation.name} ({selectedLocation.code})
                    </CardTitle>
                    <CardDescription>
                      Level: {selectedLocation.level} ·{' '}
                      {selectedLocation.isActive ? 'Active' : 'Inactive'} · {descendants.length}{' '}
                      descendant(s)
                    </CardDescription>
                  </div>
                  {canManage ? (
                    <Button
                      size="sm"
                      variant={selectedLocation.isActive ? 'destructive' : 'default'}
                      onClick={() => setConfirmToggleActive(!selectedLocation.isActive)}
                    >
                      {selectedLocation.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <form onSubmit={handleSaveEdit} className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="edit-loc-code" className="mb-1 block text-xs font-medium">
                      Code
                    </label>
                    <Input
                      id="edit-loc-code"
                      value={editCode}
                      onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                      disabled={!canManage}
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-loc-name" className="mb-1 block text-xs font-medium">
                      Name
                    </label>
                    <Input
                      id="edit-loc-name"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      disabled={!canManage}
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-loc-level" className="mb-1 block text-xs font-medium">
                      Level
                    </label>
                    <select
                      id="edit-loc-level"
                      value={editLevel}
                      onChange={(e) => setEditLevel(e.target.value as LocationHierarchyLevel)}
                      disabled={!canManage}
                      className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      {LOCATION_LEVELS.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                  </div>
                  {canManage ? (
                    <div className="sm:col-span-3 flex justify-end">
                      <Button type="submit" size="sm" disabled={actionBusy}>
                        Save Details
                      </Button>
                    </div>
                  ) : null}
                </form>

                {canManage ? (
                  <div className="rounded-md border p-3 space-y-3">
                    <div className="text-xs font-semibold">Move Location Subtree</div>
                    <div className="flex flex-wrap gap-2">
                      <select
                        aria-label="New parent location"
                        value={moveTargetParentId}
                        onChange={(e) => setMoveTargetParentId(e.target.value)}
                        className="h-9 flex-1 rounded-md border bg-background px-3 text-sm"
                      >
                        <option value="">None (Promote to Root)</option>
                        {flatNodes
                          .filter(({ node }) => !blockedMoveIds.has(node.id))
                          .map(({ node, depth }) => (
                            <option key={node.id} value={node.id}>
                              {'— '.repeat(depth)}
                              {node.name} [{node.level}]
                            </option>
                          ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setConfirmMoveOpen(true)}
                      >
                        Move Node
                      </Button>
                    </div>
                  </div>
                ) : null}

                <div>
                  <div className="mb-2 text-xs font-semibold">Descendants</div>
                  {descendants.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No descendant locations.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {descendants.map((d) => (
                        <Badge key={d.id} variant="secondary">
                          {d.name} ({d.level})
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Location Directory</CardTitle>
              <CardDescription>Searchable list scoped to your jurisdiction.</CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-sm text-muted-foreground">Loading locations...</p>
              ) : locations.length === 0 ? (
                <p className="text-sm text-muted-foreground">No locations match this filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-2 pr-3">Name</th>
                        <th className="py-2 pr-3">Code</th>
                        <th className="py-2 pr-3">Level</th>
                        <th className="py-2 pr-3">Parent</th>
                        <th className="py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {locations.map((loc) => (
                        <tr
                          key={loc.id}
                          onClick={() => void handleSelectLocation(loc)}
                          className="cursor-pointer border-b last:border-b-0 hover:bg-accent/50"
                        >
                          <td className="py-2 pr-3 font-medium">{loc.name}</td>
                          <td className="py-2 pr-3 font-mono">{loc.code}</td>
                          <td className="py-2 pr-3">{loc.level}</td>
                          <td className="py-2 pr-3 text-muted-foreground">
                            {loc.parentName ?? 'Root'}
                          </td>
                          <td className="py-2 text-right">
                            <Badge variant={loc.isActive ? 'default' : 'outline'}>
                              {loc.isActive ? 'Active' : 'Inactive'}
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
        </div>
      </div>

      <ConfirmDialog
        open={confirmMoveOpen}
        title={`Move ${selectedLocation?.name ?? 'location'}?`}
        description="Moving this node updates LocationClosure paths for the node and all of its descendants inside a locked database transaction."
        confirmLabel="Confirm Move"
        busy={actionBusy}
        onConfirm={handleConfirmMove}
        onCancel={() => setConfirmMoveOpen(false)}
      />

      <ConfirmDialog
        open={confirmToggleActive !== null}
        title={
          confirmToggleActive
            ? `Activate ${selectedLocation?.name ?? ''}?`
            : `Deactivate ${selectedLocation?.name ?? ''}?`
        }
        description={
          confirmToggleActive
            ? 'Reactivate this location node.'
            : 'Deactivating this location hides it from active assignment selections while preserving historical records.'
        }
        confirmLabel={confirmToggleActive ? 'Activate' : 'Deactivate'}
        variant={confirmToggleActive ? 'default' : 'destructive'}
        busy={actionBusy}
        onConfirm={handleConfirmToggleActive}
        onCancel={() => setConfirmToggleActive(null)}
      />
    </AdminGuardShell>
  );
}
