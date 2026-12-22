'use client';

import * as React from 'react';
import {
  type RegistrationApplicationItem,
  type RegistrationContactChallengeResponse,
  type RegistrationContactStatusItem,
  type RegistrationCountryEligibilityOption,
} from '@gitpronet/types';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { ApiClientError } from '@/lib/admin-client';
import { API_BASE_URL, getOidcLoginUrl } from '@/lib/auth-client';
import {
  computeSha256Hex,
  createRegistrationDraft,
  deleteRegistrationDocument,
  fetchMyContacts,
  fetchMyRegistration,
  fetchMyRegistrations,
  fetchRegistrationCountries,
  fetchRegistrationDocumentDownloadUrl,
  fetchRegistrationInclusionCategories,
  fetchRegistrationLocations,
  finalizeRegistrationDocumentUpload,
  initiateRegistrationDocumentUpload,
  recordRegistrationConsents,
  type RegistrationInclusionOption,
  type RegistrationLocationOption,
  requestContactOtp,
  submitRegistrationApplication,
  updateRegistrationDraft,
  uploadToSignedUrl,
  verifyContactOtp,
  withdrawRegistrationApplication,
} from '@/lib/registrations-client';

const STEPS = [
  { id: 'country', label: '1. Country & Application' },
  { id: 'contacts', label: '2. Contact Verification' },
  { id: 'profile', label: '3. Profile & Geography' },
  { id: 'consents', label: '4. Consents & Declarations' },
  { id: 'documents', label: '5. Supporting Documents' },
  { id: 'review', label: '6. Review & Submit' },
] as const;

type StepId = (typeof STEPS)[number]['id'];

function statusBadgeVariant(
  status: string,
): 'default' | 'secondary' | 'outline' | 'destructive' | 'warning' {
  if (status === 'APPROVED' || status === 'CLEAN') return 'default';
  if (status === 'SUBMITTED' || status === 'UNDER_REVIEW') return 'secondary';
  if (status === 'NEEDS_CORRECTION' || status === 'PENDING_SCAN') return 'warning';
  if (status === 'REJECTED' || status === 'INFECTED' || status === 'SCAN_FAILED')
    return 'destructive';
  return 'outline';
}

