'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type RegistrationApplicationItem } from '@gitpronet/types';
import { AdminGuardShell } from '@/components/admin/admin-guard-shell';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { ApiClientError } from '@/lib/admin-client';
import { API_BASE_URL } from '@/lib/auth-client';
import {
  approveAdminRegistration,
  fetchAdminRegistration,
  fetchAdminRegistrationDocumentDownloadUrl,
  rejectAdminRegistration,
  requestAdminRegistrationCorrection,
  startAdminRegistrationReview,
} from '@/lib/registrations-client';

const CORRECTION_FIELD_OPTIONS = [
  'fullName',
  'primaryLocationId',
  'pincode',
  'professionalGroup',
  'skills',
  'documents',
  'contacts',
] as const;

export default function AdminRegistrationDetailPage(): React.JSX.Element {
  const params = useParams<{ applicationId: string }>();
  const applicationId = params.applicationId;
  const { user } = useAuth();
  const permissions = user?.permissions ?? [];
  const canDecide = permissions.includes('registration:review:decide');

  const [app, setApp] = React.useState<RegistrationApplicationItem | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [decisionNotes, setDecisionNotes] = React.useState('');
  const [correctionFields, setCorrectionFields] = React.useState<string[]>(['documents']);
  const [confirmAction, setConfirmAction] = React.useState<'approve' | 'reject' | null>(null);

  const loadDetail = React.useCallback(async () => {
    if (!user || !permissions.includes('registration:review:read')) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminRegistration(applicationId);
      setApp(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load application details');
    } finally {
      setLoading(false);
    }
  }, [applicationId, user, permissions]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleStartReview = async (): Promise<void> => {
    if (!app) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await startAdminRegistrationReview(app.id);
      setApp(updated);
      setFeedback('Application moved to UNDER_REVIEW');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to start review');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestCorrection = async (): Promise<void> => {
    if (!app || decisionNotes.trim().length < 5 || correctionFields.length === 0) {
      setError('Provide correction notes (min 5 chars) and select at least one field');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await requestAdminRegistrationCorrection(app.id, {
        notes: decisionNotes.trim(),
        correctionFields,
      });
      setApp(updated);
      setDecisionNotes('');
      setFeedback('Corrections requested; applicant can update and resubmit');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to request corrections');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDecision = async (): Promise<void> => {
    if (!app || !confirmAction) return;
    if (confirmAction === 'reject' && decisionNotes.trim().length < 3) {
      setError('Rejection requires explanatory notes');
      return;
    }

    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated =
        confirmAction === 'approve'
          ? await approveAdminRegistration(app.id, {
              notes: decisionNotes.trim() || 'Verified and approved',
            })
          : await rejectAdminRegistration(app.id, {
              notes: decisionNotes.trim(),
            });
      setApp(updated);
      setConfirmAction(null);
      setDecisionNotes('');
      setFeedback(
        confirmAction === 'approve'
          ? `Approved! Created Membership ID ${updated.approvalMembershipId ?? 'N/A'}`
          : 'Application rejected',
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Decision failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDocument = async (documentId: string): Promise<void> => {
    if (!app) return;
    try {
      const { downloadUrl } = await fetchAdminRegistrationDocumentDownloadUrl(app.id, documentId);
      const fullUrl = downloadUrl.startsWith('http')
        ? downloadUrl
        : `${API_BASE_URL.replace(/\/api\/v1$/, '')}${downloadUrl}`;
      window.open(fullUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Download link generation failed');
    }
  };

  const canActOnStatus =
    app !== null && ['SUBMITTED', 'UNDER_REVIEW'].includes(app.status) && canDecide;

  return (
    <AdminGuardShell
      title={app ? `Review ${app.applicationNumber}` : 'Inspect Registration Application'}
      description="Inspect verified applicant profile, versioned consent evidence, scanned supporting documents, and issue final administrative decisions."
      requiredPermission="registration:review:read"
    >
      <div className="flex items-center justify-between">
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/registrations">Back to Review Queue</Link>
        </Button>
        {app ? <Badge variant="secondary">{app.status}</Badge> : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      {feedback ? (
        <div className="rounded-md border bg-muted px-4 py-3 text-sm text-foreground">
          {feedback}
        </div>
      ) : null}

      {loading || !app ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            {loading ? 'Loading application dossier...' : 'Application not found.'}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Applicant Dossier</CardTitle>
              <CardDescription>
                Country: {app.countryCode} ({app.countryName}) · Category: {app.membershipType} ·
                Language: {app.preferredLanguage.toUpperCase()}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm md:grid-cols-2">
              <div>
                <span className="text-muted-foreground">Full Name:</span>{' '}
                <strong>{app.fullName || 'N/A'}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Professional Group:</span>{' '}
                <strong>{app.professionalGroup || 'N/A'}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Location ID:</span>{' '}
                <code>{app.primaryLocationId || 'Unassigned'}</code>
              </div>
              <div>
                <span className="text-muted-foreground">Pincode:</span>{' '}
                <strong>{app.pincode || 'N/A'}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Skills:</span>{' '}
                <strong>{app.skills.join(', ') || 'None listed'}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Approved Membership ID:</span>{' '}
                <code>{app.approvalMembershipId || 'Pending approval'}</code>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Verified Contacts & Consents</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="flex flex-wrap gap-2">
                {app.contacts.map((c) => (
                  <Badge key={c.id} variant={c.verifiedAt ? 'default' : 'outline'}>
                    {c.contactType}: {c.valueNormalized} ({c.verifiedAt ? 'Verified' : 'Unverified'}
                    )
                  </Badge>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {app.consents.map((consent) => (
                  <Badge key={consent.id} variant={consent.granted ? 'secondary' : 'outline'}>
                    {consent.consentScope} v{consent.versionNumber}:{' '}
                    {consent.granted ? 'Accepted' : 'Declined'}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Supporting Documents</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {app.documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <strong>{doc.fileName}</strong>
                      <Badge variant="outline">{doc.documentType}</Badge>
                      <Badge variant={doc.scanStatus === 'CLEAN' ? 'default' : 'warning'}>
                        {doc.scanStatus}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Detected MIME: {doc.detectedMimeType ?? doc.declaredMimeType} · SHA-256:{' '}
                      {doc.sha256 ? `${doc.sha256.slice(0, 16)}...` : 'N/A'}
                    </p>
                  </div>
                  {doc.uploadStatus === 'UPLOADED' && doc.scanStatus === 'CLEAN' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleDownloadDocument(doc.id)}
                    >
                      Download
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Download locked ({doc.scanStatus})
                    </span>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          {canActOnStatus ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Reviewer Decision Panel</CardTitle>
                <CardDescription>
                  Approving atomically provisions Membership, MembershipIdentifier,
                  MembershipProfile, MembershipEntitlement, and RoleAssignment inside PostgreSQL.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {app.status === 'SUBMITTED' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleStartReview()}
                  >
                    Mark Under Review
                  </Button>
                ) : null}

                <label className="block space-y-1 text-sm">
                  <span className="font-medium">Reviewer Notes / Decision Reason</span>
                  <Input
                    value={decisionNotes}
                    onChange={(e) => setDecisionNotes(e.target.value)}
                    placeholder="Enter verification outcome, correction instructions, or rejection reason..."
                  />
                </label>

                <div className="space-y-2 text-xs">
                  <span className="font-medium">Fields needing correction (if returning):</span>
                  <div className="flex flex-wrap gap-3">
                    {CORRECTION_FIELD_OPTIONS.map((f) => (
                      <label key={f} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={correctionFields.includes(f)}
                          onChange={(e) =>
                            setCorrectionFields((prev) =>
                              e.target.checked ? [...prev, f] : prev.filter((x) => x !== f),
                            )
                          }
                        />
                        <span>{f}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void handleRequestCorrection()}
                  >
                    Request Corrections
                  </Button>
                  <Button type="button" disabled={busy} onClick={() => setConfirmAction('approve')}>
                    Approve & Create Membership
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => setConfirmAction('reject')}
                  >
                    Reject Application
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'approve'
            ? 'Approve Application & Issue Membership'
            : 'Reject Registration Application'
        }
        description={
          confirmAction === 'approve'
            ? 'This will atomically create the official Membership record, immutable MembershipIdentifier, and RoleAssignment.'
            : 'Rejecting transitions this application to terminal REJECTED status.'
        }
        confirmLabel={confirmAction === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
        variant={confirmAction === 'approve' ? 'default' : 'destructive'}
        busy={busy}
        onConfirm={() => void handleConfirmDecision()}
        onCancel={() => setConfirmAction(null)}
      />
    </AdminGuardShell>
  );
}
