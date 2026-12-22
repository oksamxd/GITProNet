'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  type MemberWorkspaceProfile,
  type RegistrationContactChallengeResponse,
} from '@gitpronet/types';
import { updateMemberProfileSchema } from '@gitpronet/validation';
import { useAuth } from '@/components/auth/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { ApiClientError } from '@/lib/admin-client';
import { getOidcLoginUrl } from '@/lib/auth-client';
import {
  deleteMemberPhoto,
  fetchMemberPhotoDownloadUrl,
  fetchMyMemberProfile,
  finalizeMemberPhotoUpload,
  initiateMemberPhotoUpload,
  releaseMemberContact,
  resolveApiTransferUrl,
  setPrimaryMemberContact,
  updateMyMemberProfile,
} from '@/lib/members-client';
import {
  computeSha256Hex,
  fetchRegistrationLocations,
  requestContactOtp,
  uploadToSignedUrl,
  verifyContactOtp,
  type RegistrationLocationOption,
} from '@/lib/registrations-client';

const PROFESSIONAL_GROUP_LABELS: Record<
  'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT',
  string
> = {
  TECHNOLOGY_AND_AI: 'Technology and AI',
  DATA_AND_MANAGEMENT: 'Data and Management',
  JANMITRA_SUPPORT: 'JanMitra Support',
};

function scanStatusBadgeVariant(
  status: string,
): 'success' | 'warning' | 'destructive' | 'secondary' {
  if (status === 'CLEAN') return 'success';
  if (status === 'INFECTED' || status === 'SCAN_FAILED') return 'destructive';
  return 'warning';
}