export default function RegisterPage(): React.JSX.Element {
  const { loading: authLoading, user, refreshSession } = useAuth();

  const [step, setStep] = React.useState<StepId>('country');
  const [countries, setCountries] = React.useState<RegistrationCountryEligibilityOption[]>([]);
  const [applications, setApplications] = React.useState<RegistrationApplicationItem[]>([]);
  const [activeApp, setActiveApp] = React.useState<RegistrationApplicationItem | null>(null);
  const [contacts, setContacts] = React.useState<RegistrationContactStatusItem[]>([]);
  const [locations, setLocations] = React.useState<RegistrationLocationOption[]>([]);
  const [inclusionCategories, setInclusionCategories] = React.useState<
    RegistrationInclusionOption[]
  >([]);

  const [loadingPage, setLoadingPage] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [conflictStale, setConflictStale] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  // Start new draft fields
  const [newCountryId, setNewCountryId] = React.useState('');
  const [newMembershipType, setNewMembershipType] = React.useState<'PROFESSIONAL' | 'STUDENT'>(
    'PROFESSIONAL',
  );
  const [newLanguage, setNewLanguage] = React.useState('en');

  // Contact OTP fields
  const [emailInput, setEmailInput] = React.useState('');
  const [emailChallenge, setEmailChallenge] =
    React.useState<RegistrationContactChallengeResponse | null>(null);
  const [emailOtp, setEmailOtp] = React.useState('');

  const [phoneInput, setPhoneInput] = React.useState('');
  const [phoneChallenge, setPhoneChallenge] =
    React.useState<RegistrationContactChallengeResponse | null>(null);
  const [phoneOtp, setPhoneOtp] = React.useState('');

  // Editable draft form state
  const [membershipType, setMembershipType] = React.useState<'PROFESSIONAL' | 'STUDENT'>(
    'PROFESSIONAL',
  );
  const [preferredLanguage, setPreferredLanguage] = React.useState('en');
  const [fullName, setFullName] = React.useState('');
  const [primaryLocationId, setPrimaryLocationId] = React.useState('');
  const [pincode, setPincode] = React.useState('');
  const [professionalGroup, setProfessionalGroup] = React.useState<
    'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT' | ''
  >('');
  const [skillsText, setSkillsText] = React.useState('');
  const [experienceYears, setExperienceYears] = React.useState('');
  const [availabilityStatus, setAvailabilityStatus] = React.useState('');
  const [eligibilityAnswers, setEligibilityAnswers] = React.useState<Record<string, unknown>>({});
  const [countrySpecificData, setCountrySpecificData] = React.useState<Record<string, unknown>>({});
  const [applicantNotes, setApplicantNotes] = React.useState('');
  const [inclusionGenderId, setInclusionGenderId] = React.useState('');
  const [inclusionCommunityId, setInclusionCommunityId] = React.useState('');
  const [inclusionSubgroupId, setInclusionSubgroupId] = React.useState('');

  // Consents state
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  const [privacyAccepted, setPrivacyAccepted] = React.useState(false);
  const [inclusionConsent, setInclusionConsent] = React.useState(false);
  const [emailCampaignConsent, setEmailCampaignConsent] = React.useState(false);
  const [smsCampaignConsent, setSmsCampaignConsent] = React.useState(false);
  const [inAppCampaignConsent, setInAppCampaignConsent] = React.useState(true);

  // Document upload state
  const [docType, setDocType] = React.useState('GOVERNMENT_ID');
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [replaceDocId, setReplaceDocId] = React.useState<string>('');

  // Withdraw dialog
  const [withdrawOpen, setWithdrawOpen] = React.useState(false);
  const [withdrawReason, setWithdrawReason] = React.useState('');

  const idempotencyKeyRef = React.useRef<string>('');

  const hydrateFromApplication = React.useCallback((app: RegistrationApplicationItem) => {
    setActiveApp(app);
    setMembershipType(app.membershipType);
    setPreferredLanguage(app.preferredLanguage);
    setFullName(app.fullName ?? '');
    setPrimaryLocationId(app.primaryLocationId ?? '');
    setPincode(app.pincode ?? '');
    setProfessionalGroup(app.professionalGroup ?? '');
    setSkillsText(app.skills.join(', '));
    setExperienceYears(app.experienceYears !== null ? String(app.experienceYears) : '');
    setAvailabilityStatus(app.availabilityStatus ?? '');
    setEligibilityAnswers(app.eligibilityAnswers ?? {});
    setCountrySpecificData(app.countrySpecificData ?? {});
    setApplicantNotes(app.applicantNotes ?? '');

    const latestGranted = (scope: string) => {
      const matches = app.consents.filter((c) => c.consentScope === scope);
      return matches.length > 0 ? Boolean(matches[matches.length - 1]?.granted) : false;
    };
    setTermsAccepted(latestGranted('MEMBERSHIP_TERMS'));
    setPrivacyAccepted(latestGranted('PRIVACY_POLICY'));
    setInclusionConsent(latestGranted('INCLUSION_REPORTING'));
    setEmailCampaignConsent(latestGranted('EMAIL_CAMPAIGN'));
    setSmsCampaignConsent(latestGranted('SMS_CAMPAIGN'));
    setInAppCampaignConsent(latestGranted('IN_APP_CAMPAIGN'));
    setConflictStale(false);
    idempotencyKeyRef.current = `sub-${app.id}-v${app.version}-${Date.now()}`;
  }, []);

  const loadInitialData = React.useCallback(async () => {
    setLoadingPage(true);
    setError(null);
    try {
      const countryList = await fetchRegistrationCountries();
      setCountries(countryList);
      if (countryList.length > 0 && !newCountryId) {
        setNewCountryId(countryList[0]!.id);
        setNewLanguage(countryList[0]!.supportedLanguages[0] ?? 'en');
      }

      if (user) {
        const [myApps, myContacts] = await Promise.all([fetchMyRegistrations(), fetchMyContacts()]);
        setApplications(myApps);
        setContacts(myContacts);
        const resumable =
          myApps.find((a) =>
            ['DRAFT', 'IN_PROGRESS', 'PENDING_SUBMISSION', 'NEEDS_CORRECTION'].includes(a.status),
          ) ?? myApps[0];
        if (resumable) {
          hydrateFromApplication(resumable);
        }
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load registration data');
    } finally {
      setLoadingPage(false);
    }
  }, [user, hydrateFromApplication, newCountryId]);

  React.useEffect(() => {
    if (!authLoading) {
      void loadInitialData();
    }
  }, [authLoading, loadInitialData]);

  React.useEffect(() => {
    if (!activeApp?.countryId) return;
    void Promise.all([
      fetchRegistrationLocations(activeApp.countryId),
      fetchRegistrationInclusionCategories(activeApp.countryId),
    ])
      .then(([locs, inc]) => {
        setLocations(locs);
        setInclusionCategories(inc);
      })
      .catch(() => {
        // Ignore transient lookup errors cleanly
      });
  }, [activeApp?.countryId]);

  const activeCountryOption = React.useMemo(
    () => countries.find((c) => c.id === activeApp?.countryId) ?? null,
    [countries, activeApp?.countryId],
  );

  const isEditable =
    activeApp !== null &&
    ['DRAFT', 'IN_PROGRESS', 'PENDING_SUBMISSION', 'NEEDS_CORRECTION'].includes(activeApp.status);

  const refreshActiveApp = async (appId: string): Promise<void> => {
    const [fresh, all, freshContacts] = await Promise.all([
      fetchMyRegistration(appId),
      fetchMyRegistrations(),
      fetchMyContacts(),
    ]);
    setApplications(all);
    setContacts(freshContacts);
    hydrateFromApplication(fresh);
  };

  const handleStartDraft = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!newCountryId) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const created = await createRegistrationDraft({
        countryId: newCountryId,
        membershipType: newMembershipType,
        preferredLanguage: newLanguage,
      });
      await refreshActiveApp(created.id);
      setStep('contacts');
      setFeedback(`Started draft application ${created.applicationNumber}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to start registration');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async (contactType: 'EMAIL' | 'PHONE'): Promise<void> => {
    const value = contactType === 'EMAIL' ? emailInput.trim() : phoneInput.trim();
    if (!value) {
      setError(
        contactType === 'EMAIL'
          ? 'Enter a valid email address first'
          : 'Enter a valid E.164 phone number (e.g. +919876543210)',
      );
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const challenge = await requestContactOtp({ contactType, value });
      if (contactType === 'EMAIL') {
        setEmailChallenge(challenge);
      } else {
        setPhoneChallenge(challenge);
      }
      setFeedback(
        challenge.deliveryStatus === 'SENT'
          ? `Verification code sent to ${challenge.maskedDestination} via ${challenge.deliveryProvider}`
          : `OTP challenge created (${challenge.deliveryProvider}); verify using your out-of-band development delivery provider.`,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to request verification OTP');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (contactType: 'EMAIL' | 'PHONE'): Promise<void> => {
    const challenge = contactType === 'EMAIL' ? emailChallenge : phoneChallenge;
    const otpCode = contactType === 'EMAIL' ? emailOtp.trim() : phoneOtp.trim();
    if (!challenge || !otpCode) {
      setError('Request an OTP challenge and enter the 6-digit code first');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await verifyContactOtp({ challengeId: challenge.challengeId, otpCode });
      if (contactType === 'EMAIL') {
        setEmailChallenge(null);
        setEmailOtp('');
      } else {
        setPhoneChallenge(null);
        setPhoneOtp('');
      }
      if (activeApp) {
        await refreshActiveApp(activeApp.id);
      } else {
        setContacts(await fetchMyContacts());
      }
      setFeedback(`${contactType === 'EMAIL' ? 'Email' : 'Mobile number'} verified successfully`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invalid or expired OTP code');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDraft = async (markPendingSubmission = false): Promise<boolean> => {
    if (!activeApp || !isEditable) return false;
    setBusy(true);
    setError(null);
    setFeedback(null);
    setConflictStale(false);
    try {
      const updated = await updateRegistrationDraft(activeApp.id, {
        version: activeApp.version,
        membershipType,
        preferredLanguage,
        ...(fullName.trim() ? { fullName: fullName.trim() } : {}),
        primaryLocationId: primaryLocationId || null,
        pincode: pincode.trim() || null,
        professionalGroup: professionalGroup || null,
        skills: skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        experienceYears: experienceYears ? Number(experienceYears) : null,
        availabilityStatus: availabilityStatus.trim() || null,
        eligibilityAnswers,
        countrySpecificData,
        applicantNotes: applicantNotes.trim() || null,
        ...(inclusionConsent
          ? {
              inclusionDraft: {
                genderCategoryId: inclusionGenderId || null,
                communityCategoryId: inclusionCommunityId || null,
                communitySubgroupId: inclusionSubgroupId || null,
              },
            }
          : {}),
        markPendingSubmission,
      });
      hydrateFromApplication(updated);
      setApplications((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setFeedback(`Draft saved (version ${updated.version})`);
      return true;
    } catch (err) {
      if (err instanceof ApiClientError && err.statusCode === 409) {
        setConflictStale(true);
      }
      setError(err instanceof ApiClientError ? err.message : 'Failed to save draft');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleRecordConsents = async (): Promise<void> => {
    if (!activeApp) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const terms = activeCountryOption?.terms ?? [];
      const membershipTerm = terms.find((t) => t.termsType === 'MEMBERSHIP_TERMS');
      const privacyTerm = terms.find((t) => t.termsType === 'PRIVACY_NOTICE');

      const updated = await recordRegistrationConsents(activeApp.id, {
        version: activeApp.version,
        acceptances: [
          {
            consentScope: 'MEMBERSHIP_TERMS',
            membershipTermsId: membershipTerm?.id ?? null,
            granted: termsAccepted,
          },
          {
            consentScope: 'PRIVACY_POLICY',
            membershipTermsId: privacyTerm?.id ?? null,
            granted: privacyAccepted,
          },
          {
            consentScope: 'INCLUSION_REPORTING',
            granted: inclusionConsent,
          },
          {
            consentScope: 'EMAIL_CAMPAIGN',
            granted: emailCampaignConsent,
          },
          {
            consentScope: 'SMS_CAMPAIGN',
            granted: smsCampaignConsent,
          },
          {
            consentScope: 'IN_APP_CAMPAIGN',
            granted: inAppCampaignConsent,
          },
        ],
      });
      hydrateFromApplication(updated);
      setFeedback('Consent decisions recorded immutably');
    } catch (err) {
      if (err instanceof ApiClientError && err.statusCode === 409) setConflictStale(true);
      setError(err instanceof ApiClientError ? err.message : 'Failed to record consents');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadDocument = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!activeApp || !selectedFile) {
      setError('Select a PDF, JPEG, PNG, or WEBP file first');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const presigned = await initiateRegistrationDocumentUpload(activeApp.id, {
        version: activeApp.version,
        documentType: docType,
        fileName: selectedFile.name,
        declaredMimeType: selectedFile.type as
          'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp',
        sizeBytes: selectedFile.size,
        ...(replaceDocId ? { replaceDocumentId: replaceDocId } : {}),
      });
      await uploadToSignedUrl(presigned.uploadUrl, selectedFile, presigned.requiredHeaders);
      const sha256 = await computeSha256Hex(selectedFile);
      const finalized = await finalizeRegistrationDocumentUpload(
        activeApp.id,
        presigned.document.id,
        sha256,
      );
      setSelectedFile(null);
      setReplaceDocId('');
      await refreshActiveApp(activeApp.id);
      setFeedback(`Uploaded ${finalized.fileName} (scan status: ${finalized.scanStatus})`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Document upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDocument = async (documentId: string): Promise<void> => {
    if (!activeApp) return;
    try {
      const { downloadUrl } = await fetchRegistrationDocumentDownloadUrl(activeApp.id, documentId);
      const fullUrl = downloadUrl.startsWith('http')
        ? downloadUrl
        : `${API_BASE_URL.replace(/\/api\/v1$/, '')}${downloadUrl}`;
      window.open(fullUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to generate download link');
    }
  };

  const handleDeleteDocument = async (documentId: string): Promise<void> => {
    if (!activeApp) return;
    setBusy(true);
    setError(null);
    try {
      await deleteRegistrationDocument(activeApp.id, documentId);
      await refreshActiveApp(activeApp.id);
      setFeedback('Document removed');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to remove document');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitApplication = async (): Promise<void> => {
    if (!activeApp) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const savedOk = await handleSaveDraft(true);
      if (!savedOk) {
        return;
      }
      const latest = await fetchMyRegistration(activeApp.id);
      const submitted = await submitRegistrationApplication(latest.id, {
        version: latest.version,
        idempotencyKey: idempotencyKeyRef.current || `sub-${latest.id}-v${latest.version}`,
      });
      await refreshActiveApp(submitted.id);
      await refreshSession();
      setFeedback(`Application ${submitted.applicationNumber} submitted for verification review`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Submission validation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawConfirm = async (): Promise<void> => {
    if (!activeApp || withdrawReason.trim().length < 3) {
      setError('Enter a withdrawal reason (at least 3 characters)');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const withdrawn = await withdrawRegistrationApplication(activeApp.id, {
        version: activeApp.version,
        reason: withdrawReason.trim(),
      });
      setWithdrawOpen(false);
      setWithdrawReason('');
      await refreshActiveApp(withdrawn.id);
      setFeedback(`Application ${withdrawn.applicationNumber} withdrawn`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to withdraw application');
    } finally {
      setBusy(false);
    }
  };

  const requiredContactTypes = activeApp?.requirementSnapshot?.requiredContactTypes ?? [
    'EMAIL',
    'PHONE',
  ];
  const emailVerified = contacts.some((c) => c.contactType === 'EMAIL' && c.verifiedAt !== null);
  const phoneVerified = contacts.some((c) => c.contactType === 'PHONE' && c.verifiedAt !== null);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div>
          <Badge variant="outline">Phase 5 · Member Onboarding</Badge>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
            Membership Registration
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Resumable GITProNet registration under country-pinned requirements, verified contacts,
            and administrative review.
          </p>
        </div>
        {activeApp ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{activeApp.applicationNumber}</Badge>
            <Badge variant={statusBadgeVariant(activeApp.status)}>{activeApp.status}</Badge>
            <Badge variant="outline">v{activeApp.version}</Badge>
          </div>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>{error}</span>
          {conflictStale && activeApp ? (
            <Button size="sm" variant="outline" onClick={() => void refreshActiveApp(activeApp.id)}>
              Reload Latest Draft
            </Button>
          ) : null}
        </div>
      ) : null}

      {feedback ? (
        <div className="rounded-md border bg-muted px-4 py-3 text-sm text-foreground">
          {feedback}
        </div>
      ) : null}

      {activeApp?.status === 'NEEDS_CORRECTION' ? (
        <Card className="border-amber-500/50 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="text-base">Corrections Requested by Reviewer</CardTitle>
            <CardDescription>{activeApp.correctionNotes}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <nav aria-label="Registration steps" className="flex flex-wrap gap-2">
        {STEPS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={item.id !== 'country' && !activeApp}
            onClick={() => setStep(item.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              step === item.id
                ? 'bg-primary text-primary-foreground'
                : 'border bg-card text-muted-foreground hover:text-foreground disabled:opacity-40'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {step === 'country' ? (
        <div className="space-y-6">
          {!authLoading && !user ? (
            <Card>
              <CardHeader>
                <CardTitle>Sign In to Start or Resume Registration</CardTitle>
                <CardDescription>
                  Authenticate through OpenID Connect to bind your registration safely to your
                  global Person identity.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild>
                  <a href={getOidcLoginUrl('/register')}>Sign In with OpenID Connect</a>
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {user && applications.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Your Saved & Submitted Applications</CardTitle>
                <CardDescription>
                  Resume an incomplete draft or inspect the review status of a submitted
                  application.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {applications.map((app) => (
                  <div
                    key={app.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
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
                      <p className="mt-1 text-xs text-muted-foreground">
                        Last saved: {new Date(app.lastSavedAt).toLocaleString()}
                        {app.approvalMembershipId
                          ? ` · Approved Membership ID: ${app.approvalMembershipId}`
                          : ''}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={activeApp?.id === app.id ? 'default' : 'outline'}
                      onClick={() => {
                        hydrateFromApplication(app);
                        setStep(
                          [
                            'SUBMITTED',
                            'UNDER_REVIEW',
                            'APPROVED',
                            'REJECTED',
                            'WITHDRAWN',
                          ].includes(app.status)
                            ? 'review'
                            : 'contacts',
                        );
                      }}
                    >
                      {activeApp?.id === app.id ? 'Active' : 'Resume / View'}
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Country Eligibility & New Application</CardTitle>
              <CardDescription>
                Select an active country to inspect applicable policy terms, languages, and start a
                new draft if you do not already have an open application there.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {loadingPage ? (
                <p className="text-sm text-muted-foreground">Loading eligible countries...</p>
              ) : (
                <form onSubmit={(e) => void handleStartDraft(e)} className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-3">
                    <label className="space-y-1 text-sm">
                      <span className="font-medium">Country</span>
                      <select
                        value={newCountryId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setNewCountryId(id);
                          const c = countries.find((item) => item.id === id);
                          if (c && c.supportedLanguages[0]) {
                            setNewLanguage(c.supportedLanguages[0]);
                          }
                        }}
                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        {countries.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-medium">Participation Category</span>
                      <select
                        value={newMembershipType}
                        onChange={(e) =>
                          setNewMembershipType(e.target.value as 'PROFESSIONAL' | 'STUDENT')
                        }
                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        <option value="PROFESSIONAL">Professional</option>
                        <option value="STUDENT">Student (Separate Category)</option>
                      </select>
                    </label>
                    <label className="space-y-1 text-sm">
                      <span className="font-medium">Preferred Language</span>
                      <select
                        value={newLanguage}
                        onChange={(e) => setNewLanguage(e.target.value)}
                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                      >
                        {(
                          countries.find((c) => c.id === newCountryId)?.supportedLanguages ?? ['en']
                        ).map((lang) => (
                          <option key={lang} value={lang}>
                            {lang.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {user ? (
                    <Button type="submit" disabled={busy || !newCountryId}>
                      Start New Draft
                    </Button>
                  ) : null}
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {step === 'contacts' && activeApp ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Verified Contact Channels</CardTitle>
            <CardDescription>
              Required channels for {activeApp.countryCode}: {requiredContactTypes.join(', ')}.
              Verified contacts cannot belong to another Person.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap gap-3">
              <Badge variant={emailVerified ? 'default' : 'warning'}>
                Email: {emailVerified ? 'Verified' : 'Pending Verification'}
              </Badge>
              <Badge variant={phoneVerified ? 'default' : 'warning'}>
                Mobile Phone: {phoneVerified ? 'Verified' : 'Pending Verification'}
              </Badge>
            </div>

            {contacts.length > 0 ? (
              <div className="space-y-2 rounded-md border p-3 text-xs">
                {contacts.map((c) => (
                  <div key={c.id} className="flex items-center justify-between">
                    <span>
                      <strong>{c.contactType}</strong>: {c.valueNormalized}
                    </span>
                    <Badge variant={c.verifiedAt ? 'default' : 'outline'}>
                      {c.verifiedAt ? 'Verified' : 'Unverified'}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-3 rounded-md border p-4">
                <h3 className="font-semibold">Verify Email Address</h3>
                <Input
                  type="email"
                  placeholder="member@example.org"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleRequestOtp('EMAIL')}
                >
                  Send Email OTP
                </Button>
                {emailChallenge ? (
                  <div className="space-y-2 pt-2">
                    <Input
                      placeholder="6-digit OTP code"
                      value={emailOtp}
                      onChange={(e) => setEmailOtp(e.target.value)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleVerifyOtp('EMAIL')}
                    >
                      Verify Email OTP
                    </Button>
                  </div>
                ) : null}
              </div>

              <div className="space-y-3 rounded-md border p-4">
                <h3 className="font-semibold">Verify Mobile Number (E.164)</h3>
                <Input
                  placeholder="+919876543210"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleRequestOtp('PHONE')}
                >
                  Send Mobile OTP
                </Button>
                {phoneChallenge ? (
                  <div className="space-y-2 pt-2">
                    <Input
                      placeholder="6-digit OTP code"
                      value={phoneOtp}
                      onChange={(e) => setPhoneOtp(e.target.value)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleVerifyOtp('PHONE')}
                    >
                      Verify Mobile OTP
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="button" onClick={() => setStep('profile')}>
                Continue to Profile
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {step === 'profile' && activeApp ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Personal, Location & Country Requirements</CardTitle>
            <CardDescription>
              Pinned to policy version snapshot v
              {activeCountryOption?.activePolicyVersion?.versionNumber ?? 1}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Full Legal Name *</span>
                <Input
                  value={fullName}
                  disabled={!isEditable}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                />
              </label>

              <label className="space-y-1 text-sm">
                <span className="font-medium">Preferred Language *</span>
                <select
                  value={preferredLanguage}
                  disabled={!isEditable}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                >
                  {(activeApp.requirementSnapshot?.supportedLanguages ?? ['en']).map((lang) => (
                    <option key={lang} value={lang}>
                      {lang.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-sm">
                <span className="font-medium">Primary Geographic Locality *</span>
                <select
                  value={primaryLocationId}
                  disabled={!isEditable}
                  onChange={(e) => setPrimaryLocationId(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                >
                  <option value="">Select locality...</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      [{loc.level}] {loc.name} ({loc.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-sm">
                <span className="font-medium">Pincode / Postal Code</span>
                <Input
                  value={pincode}
                  disabled={!isEditable}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="560001"
                />
              </label>

              <label className="space-y-1 text-sm">
                <span className="font-medium">Membership Category</span>
                <select
                  value={membershipType}
                  disabled={!isEditable}
                  onChange={(e) => setMembershipType(e.target.value as 'PROFESSIONAL' | 'STUDENT')}
                  className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                >
                  <option value="PROFESSIONAL">Professional</option>
                  <option value="STUDENT">Student</option>
                </select>
              </label>

              {membershipType === 'PROFESSIONAL' ? (
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Professional Group *</span>
                  <select
                    value={professionalGroup}
                    disabled={!isEditable}
                    onChange={(e) =>
                      setProfessionalGroup(
                        e.target.value as
                          'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT' | '',
                      )
                    }
                    className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    <option value="">Select professional group...</option>
                    <option value="TECHNOLOGY_AND_AI">Technology and AI</option>
                    <option value="DATA_AND_MANAGEMENT">Data and Management</option>
                    <option value="JANMITRA_SUPPORT">JanMitra Support</option>
                  </select>
                </label>
              ) : null}

              <label className="space-y-1 text-sm">
                <span className="font-medium">Skills (comma separated)</span>
                <Input
                  value={skillsText}
                  disabled={!isEditable}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="TypeScript, Community Outreach"
                />
              </label>

              <label className="space-y-1 text-sm">
                <span className="font-medium">Years of Experience</span>
                <Input
                  type="number"
                  min={0}
                  max={80}
                  value={experienceYears}
                  disabled={!isEditable}
                  onChange={(e) => setExperienceYears(e.target.value)}
                />
              </label>
            </div>

            {activeApp.requirementSnapshot?.eligibilityQuestions.length ? (
              <div className="space-y-3 rounded-md border p-4">
                <h3 className="text-sm font-semibold">Country Eligibility Questions</h3>
                {activeApp.requirementSnapshot.eligibilityQuestions.map((q) => (
                  <div key={q.key} className="space-y-1 text-sm">
                    <span className="font-medium">
                      {q.label}
                      {q.required ? ' *' : ''}
                    </span>
                    {q.type === 'boolean' ? (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="checkbox"
                          disabled={!isEditable}
                          checked={Boolean(eligibilityAnswers[q.key])}
                          onChange={(e) =>
                            setEligibilityAnswers((prev) => ({
                              ...prev,
                              [q.key]: e.target.checked,
                            }))
                          }
                        />
                        <span className="text-xs text-muted-foreground">Yes, I confirm</span>
                      </div>
                    ) : (
                      <Input
                        disabled={!isEditable}
                        value={String(eligibilityAnswers[q.key] ?? '')}
                        onChange={(e) =>
                          setEligibilityAnswers((prev) => ({
                            ...prev,
                            [q.key]: e.target.value,
                          }))
                        }
                      />
                    )}
                  </div>
                ))}
              </div>
            ) : null}

            {activeApp.requirementSnapshot?.countryFieldSchema.length ? (
              <div className="grid gap-4 rounded-md border p-4 md:grid-cols-2">
                {activeApp.requirementSnapshot.countryFieldSchema.map((field) => (
                  <label key={field.key} className="space-y-1 text-sm">
                    <span className="font-medium">
                      {field.label}
                      {field.required ? ' *' : ''}
                    </span>
                    <Input
                      disabled={!isEditable}
                      value={String(countrySpecificData[field.key] ?? '')}
                      onChange={(e) =>
                        setCountrySpecificData((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            ) : null}

            {inclusionCategories.length > 0 ? (
              <div className="space-y-3 rounded-md border p-4">
                <h3 className="text-sm font-semibold">
                  Optional Inclusion Declaration (Restricted Access)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Stored only when Inclusion Reporting consent is granted in Step 4.
                </p>
                <div className="grid gap-3 md:grid-cols-3">
                  <select
                    aria-label="Optional gender category"
                    disabled={!isEditable}
                    value={inclusionGenderId}
                    onChange={(e) => setInclusionGenderId(e.target.value)}
                    className="h-9 rounded-md border border-input bg-card px-2 text-xs"
                  >
                    <option value="">Gender (Optional)</option>
                    {inclusionCategories
                      .filter((c) => c.categoryType === 'GENDER')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                  </select>
                  <select
                    aria-label="Optional community category"
                    disabled={!isEditable}
                    value={inclusionCommunityId}
                    onChange={(e) => setInclusionCommunityId(e.target.value)}
                    className="h-9 rounded-md border border-input bg-card px-2 text-xs"
                  >
                    <option value="">Community Category (Optional)</option>
                    {inclusionCategories
                      .filter((c) => c.categoryType === 'COMMUNITY')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                  </select>
                  <select
                    aria-label="Optional community subgroup"
                    disabled={!isEditable}
                    value={inclusionSubgroupId}
                    onChange={(e) => setInclusionSubgroupId(e.target.value)}
                    className="h-9 rounded-md border border-input bg-card px-2 text-xs"
                  >
                    <option value="">Subgroup (Optional)</option>
                    {inclusionCategories
                      .filter((c) => c.categoryType === 'MINORITY_SUBGROUP')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy || !isEditable}
                onClick={() => void handleSaveDraft(false)}
              >
                Save Progress
              </Button>
              <Button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (isEditable) {
                    const ok = await handleSaveDraft(false);
                    if (!ok) return;
                  }
                  setStep('consents');
                }}
              >
                Save & Continue to Consents
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {step === 'consents' && activeApp ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Versioned Declarations & Consents</CardTitle>
            <CardDescription>
              Mandatory terms must be accepted before submission. Each consent acceptance records an
              immutable hash and policy version.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {(activeCountryOption?.terms ?? []).map((term) => (
              <div key={term.id} className="space-y-2 rounded-md border p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{term.title}</h3>
                  <Badge variant="outline">{term.termsType}</Badge>
                </div>
                <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs text-muted-foreground">
                  {term.bodyMarkdown}
                </pre>
              </div>
            ))}

            <div className="space-y-3 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!isEditable}
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                />
                <span>I accept the Membership Terms *</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!isEditable}
                  checked={privacyAccepted}
                  onChange={(e) => setPrivacyAccepted(e.target.checked)}
                />
                <span>I acknowledge and accept the Privacy Notice *</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!isEditable}
                  checked={inclusionConsent}
                  onChange={(e) => setInclusionConsent(e.target.checked)}
                />
                <span>Optional: Consent to restricted Inclusion Reporting data</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!isEditable}
                  checked={emailCampaignConsent}
                  onChange={(e) => setEmailCampaignConsent(e.target.checked)}
                />
                <span>Optional: Receive campaign updates via Email</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!isEditable}
                  checked={smsCampaignConsent}
                  onChange={(e) => setSmsCampaignConsent(e.target.checked)}
                />
                <span>Optional: Receive campaign updates via SMS</span>
              </label>
            </div>

            <div className="flex flex-wrap justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy || !isEditable}
                onClick={() => void handleRecordConsents()}
              >
                Record Consents
              </Button>
              <Button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (isEditable) {
                    await handleRecordConsents();
                  }
                  setStep('documents');
                }}
              >
                Continue to Documents
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {step === 'documents' && activeApp ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Supporting Documents</CardTitle>
            <CardDescription>
              Required documents:{' '}
              {(activeApp.requirementSnapshot?.requiredDocumentTypes ?? []).join(', ') || 'None'}.
              Allowed formats: PDF, JPEG, PNG, WEBP.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {isEditable ? (
              <form
                onSubmit={(e) => void handleUploadDocument(e)}
                className="grid gap-4 rounded-md border p-4 md:grid-cols-3"
              >
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Document Type</span>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    {Array.from(
                      new Set([
                        ...(activeApp.requirementSnapshot?.requiredDocumentTypes ?? [
                          'GOVERNMENT_ID',
                        ]),
                        'QUALIFICATION_PROOF',
                        'STUDENT_ID',
                      ]),
                    ).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-sm">
                  <span className="font-medium">Select File</span>
                  <Input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  />
                </label>

                <div className="flex items-end">
                  <Button type="submit" disabled={busy || !selectedFile} className="w-full">
                    Upload & Scan Document
                  </Button>
                </div>
              </form>
            ) : null}

            <div className="space-y-3">
              {activeApp.documents.filter((d) => d.uploadStatus !== 'DELETED').length === 0 ? (
                <p className="text-sm text-muted-foreground">No documents uploaded yet.</p>
              ) : (
                activeApp.documents
                  .filter((d) => d.uploadStatus !== 'DELETED' && d.uploadStatus !== 'SUPERSEDED')
                  .map((doc) => (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{doc.fileName}</span>
                          <Badge variant="outline">{doc.documentType}</Badge>
                          <Badge variant={statusBadgeVariant(doc.scanStatus)}>
                            {doc.scanStatus}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {doc.detectedMimeType ?? doc.declaredMimeType} ·{' '}
                          {doc.sizeBytes ? `${Math.round(doc.sizeBytes / 1024)} KB` : 'Pending'}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        {doc.uploadStatus === 'UPLOADED' && doc.scanStatus === 'CLEAN' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleDownloadDocument(doc.id)}
                          >
                            View
                          </Button>
                        ) : null}
                        {isEditable ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => void handleDeleteDocument(doc.id)}
                          >
                            Remove
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))
              )}
            </div>

            <div className="flex justify-end">
              <Button type="button" onClick={() => setStep('review')}>
                Continue to Review & Submit
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {step === 'review' && activeApp ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Application Review & Submission</CardTitle>
              <CardDescription>
                Important: Submitting a registration enters verification review. GITProNet
                membership does not grant cooperative shareholding, guaranteed employment, or
                dividends.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="grid gap-3 rounded-md border p-4 md:grid-cols-2">
                <div>
                  <span className="text-muted-foreground">Application Number:</span>{' '}
                  <strong>{activeApp.applicationNumber}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Current Status:</span>{' '}
                  <Badge variant={statusBadgeVariant(activeApp.status)}>{activeApp.status}</Badge>
                </div>
                <div>
                  <span className="text-muted-foreground">Full Name:</span>{' '}
                  <strong>{fullName || 'Not provided'}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Category / Language:</span>{' '}
                  <strong>
                    {membershipType} / {preferredLanguage.toUpperCase()}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Contacts Verified:</span>{' '}
                  <strong>
                    Email: {emailVerified ? 'Yes' : 'No'} · Phone: {phoneVerified ? 'Yes' : 'No'}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Mandatory Consents:</span>{' '}
                  <strong>{termsAccepted && privacyAccepted ? 'Recorded' : 'Incomplete'}</strong>
                </div>
              </div>

              {activeApp.approvalMembershipId ? (
                <div className="rounded-md border border-green-600/30 bg-green-500/10 p-4">
                  <p className="font-semibold">Application Approved!</p>
                  <p className="text-xs text-muted-foreground">
                    Membership record ID: <code>{activeApp.approvalMembershipId}</code>. Payment /
                    sponsorship funding occurs in Phase 6+.
                  </p>
                </div>
              ) : null}

              {isEditable ? (
                <div className="space-y-3 border-t pt-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="w-full max-w-xs space-y-1">
                      <span className="text-xs font-medium text-muted-foreground">
                        Withdrawal reason (only if withdrawing)
                      </span>
                      <Input
                        aria-label="Withdrawal reason"
                        placeholder="Reason for withdrawal..."
                        value={withdrawReason}
                        onChange={(e) => setWithdrawReason(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || withdrawReason.trim().length < 3}
                        onClick={() => setWithdrawOpen(true)}
                      >
                        Withdraw Application
                      </Button>
                      <Button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSubmitApplication()}
                      >
                        Submit Application for Review
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Audit & Status Timeline</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {activeApp.statusHistory.map((h) => (
                <div key={h.id} className="flex flex-wrap justify-between border-b pb-2">
                  <div>
                    <strong>
                      {h.previousStatus ? `${h.previousStatus} -> ` : ''}
                      {h.newStatus}
                    </strong>{' '}
                    {h.reason ? `(${h.reason})` : ''}
                  </div>
                  <span className="text-muted-foreground">
                    {new Date(h.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={withdrawOpen}
        title="Withdraw Registration Application"
        description={`Withdrawing closes draft ${activeApp?.applicationNumber ?? ''}. Reason: "${withdrawReason}"`}
        confirmLabel="Confirm Withdrawal"
        busy={busy}
        onConfirm={() => void handleWithdrawConfirm()}
        onCancel={() => setWithdrawOpen(false)}
      />
    </div>
  );
}
