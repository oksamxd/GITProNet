'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  createPolicyVersionSchema,
  updateCountryConfigurationSchema,
  updateCountrySchema,
} from '@gitpronet/validation';
import {
  type CountryConfigurationResponse,
  type CountryDomainItem,
  type CountryPolicyVersionItem,
} from '@gitpronet/types';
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
  createCountryPolicy,
  deactivateCountry,
  fetchCountryConfiguration,
  fetchCountryPolicies,
  updateCountry,
  updateCountryConfiguration,
} from '@/lib/admin-client';

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export default function AdminCountryDetailPage(): React.JSX.Element {
  const params = useParams<{ countryId: string }>();
  const countryId = typeof params.countryId === 'string' ? params.countryId : '';
  const { user, refreshSession: refreshAuth } = useAuth();
  const permissions = user?.permissions ?? [];
  const canManageConfig = permissions.includes('country:config:manage');
  const canManageLifecycle = permissions.includes('country:lifecycle:manage');

  const [configData, setConfigData] = React.useState<CountryConfigurationResponse | null>(null);
  const [policies, setPolicies] = React.useState<CountryPolicyVersionItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  // Country metadata edit fields
  const [name, setName] = React.useState('');
  const [currencyCode, setCurrencyCode] = React.useState('');
  const [timezone, setTimezone] = React.useState('');
  const [languagesText, setLanguagesText] = React.useState('');
  const [savingCountry, setSavingCountry] = React.useState(false);

  // Configuration + domain editor
  const [membershipConfigJson, setMembershipConfigJson] = React.useState('{}');
  const [campaignConfigJson, setCampaignConfigJson] = React.useState('{}');
  const [domainsDraft, setDomainsDraft] = React.useState<
    Array<{ hostname: string; isPrimary: boolean; isActive: boolean }>
  >([]);
  const [newDomainHostname, setNewDomainHostname] = React.useState('');
  const [savingConfig, setSavingConfig] = React.useState(false);

  // Policy creation fields
  const [policyCode, setPolicyCode] = React.useState('');
  const [policyTitle, setPolicyTitle] = React.useState('');
  const [policyHash, setPolicyHash] = React.useState('');
  const [policyDigestSource, setPolicyDigestSource] = React.useState('');
  const [policyStatus, setPolicyStatus] = React.useState<'DRAFT' | 'ACTIVE' | 'SUPERSEDED'>(
    'ACTIVE',
  );
  const [savingPolicy, setSavingPolicy] = React.useState(false);

  const [lifecycleAction, setLifecycleAction] = React.useState<'activate' | 'deactivate' | null>(
    null,
  );
  const [lifecycleBusy, setLifecycleBusy] = React.useState(false);

  const populateState = React.useCallback(
    (cfg: CountryConfigurationResponse, pols: CountryPolicyVersionItem[]) => {
      setConfigData(cfg);
      setPolicies(pols);
      setName(cfg.country.name);
      setCurrencyCode(cfg.country.currencyCode);
      setTimezone(cfg.country.timezone);
      setLanguagesText(cfg.country.supportedLanguages.join(', '));
      setMembershipConfigJson(
        JSON.stringify(cfg.currentConfiguration?.membershipConfig ?? {}, null, 2),
      );
      setCampaignConfigJson(
        JSON.stringify(cfg.currentConfiguration?.campaignConfig ?? {}, null, 2),
      );
      setDomainsDraft(
        cfg.domains.map((d: CountryDomainItem) => ({
          hostname: d.hostname,
          isPrimary: d.isPrimary,
          isActive: d.isActive,
        })),
      );
    },
    [],
  );

  const loadAll = React.useCallback(async () => {
    if (!user || !countryId || !permissions.includes('country:read')) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [cfg, pols] = await Promise.all([
        fetchCountryConfiguration(countryId),
        fetchCountryPolicies(countryId),
      ]);
      populateState(cfg, pols);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load country configuration',
      );
    } finally {
      setLoading(false);
    }
  }, [user, countryId, permissions, populateState]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveMetadata = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const supportedLanguages = languagesText
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const parsed = updateCountrySchema.safeParse({
      name,
      currencyCode,
      timezone,
      supportedLanguages,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setSavingCountry(true);
    try {
      await updateCountry(countryId, parsed.data);
      setFeedback('Country metadata updated.');
      await loadAll();
      await refreshAuth();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update country');
    } finally {
      setSavingCountry(false);
    }
  };

  const handleSaveConfiguration = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    let membershipConfig: Record<string, unknown>;
    let campaignConfig: Record<string, unknown>;
    try {
      membershipConfig = JSON.parse(membershipConfigJson) as Record<string, unknown>;
      campaignConfig = JSON.parse(campaignConfigJson) as Record<string, unknown>;
    } catch {
      setError('Membership configuration and Campaign configuration must be valid JSON objects.');
      return;
    }

    const parsed = updateCountryConfigurationSchema.safeParse({
      membershipConfig,
      campaignConfig,
      domains: domainsDraft,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setSavingConfig(true);
    try {
      const updated = await updateCountryConfiguration(countryId, {
        membershipConfig: parsed.data.membershipConfig,
        campaignConfig: parsed.data.campaignConfig,
        domains: parsed.data.domains,
      });
      populateState(updated, policies);
      setFeedback(
        `Published configuration version v${updated.currentConfiguration?.versionNumber ?? ''}.`,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update configuration');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddDomain = (): void => {
    const clean = newDomainHostname.trim().toLowerCase();
    if (!clean) return;
    if (domainsDraft.some((d) => d.hostname === clean)) {
      setError(`Domain ${clean} is already in the list.`);
      return;
    }
    setDomainsDraft((prev) => [
      ...prev,
      { hostname: clean, isPrimary: prev.length === 0, isActive: true },
    ]);
    setNewDomainHostname('');
  };

  const handleCreatePolicy = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    let finalHash = policyHash.trim();
    if (!finalHash && policyDigestSource.trim()) {
      finalHash = await sha256Hex(policyDigestSource.trim());
      setPolicyHash(finalHash);
    }

    const parsed = createPolicyVersionSchema.safeParse({
      code: policyCode,
      title: policyTitle,
      contentHash: finalHash,
      status: policyStatus,
    });

    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '));
      return;
    }

    setSavingPolicy(true);
    try {
      const created = await createCountryPolicy(countryId, {
        code: parsed.data.code,
        title: parsed.data.title,
        contentHash: parsed.data.contentHash,
        status: parsed.data.status,
      });
      setFeedback(`Policy ${created.code} v${created.versionNumber} created.`);
      setPolicyTitle('');
      setPolicyDigestSource('');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create policy version');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleLifecycleConfirm = async (): Promise<void> => {
    if (!lifecycleAction) return;
    setLifecycleBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated =
        lifecycleAction === 'activate'
          ? await activateCountry(countryId)
          : await deactivateCountry(countryId);
      setFeedback(`Country ${updated.code} status updated to ${updated.status}.`);
      setLifecycleAction(null);
      await loadAll();
      await refreshAuth();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Lifecycle operation failed');
      setLifecycleAction(null);
    } finally {
      setLifecycleBusy(false);
    }
  };

  return (
    <AdminGuardShell
      title={
        configData ? `${configData.country.name} (${configData.country.code})` : 'Country Details'
      }
      description="View and manage country metadata, versioned configuration snapshots, domains, and country policy versions."
      requiredPermission="country:read"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/countries">Back to Countries</Link>
        </Button>

        {configData && canManageLifecycle ? (
          <div className="flex gap-2">
            {configData.country.status !== 'ACTIVE' ? (
              <Button size="sm" onClick={() => setLifecycleAction('activate')}>
                Activate Country
              </Button>
            ) : (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setLifecycleAction('deactivate')}
              >
                Deactivate Country
              </Button>
            )}
          </div>
        ) : null}
      </div>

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

      {loading ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Loading country details...
          </CardContent>
        </Card>
      ) : !configData ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Country record could not be loaded under your current authorization.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Country Metadata</CardTitle>
                  <CardDescription>
                    ISO code {configData.country.code} · Status {configData.country.status}
                  </CardDescription>
                </div>
                <Badge>{configData.country.status}</Badge>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveMetadata} className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="detail-name" className="mb-1 block text-xs font-medium">
                    Country Name
                  </label>
                  <Input
                    id="detail-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={!canManageConfig}
                  />
                </div>
                <div>
                  <label htmlFor="detail-currency" className="mb-1 block text-xs font-medium">
                    ISO Currency Code
                  </label>
                  <Input
                    id="detail-currency"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                    maxLength={3}
                    disabled={!canManageConfig}
                  />
                </div>
                <div>
                  <label htmlFor="detail-timezone" className="mb-1 block text-xs font-medium">
                    Timezone
                  </label>
                  <Input
                    id="detail-timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    disabled={!canManageConfig}
                  />
                </div>
                <div>
                  <label htmlFor="detail-languages" className="mb-1 block text-xs font-medium">
                    Supported Languages (comma-separated)
                  </label>
                  <Input
                    id="detail-languages"
                    value={languagesText}
                    onChange={(e) => setLanguagesText(e.target.value)}
                    disabled={!canManageConfig}
                  />
                </div>
                {canManageConfig ? (
                  <div className="sm:col-span-2 flex justify-end">
                    <Button type="submit" disabled={savingCountry}>
                      {savingCountry ? 'Saving...' : 'Update Metadata'}
                    </Button>
                  </div>
                ) : null}
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                Versioned Country Configuration &amp; Domains
              </CardTitle>
              <CardDescription>
                Every configuration save publishes an immutable new version (current: v
                {configData.currentConfiguration?.versionNumber ?? 0}) while preserving history.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <form onSubmit={handleSaveConfiguration} className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label
                      htmlFor="membership-config-json"
                      className="mb-1 block text-xs font-medium"
                    >
                      Membership Configuration (JSON)
                    </label>
                    <textarea
                      id="membership-config-json"
                      rows={8}
                      value={membershipConfigJson}
                      onChange={(e) => setMembershipConfigJson(e.target.value)}
                      disabled={!canManageConfig}
                      className="w-full rounded-md border bg-background p-3 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="campaign-config-json"
                      className="mb-1 block text-xs font-medium"
                    >
                      Campaign Configuration (JSON)
                    </label>
                    <textarea
                      id="campaign-config-json"
                      rows={8}
                      value={campaignConfigJson}
                      onChange={(e) => setCampaignConfigJson(e.target.value)}
                      disabled={!canManageConfig}
                      className="w-full rounded-md border bg-background p-3 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-2 rounded-md border p-4">
                  <div className="text-xs font-medium">Country Domains</div>
                  {domainsDraft.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No domains configured.</p>
                  ) : (
                    <div className="space-y-2">
                      {domainsDraft.map((dom, idx) => (
                        <div
                          key={dom.hostname}
                          className="flex flex-wrap items-center gap-3 text-xs"
                        >
                          <span className="font-mono font-medium">{dom.hostname}</span>
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={dom.isPrimary}
                              disabled={!canManageConfig}
                              onChange={() =>
                                setDomainsDraft((prev) =>
                                  prev.map((item, i) => ({
                                    ...item,
                                    isPrimary: i === idx,
                                  })),
                                )
                              }
                            />
                            Primary
                          </label>
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={dom.isActive}
                              disabled={!canManageConfig}
                              onChange={(e) =>
                                setDomainsDraft((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, isActive: e.target.checked } : item,
                                  ),
                                )
                              }
                            />
                            Active
                          </label>
                          {canManageConfig ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setDomainsDraft((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              Remove
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}

                  {canManageConfig ? (
                    <div className="mt-2 flex gap-2">
                      <Input
                        aria-label="New country hostname"
                        placeholder="india.gitpronet.org"
                        value={newDomainHostname}
                        onChange={(e) => setNewDomainHostname(e.target.value)}
                        className="max-w-xs"
                      />
                      <Button type="button" variant="outline" size="sm" onClick={handleAddDomain}>
                        Add Domain
                      </Button>
                    </div>
                  ) : null}
                </div>

                {canManageConfig ? (
                  <div className="flex justify-end">
                    <Button type="submit" disabled={savingConfig}>
                      {savingConfig ? 'Publishing...' : 'Publish New Configuration Version'}
                    </Button>
                  </div>
                ) : null}
              </form>

              <div>
                <h3 className="mb-2 text-sm font-semibold">Configuration Version History</h3>
                {configData.configurationHistory.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No configuration history yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b text-muted-foreground">
                          <th className="py-2 pr-4">Version</th>
                          <th className="py-2 pr-4">Current</th>
                          <th className="py-2 pr-4">Effective From</th>
                          <th className="py-2 pr-4">Effective To</th>
                        </tr>
                      </thead>
                      <tbody>
                        {configData.configurationHistory.map((item) => (
                          <tr key={item.id} className="border-b last:border-b-0">
                            <td className="py-2 pr-4 font-mono">v{item.versionNumber}</td>
                            <td className="py-2 pr-4">
                              {item.isCurrent ? <Badge>Current</Badge> : 'Historical'}
                            </td>
                            <td className="py-2 pr-4">
                              {new Date(item.effectiveFrom).toLocaleString()}
                            </td>
                            <td className="py-2 pr-4">
                              {item.effectiveTo
                                ? new Date(item.effectiveTo).toLocaleString()
                                : 'Active'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Country Policy Versions</CardTitle>
              <CardDescription>
                Country-scoped policy snapshots linked to this country configuration.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {policies.length === 0 ? (
                <p className="text-sm text-muted-foreground">No policy versions published yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-2 pr-4">Code</th>
                        <th className="py-2 pr-4">Version</th>
                        <th className="py-2 pr-4">Title</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Content SHA Digest</th>
                      </tr>
                    </thead>
                    <tbody>
                      {policies.map((pol) => (
                        <tr key={pol.id} className="border-b last:border-b-0">
                          <td className="py-2 pr-4 font-mono font-medium">{pol.code}</td>
                          <td className="py-2 pr-4 font-mono">v{pol.versionNumber}</td>
                          <td className="py-2 pr-4">{pol.title}</td>
                          <td className="py-2 pr-4">
                            <Badge variant={pol.status === 'ACTIVE' ? 'default' : 'outline'}>
                              {pol.status}
                            </Badge>
                          </td>
                          <td className="py-2 pr-4 font-mono text-[11px] text-muted-foreground">
                            {pol.contentHash.slice(0, 16)}…
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {canManageConfig ? (
                <form
                  onSubmit={handleCreatePolicy}
                  className="grid gap-4 rounded-md border p-4 sm:grid-cols-2"
                >
                  <div className="sm:col-span-2 text-sm font-semibold">Create Policy Version</div>
                  <div>
                    <label htmlFor="policy-code" className="mb-1 block text-xs font-medium">
                      Policy Code
                    </label>
                    <Input
                      id="policy-code"
                      value={policyCode}
                      onChange={(e) => setPolicyCode(e.target.value.toUpperCase())}
                      placeholder="MEMBERSHIP_CHARTER"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="policy-status" className="mb-1 block text-xs font-medium">
                      Status
                    </label>
                    <select
                      id="policy-status"
                      value={policyStatus}
                      onChange={(e) =>
                        setPolicyStatus(e.target.value as 'DRAFT' | 'ACTIVE' | 'SUPERSEDED')
                      }
                      className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="DRAFT">DRAFT</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="policy-title" className="mb-1 block text-xs font-medium">
                      Title
                    </label>
                    <Input
                      id="policy-title"
                      value={policyTitle}
                      onChange={(e) => setPolicyTitle(e.target.value)}
                      placeholder="India Membership Charter 2026"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="policy-source" className="mb-1 block text-xs font-medium">
                      Policy Text / Reference (auto-hashed if digest empty)
                    </label>
                    <Input
                      id="policy-source"
                      value={policyDigestSource}
                      onChange={(e) => setPolicyDigestSource(e.target.value)}
                      placeholder="Optional text to compute SHA-256"
                    />
                  </div>
                  <div>
                    <label htmlFor="policy-hash" className="mb-1 block text-xs font-medium">
                      Content Hash (64+ hex chars)
                    </label>
                    <Input
                      id="policy-hash"
                      value={policyHash}
                      onChange={(e) => setPolicyHash(e.target.value)}
                      placeholder="64 hex SHA-256 characters"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end">
                    <Button type="submit" disabled={savingPolicy}>
                      {savingPolicy ? 'Creating...' : 'Create Policy Version'}
                    </Button>
                  </div>
                </form>
              ) : null}
            </CardContent>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={lifecycleAction !== null}
        title={
          lifecycleAction === 'deactivate'
            ? `Deactivate ${configData?.country.name ?? ''}?`
            : `Activate ${configData?.country.name ?? ''}?`
        }
        description={
          lifecycleAction === 'deactivate'
            ? 'Deactivation validates that no active memberships, locations, chapters, coordinator assignments, or open support cases exist in this country.'
            : 'Activate this country workspace.'
        }
        confirmLabel={lifecycleAction === 'deactivate' ? 'Deactivate' : 'Activate'}
        variant={lifecycleAction === 'deactivate' ? 'destructive' : 'default'}
        busy={lifecycleBusy}
        onConfirm={handleLifecycleConfirm}
        onCancel={() => setLifecycleAction(null)}
      />
    </AdminGuardShell>
  );
}