export default function MemberWorkspacePage(): React.JSX.Element {
  const { loading: authLoading, user, refreshSession } = useAuth();
  const [profileData, setProfileData] = React.useState<MemberWorkspaceProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [locations, setLocations] = React.useState<RegistrationLocationOption[]>([]);
  const [photoImgSrc, setPhotoImgSrc] = React.useState<string | null>(null);

  // Edit profile form state
  const [isEditing, setIsEditing] = React.useState(false);
  const [fullName, setFullName] = React.useState('');
  const [preferredName, setPreferredName] = React.useState('');
  const [preferredLanguage, setPreferredLanguage] = React.useState('en');
  const [primaryLocationId, setPrimaryLocationId] = React.useState('');
  const [pincode, setPincode] = React.useState('');
  const [professionalGroup, setProfessionalGroup] = React.useState<string>('');
  const [skillsText, setSkillsText] = React.useState('');
  const [experienceYears, setExperienceYears] = React.useState('');
  const [availabilityStatus, setAvailabilityStatus] = React.useState('');
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileFeedback, setProfileFeedback] = React.useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Contact verification state
  const [newContactType, setNewContactType] = React.useState<'EMAIL' | 'PHONE'>('EMAIL');
  const [newContactValue, setNewContactValue] = React.useState('');
  const [pendingChallenge, setPendingChallenge] =
    React.useState<RegistrationContactChallengeResponse | null>(null);
  const [otpCode, setOtpCode] = React.useState('');
  const [contactBusy, setContactBusy] = React.useState(false);
  const [contactFeedback, setContactFeedback] = React.useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Photo upload state
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const [photoFeedback, setPhotoFeedback] = React.useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const canReadSelfMembership = Boolean(user?.permissions.includes('membership:self:read'));
  const canWriteSelfMembership = Boolean(user?.permissions.includes('membership:self:write'));
  const userRoles = user?.effectiveRoles.map((r) => r.roleCode) ?? [];

  const hydrateEditForm = React.useCallback((data: MemberWorkspaceProfile) => {
    setFullName(data.profile.fullName);
    setPreferredName(data.person.preferredName ?? '');
    setPreferredLanguage(data.profile.preferredLanguage);
    setPrimaryLocationId(data.profile.primaryLocationId ?? '');
    setPincode(data.profile.pincode ?? '');
    setProfessionalGroup(data.profile.professionalGroup ?? '');
    setSkillsText(data.profile.skills.join(', '));
    setExperienceYears(
      data.profile.experienceYears !== null ? String(data.profile.experienceYears) : '',
    );
    setAvailabilityStatus(data.profile.availabilityStatus ?? '');
  }, []);

  const loadWorkspaceData = React.useCallback(async () => {
    if (!user || !canReadSelfMembership) {
      setProfileData(null);
      setPhotoImgSrc(null);
      return;
    }

    setLoadingProfile(true);
    setLoadError(null);
    try {
      const data = await fetchMyMemberProfile();
      setProfileData(data);
      hydrateEditForm(data);

      const locs = await fetchRegistrationLocations(data.country.id).catch(() => []);
      setLocations(locs);

      if (
        data.profilePhoto &&
        data.profilePhoto.uploadStatus === 'UPLOADED' &&
        data.profilePhoto.scanStatus === 'CLEAN'
      ) {
        try {
          const dl = await fetchMemberPhotoDownloadUrl(data.profilePhoto.id);
          setPhotoImgSrc(resolveApiTransferUrl(dl.downloadUrl));
        } catch {
          setPhotoImgSrc(null);
        }
      } else {
        setPhotoImgSrc(null);
      }
    } catch (error) {
      setProfileData(null);
      setPhotoImgSrc(null);
      if (
        error instanceof ApiClientError &&
        (error.statusCode === 404 || error.statusCode === 403)
      ) {
        setLoadError(error.message);
      } else {
        setLoadError(error instanceof Error ? error.message : 'Unable to load member workspace');
      }
    } finally {
      setLoadingProfile(false);
    }
  }, [user, canReadSelfMembership, hydrateEditForm]);

  React.useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData, user?.activeCountry?.id]);

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!profileData) return;

    setProfileFeedback(null);

    const parsedExp =
      experienceYears.trim().length > 0 ? Number.parseInt(experienceYears.trim(), 10) : null;
    if (parsedExp !== null && (Number.isNaN(parsedExp) || parsedExp < 0 || parsedExp > 80)) {
      setProfileFeedback({
        type: 'error',
        message: 'Experience years must be a whole number between 0 and 80.',
      });
      return;
    }

    const skills = skillsText
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const candidatePayload = {
      version: profileData.profile.version,
      fullName: fullName.trim(),
      preferredName: preferredName.trim() || null,
      preferredLanguage,
      primaryLocationId: primaryLocationId || null,
      pincode: pincode.trim() || null,
      professionalGroup:
        profileData.membership.membershipType === 'STUDENT'
          ? null
          : ((professionalGroup || null) as
              'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT' | null),
      skills,
      experienceYears: parsedExp,
      availabilityStatus: availabilityStatus.trim() || null,
    };

    const validated = updateMemberProfileSchema.safeParse(candidatePayload);
    if (!validated.success) {
      setProfileFeedback({
        type: 'error',
        message: validated.error.issues.map((i) => i.message).join('; '),
      });
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await updateMyMemberProfile(validated.data);
      setProfileData(updated);
      hydrateEditForm(updated);
      setIsEditing(false);
      setProfileFeedback({
        type: 'success',
        message: `Profile saved cleanly (version ${updated.profile.version}).`,
      });
      await refreshSession();
    } catch (error) {
      setProfileFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Unable to save profile changes',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRequestOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    setContactFeedback(null);
    setContactBusy(true);
    try {
      const res = await requestContactOtp({
        contactType: newContactType,
        value: newContactValue.trim(),
      });
      setPendingChallenge(res);
      setOtpCode('');
      setContactFeedback({
        type: 'success',
        message: `Verification code queued for ${res.maskedDestination}.`,
      });
    } catch (error) {
      setContactFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Failed to request verification code',
      });
    } finally {
      setContactBusy(false);
    }
  };

  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingChallenge) return;
    setContactFeedback(null);
    setContactBusy(true);
    try {
      await verifyContactOtp({
        challengeId: pendingChallenge.challengeId,
        otpCode: otpCode.trim(),
      });
      setPendingChallenge(null);
      setNewContactValue('');
      setOtpCode('');
      setContactFeedback({
        type: 'success',
        message: 'Contact verified and promoted as primary.',
      });
      await loadWorkspaceData();
    } catch (error) {
      setContactFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'OTP verification failed',
      });
    } finally {
      setContactBusy(false);
    }
  };

  const handleSetPrimaryContact = async (contactId: string) => {
    setContactFeedback(null);
    setContactBusy(true);
    try {
      await setPrimaryMemberContact(contactId);
      setContactFeedback({ type: 'success', message: 'Primary contact updated.' });
      await loadWorkspaceData();
    } catch (error) {
      setContactFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Failed to update primary contact',
      });
    } finally {
      setContactBusy(false);
    }
  };

  const handleReleaseContact = async (contactId: string) => {
    setContactFeedback(null);
    setContactBusy(true);
    try {
      await releaseMemberContact(contactId);
      setContactFeedback({ type: 'success', message: 'Secondary contact removed from profile.' });
      await loadWorkspaceData();
    } catch (error) {
      setContactFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Failed to remove contact',
      });
    } finally {
      setContactBusy(false);
    }
  };

  const handlePhotoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setPhotoFeedback(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoFeedback({
        type: 'error',
        message: 'Only JPEG, PNG, or WEBP image files are permitted.',
      });
      return;
    }

    setPhotoBusy(true);
    try {
      const presigned = await initiateMemberPhotoUpload({
        fileName: file.name,
        declaredMimeType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
        sizeBytes: file.size,
      });
      await uploadToSignedUrl(presigned.uploadUrl, file, presigned.requiredHeaders);
      const sha256 = await computeSha256Hex(file);
      const finalized = await finalizeMemberPhotoUpload(presigned.photo.id, sha256);

      if (finalized.scanStatus === 'CLEAN') {
        setPhotoFeedback({ type: 'success', message: 'Profile photograph verified and updated.' });
      } else if (finalized.scanStatus === 'INFECTED') {
        setPhotoFeedback({
          type: 'error',
          message: 'Photograph was quarantined by malware scanner and cannot be displayed.',
        });
      } else {
        setPhotoFeedback({
          type: 'success',
          message: `Photograph uploaded and queued for malware inspection (${finalized.scanStatus}).`,
        });
      }
      await loadWorkspaceData();
    } catch (error) {
      setPhotoFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Profile photograph upload failed',
      });
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleDeletePhoto = async () => {
    if (!profileData?.profilePhoto) return;
    setPhotoFeedback(null);
    setPhotoBusy(true);
    try {
      await deleteMemberPhoto(profileData.profilePhoto.id);
      setPhotoImgSrc(null);
      setPhotoFeedback({ type: 'success', message: 'Profile photograph removed cleanly.' });
      await loadWorkspaceData();
    } catch (error) {
      setPhotoFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Failed to remove profile photograph',
      });
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Badge variant="secondary">Member / Student</Badge>
            <Badge variant="outline">Phase 6 Profile Management</Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Member Workspace
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage personal profile details, verified contacts, profile photograph, and view
            authoritative membership credentials.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <Link
            href="/register"
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Registration Portal
          </Link>
          <Link
            href="/"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Back to Public Portal
          </Link>
        </div>
      </div>

      {!authLoading && !user ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
          <div>
            <p className="font-semibold">Authentication Required</p>
            <p className="mt-1">
              Sign in with your OpenID Connect identity to access your Member Workspace. All profile
              and membership access is strictly enforced by server-side RBAC and PostgreSQL
              Row-Level Security.
            </p>
          </div>
          <Button asChild size="sm">
            <a href={getOidcLoginUrl('/member')}>Sign in with OIDC</a>
          </Button>
        </div>
      ) : null}

      {!authLoading && user && user.onboardingPending ? (
        <Card>
          <CardHeader>
            <CardTitle>Membership Onboarding Pending</CardTitle>
            <CardDescription>
              No approved country membership or active member role is attached to your identity yet.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 text-sm">
            <p className="text-muted-foreground">
              Complete and submit your registration application to obtain a unique GITProNet
              membership ID and unlock member profile management.
            </p>
            <Button asChild>
              <Link href="/register">Go to Registration</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {!authLoading && user && !user.onboardingPending ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
          <p className="font-semibold">Authenticated Security Context Active</p>
          <p className="mt-1">
            Person <code>{user.personId}</code> · Country:{' '}
            <strong>{user.activeCountry?.code ?? 'Unselected'}</strong> · Effective Roles:{' '}
            <code>{userRoles.join(', ') || 'none'}</code>
          </p>
        </div>
      ) : null}

      {!authLoading && user && !user.onboardingPending && !canReadSelfMembership ? (
        <div
          role="alert"
          className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p className="font-semibold">Member Role Not Active in Selected Country</p>
          <p className="mt-1">
            Your active country context holds roles ({userRoles.join(', ') || 'none'}) without{' '}
            <code>membership:self:read</code>. Switch to a country where you hold an approved
            membership or apply through the registration portal.
          </p>
        </div>
      ) : null}

      {loadingProfile ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading verified membership profile...
          </CardContent>
        </Card>
      ) : null}

      {loadError && !loadingProfile ? (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-900"
        >
          <p className="font-semibold">Unable to load member profile</p>
          <p className="mt-1">{loadError}</p>
        </div>
      ) : null}

      {profileData ? (
        <div className="space-y-6">
          {/* Overview + Photo */}
          <div className="grid gap-6 md:grid-cols-3">
            <Card className="md:col-span-2">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
                <div>
                  <CardTitle>{profileData.profile.fullName}</CardTitle>
                  <CardDescription>
                    {profileData.country.name} ({profileData.country.code}) · Membership ID:{' '}
                    <span className="font-mono font-semibold text-foreground">
                      {profileData.identifier?.identifierValue ?? 'Pending Issuance'}
                    </span>
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">{profileData.membership.membershipType}</Badge>
                  <Badge
                    variant={
                      profileData.membership.registrationStatus === 'VERIFIED'
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {profileData.membership.registrationStatus}
                  </Badge>
                  <Badge variant="secondary">{profileData.membership.fundingStatus}</Badge>
                </div>
              </CardHeader>
              <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Verified Since</p>
                  <p className="mt-0.5 font-medium">
                    {profileData.membership.verifiedAt
                      ? new Date(profileData.membership.verifiedAt).toLocaleDateString()
                      : 'Pending'}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Preferred Language</p>
                  <p className="mt-0.5 font-medium uppercase">
                    {profileData.profile.preferredLanguage}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Locality Hierarchy</p>
                  <p className="mt-0.5 font-medium">
                    {profileData.profile.locationHierarchy.length > 0
                      ? profileData.profile.locationHierarchy.map((l) => l.name).join(' → ')
                      : (profileData.profile.primaryLocationName ?? 'Not assigned')}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Chapter Association</p>
                  <p className="mt-0.5 font-medium">
                    {profileData.profile.associatedChapters.length > 0
                      ? profileData.profile.associatedChapters
                          .map((c) => `${c.name} (${c.code})`)
                          .join(', ')
                      : 'No local chapter linked yet'}
                  </p>
                </div>
                <div className="sm:col-span-2 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
                  GITProNet membership is distinct from cooperative enrollment and cooperative
                  shareholding. Protected fields (Membership ID, status, category, entitlements, and
                  roles) are read-only and controlled by verified administrative workflows.
                </div>
              </CardContent>
            </Card>

            {/* Profile Photograph Management */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Profile Photograph</CardTitle>
                <CardDescription>Private malware-scanned portrait</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex h-36 w-full items-center justify-center overflow-hidden rounded-md border bg-muted/30">
                  {photoImgSrc ? (
                    <img
                      src={photoImgSrc}
                      alt={`${profileData.profile.fullName} portrait`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="px-4 text-center text-xs text-muted-foreground">
                      {profileData.profilePhoto ? (
                        <div className="space-y-1">
                          <Badge
                            variant={scanStatusBadgeVariant(profileData.profilePhoto.scanStatus)}
                          >
                            {profileData.profilePhoto.scanStatus}
                          </Badge>
                          <p>
                            {profileData.profilePhoto.scanStatus === 'INFECTED'
                              ? 'Quarantined photo blocked from viewing.'
                              : 'Photo preview locked until malware inspection passes CLEAN.'}
                          </p>
                        </div>
                      ) : (
                        'No profile photograph uploaded.'
                      )}
                    </div>
                  )}
                </div>

                {photoFeedback ? (
                  <p
                    role={photoFeedback.type === 'error' ? 'alert' : 'status'}
                    className={`text-xs ${photoFeedback.type === 'error' ? 'text-red-700' : 'text-emerald-700'}`}
                  >
                    {photoFeedback.message}
                  </p>
                ) : null}

                {canWriteSelfMembership ? (
                  <div className="space-y-2">
                    <Label htmlFor="member-photo-upload" className="sr-only">
                      Upload profile photograph
                    </Label>
                    <input
                      id="member-photo-upload"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={photoBusy}
                      onChange={handlePhotoUpload}
                      className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-card file:px-3 file:py-1.5 file:text-xs file:font-medium"
                    />
                    {profileData.profilePhoto ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={photoBusy}
                        onClick={handleDeletePhoto}
                        className="w-full"
                      >
                        Remove Photo
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>

          {/* Personal & Professional Profile Editor */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Personal &amp; Professional Profile</CardTitle>
                <CardDescription>
                  Profile Version v{profileData.profile.version} · Last updated{' '}
                  {new Date(profileData.profile.updatedAt).toLocaleString()}
                </CardDescription>
              </div>
              {canWriteSelfMembership ? (
                <Button
                  type="button"
                  variant={isEditing ? 'outline' : 'default'}
                  size="sm"
                  onClick={() => {
                    setProfileFeedback(null);
                    if (isEditing) {
                      hydrateEditForm(profileData);
                    }
                    setIsEditing(!isEditing);
                  }}
                >
                  {isEditing ? 'Cancel Editing' : 'Edit Profile'}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {profileFeedback ? (
                <div
                  role={profileFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`mb-4 rounded-md border p-3 text-sm ${
                    profileFeedback.type === 'error'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  {profileFeedback.message}
                </div>
              ) : null}

              {!isEditing ? (
                <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Full Name</dt>
                    <dd className="mt-0.5 font-medium">{profileData.profile.fullName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Preferred Name</dt>
                    <dd className="mt-0.5 font-medium">
                      {profileData.person.preferredName ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Pincode / Postal</dt>
                    <dd className="mt-0.5 font-medium">{profileData.profile.pincode ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Professional Group</dt>
                    <dd className="mt-0.5 font-medium">
                      {profileData.membership.membershipType === 'STUDENT'
                        ? 'Student Category'
                        : profileData.profile.professionalGroup
                          ? PROFESSIONAL_GROUP_LABELS[profileData.profile.professionalGroup]
                          : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Experience (Years)</dt>
                    <dd className="mt-0.5 font-medium">
                      {profileData.profile.experienceYears !== null
                        ? `${profileData.profile.experienceYears} years`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Availability</dt>
                    <dd className="mt-0.5 font-medium">
                      {profileData.profile.availabilityStatus ?? '—'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <dt className="text-xs uppercase text-muted-foreground">Skills</dt>
                    <dd className="mt-1 flex flex-wrap gap-1.5">
                      {profileData.profile.skills.length > 0 ? (
                        profileData.profile.skills.map((skill) => (
                          <Badge key={skill} variant="secondary">
                            {skill}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-muted-foreground">No skills listed</span>
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                <form onSubmit={handleSaveProfile} className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="member-fullName">Full Name</Label>
                    <Input
                      id="member-fullName"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="member-preferredName">Preferred Name</Label>
                    <Input
                      id="member-preferredName"
                      value={preferredName}
                      onChange={(e) => setPreferredName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="member-preferredLanguage">Preferred Language</Label>
                    <select
                      id="member-preferredLanguage"
                      value={preferredLanguage}
                      onChange={(e) => setPreferredLanguage(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                    >
                      {profileData.country.supportedLanguages.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="member-primaryLocation">Primary Location</Label>
                    <select
                      id="member-primaryLocation"
                      value={primaryLocationId}
                      onChange={(e) => setPrimaryLocationId(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                    >
                      <option value="">Unassigned</option>
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name} ({loc.level})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="member-pincode">Pincode</Label>
                    <Input
                      id="member-pincode"
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value)}
                    />
                  </div>
                  {profileData.membership.membershipType === 'PROFESSIONAL' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="member-professionalGroup">Professional Group</Label>
                      <select
                        id="member-professionalGroup"
                        value={professionalGroup}
                        onChange={(e) => setProfessionalGroup(e.target.value)}
                        className="flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                      >
                        <option value="">Not specified</option>
                        <option value="TECHNOLOGY_AND_AI">Technology and AI</option>
                        <option value="DATA_AND_MANAGEMENT">Data and Management</option>
                        <option value="JANMITRA_SUPPORT">JanMitra Support</option>
                      </select>
                    </div>
                  ) : null}
                  <div className="space-y-1.5">
                    <Label htmlFor="member-experienceYears">Experience Years</Label>
                    <Input
                      id="member-experienceYears"
                      type="number"
                      min={0}
                      max={80}
                      value={experienceYears}
                      onChange={(e) => setExperienceYears(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="member-availability">Availability Status</Label>
                    <Input
                      id="member-availability"
                      value={availabilityStatus}
                      onChange={(e) => setAvailabilityStatus(e.target.value)}
                      placeholder="e.g. AVAILABLE, PART_TIME"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="member-skills">Skills (comma-separated)</Label>
                    <Input
                      id="member-skills"
                      value={skillsText}
                      onChange={(e) => setSkillsText(e.target.value)}
                      placeholder="TypeScript, PostgreSQL, Community Outreach"
                    />
                  </div>
                  <div className="flex justify-end gap-3 sm:col-span-2">
                    <Button type="submit" disabled={savingProfile}>
                      {savingProfile ? 'Saving...' : 'Save Profile Changes'}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          {/* Verified Contacts */}
          <Card>
            <CardHeader>
              <CardTitle>Verified Contacts &amp; OTP Verification</CardTitle>
              <CardDescription>
                Changes to email or phone require OTP verification via the shared contact
                verification service. Existing ownership history is always preserved.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {contactFeedback ? (
                <div
                  role={contactFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`rounded-md border p-3 text-sm ${
                    contactFeedback.type === 'error'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  {contactFeedback.message}
                </div>
              ) : null}

              <div className="space-y-2">
                {profileData.contacts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No active contacts recorded.</p>
                ) : (
                  profileData.contacts.map((contact) => (
                    <div
                      key={contact.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{contact.contactType}</Badge>
                        <span className="font-mono">{contact.valueNormalized}</span>
                        {contact.isPrimary ? <Badge variant="default">Primary</Badge> : null}
                        <Badge variant={contact.verifiedAt ? 'success' : 'warning'}>
                          {contact.verifiedAt ? 'Verified' : 'Unverified'}
                        </Badge>
                      </div>
                      {canWriteSelfMembership ? (
                        <div className="flex gap-2">
                          {contact.verifiedAt && !contact.isPrimary ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={contactBusy}
                              onClick={() => handleSetPrimaryContact(contact.id)}
                            >
                              Make Primary
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={contactBusy}
                            onClick={() => handleReleaseContact(contact.id)}
                          >
                            Remove
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>

              {canWriteSelfMembership ? (
                <div className="rounded-md border bg-muted/20 p-4">
                  <form onSubmit={handleRequestOtp} className="flex flex-wrap items-end gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="contact-type-select">Type</Label>
                      <select
                        id="contact-type-select"
                        value={newContactType}
                        onChange={(e) => setNewContactType(e.target.value as 'EMAIL' | 'PHONE')}
                        className="flex h-10 rounded-md border border-input bg-card px-3 py-2 text-sm"
                      >
                        <option value="EMAIL">EMAIL</option>
                        <option value="PHONE">PHONE (E.164)</option>
                      </select>
                    </div>
                    <div className="min-w-[220px] flex-1 space-y-1">
                      <Label htmlFor="new-contact-input">New Contact Value</Label>
                      <Input
                        id="new-contact-input"
                        value={newContactValue}
                        onChange={(e) => setNewContactValue(e.target.value)}
                        placeholder={
                          newContactType === 'EMAIL' ? 'new.email@example.org' : '+919876543210'
                        }
                        required
                      />
                    </div>
                    <Button type="submit" size="sm" disabled={contactBusy}>
                      Send Verification OTP
                    </Button>
                  </form>

                  {pendingChallenge ? (
                    <form
                      onSubmit={handleVerifyOtp}
                      className="mt-3 flex flex-wrap items-end gap-3 border-t pt-3"
                    >
                      <div className="space-y-1">
                        <Label htmlFor="contact-otp-input">6-Digit OTP</Label>
                        <Input
                          id="contact-otp-input"
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value)}
                          placeholder="123456"
                          maxLength={6}
                          required
                        />
                      </div>
                      <Button type="submit" size="sm" disabled={contactBusy}>
                        Confirm OTP
                      </Button>
                    </form>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Entitlements & Membership History */}
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Membership Entitlements</CardTitle>
                <CardDescription>Authoritative enrollment periods and funding</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {profileData.entitlements.length === 0 ? (
                  <p className="text-muted-foreground">No entitlements recorded.</p>
                ) : (
                  profileData.entitlements.map((ent) => (
                    <div key={ent.id} className="rounded-md border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">{ent.purpose}</span>
                        <div className="flex gap-1.5">
                          <Badge variant="outline">{ent.entitlementStatus}</Badge>
                          <Badge variant="secondary">{ent.fundingStatus}</Badge>
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Period: {new Date(ent.periodStart).toLocaleDateString()} –{' '}
                        {new Date(ent.periodEnd).toLocaleDateString()}
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Membership History</CardTitle>
                <CardDescription>Immutable status and funding timeline</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {profileData.history.length === 0 ? (
                  <p className="text-muted-foreground">No membership history entries.</p>
                ) : (
                  profileData.history.map((item) => (
                    <div key={item.id} className="rounded-md border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs">Version #{item.version}</span>
                        <span className="text-xs text-muted-foreground">
                          {new Date(item.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 font-medium">
                        {item.previousRegistrationStatus ?? 'INITIAL'} →{' '}
                        {item.newRegistrationStatus} ({item.newFundingStatus})
                      </p>
                      {item.reason ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">{item.reason}</p>
                      ) : null}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
