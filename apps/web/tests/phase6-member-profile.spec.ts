import { expect, test, type Page } from '@playwright/test';

const IN_ID = '11111111-1111-4111-8111-111111111111';
const LOC_BLR_ID = '22222222-2222-4222-8222-222222222221';
const LOC_MYS_ID = '22222222-2222-4222-8222-222222222222';
const PHOTO_ID = '33333333-3333-4333-8333-333333333333';

const BASE_MEMBER_PROFILE = {
  person: {
    id: '99999999-9999-4999-8999-999999999999',
    legalName: 'Asha Rao',
    preferredName: 'Asha',
    primaryLocale: 'en',
  },
  country: {
    id: IN_ID,
    code: 'IN',
    name: 'India',
    currencyCode: 'INR',
    supportedLanguages: ['en', 'kn', 'hi'],
  },
  membership: {
    id: '44444444-4444-4444-8444-444444444444',
    membershipType: 'PROFESSIONAL',
    registrationStatus: 'VERIFIED',
    fundingStatus: 'UNFUNDED',
    version: 1,
    submittedAt: '2026-10-01T10:00:00.000Z',
    verifiedAt: '2026-10-02T10:00:00.000Z',
    activatedAt: null,
    closedAt: null,
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-02T10:00:00.000Z',
  },
  identifier: {
    identifierValue: 'GIT-IN-2026-AABBCCDD',
    issuedAt: '2026-10-02T10:00:00.000Z',
  },
  profile: {
    id: '55555555-5555-4555-8555-555555555555',
    version: 1,
    fullName: 'Asha Rao',
    preferredLanguage: 'en',
    primaryLocationId: LOC_BLR_ID,
    primaryLocationName: 'Bengaluru Urban',
    locationHierarchy: [
      { id: 'loc-in', level: 'COUNTRY', code: 'IN', name: 'India' },
      { id: 'loc-ka', level: 'STATE', code: 'KA', name: 'Karnataka' },
      { id: LOC_BLR_ID, level: 'DISTRICT', code: 'BLR', name: 'Bengaluru Urban' },
    ],
    associatedChapters: [{ id: 'ch-blr', code: 'KA-BLR', name: 'Bengaluru Tech Chapter' }],
    pincode: '560001',
    professionalGroup: 'TECHNOLOGY_AND_AI',
    skills: ['TypeScript', 'PostgreSQL'],
    experienceYears: 5,
    availabilityStatus: 'AVAILABLE',
    updatedAt: '2026-10-02T10:00:00.000Z',
  },
  contacts: [
    {
      id: 'c-email-1',
      contactType: 'EMAIL',
      valueNormalized: 'asha@example.org',
      isPrimary: true,
      verifiedAt: '2026-10-01T10:00:00.000Z',
    },
    {
      id: 'c-phone-1',
      contactType: 'PHONE',
      valueNormalized: '+919876543210',
      isPrimary: true,
      verifiedAt: '2026-10-01T10:05:00.000Z',
    },
  ],
  entitlements: [
    {
      id: 'ent-1',
      purpose: 'MEMBERSHIP_ENROLLMENT',
      periodStart: '2026-10-02T00:00:00.000Z',
      periodEnd: '2027-10-02T00:00:00.000Z',
      entitlementStatus: 'PENDING',
      fundingStatus: 'UNFUNDED',
    },
  ],
  history: [
    {
      id: 'hist-1',
      version: 1,
      previousRegistrationStatus: null,
      newRegistrationStatus: 'VERIFIED',
      previousFundingStatus: null,
      newFundingStatus: 'UNFUNDED',
      reason: 'Approved from registration REG-IN-2026-0001',
      createdAt: '2026-10-02T10:00:00.000Z',
    },
  ],
  profilePhoto: {
    id: PHOTO_ID,
    membershipId: '44444444-4444-4444-8444-444444444444',
    countryId: IN_ID,
    fileName: 'portrait.jpg',
    fileExtension: '.jpg',
    declaredMimeType: 'image/jpeg',
    detectedMimeType: 'image/jpeg',
    sizeBytes: 2048,
    sha256: 'a'.repeat(64),
    uploadStatus: 'UPLOADED',
    scanStatus: 'CLEAN',
    scanEngine: 'clamav',
    scanDetails: 'OK',
    scannedAt: '2026-10-02T10:15:00.000Z',
    isCurrent: true,
    uploadExpiresAt: '2026-10-02T10:20:00.000Z',
    uploadedAt: '2026-10-02T10:15:00.000Z',
    createdAt: '2026-10-02T10:14:00.000Z',
  },
};

async function mockSession(
  page: Page,
  options: {
    authenticated: boolean;
    roles?: string[];
    permissions?: string[];
  },
) {
  await page.route('**/api/v1/auth/me', async (route) => {
    if (!options.authenticated) {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      return;
    }
    const roles = options.roles ?? [];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        personId: '99999999-9999-4999-8999-999999999999',
        authIdentityId: '88888888-8888-4888-8888-888888888888',
        issuer: 'http://localhost:8080/realms/gitpronet-dev',
        legalName: 'Asha Rao',
        preferredName: 'Asha',
        onboardingPending: roles.length === 0,
        activeCountry:
          roles.length > 0
            ? { id: IN_ID, code: 'IN', name: 'India', currencyCode: 'INR', roles }
            : null,
        authorizedCountries:
          roles.length > 0
            ? [{ id: IN_ID, code: 'IN', name: 'India', currencyCode: 'INR', roles }]
            : [],
        effectiveRoles: roles.map((roleCode, idx) => ({
          id: `77777777-7777-4777-8777-77777777777${idx}`,
          roleCode,
          countryId: IN_ID,
          locationId: null,
          chapterId: null,
          startDate: '2026-01-01T00:00:00.000Z',
          endDate: null,
        })),
        permissions: options.permissions ?? [],
        localityScopeIds: [],
        allowSensitiveInclusion: false,
        sessionExpiresAt: '2027-01-01T00:00:00.000Z',
      }),
    });
  });
}

test.describe('Phase 6 Member Profile Workspace UI', () => {
  test('1. Unauthenticated visitor sees OIDC Sign-In prompt without mocked profile data', async ({
    page,
  }) => {
    await mockSession(page, { authenticated: false });
    await page.goto('/member');
    await expect(page.getByText('Authentication Required')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in with OIDC' })).toBeVisible();
  });

  test('2. Authenticated non-member (SPONSOR only) sees missing member role notice and cannot view profile', async ({
    page,
  }) => {
    await mockSession(page, {
      authenticated: true,
      roles: ['SPONSOR'],
      permissions: ['sponsor:self:manage'],
    });
    await page.goto('/member');
    await expect(page.getByText('Member Role Not Active in Selected Country')).toBeVisible();
    await expect(page.getByText('GIT-IN-2026-AABBCCDD')).toHaveCount(0);
  });

  test('3. Verified MEMBER views profile, membership details, entitlements, history, validates edits, and saves updates', async ({
    page,
  }) => {
    await mockSession(page, {
      authenticated: true,
      roles: ['MEMBER'],
      permissions: ['membership:self:read', 'membership:self:write'],
    });

    let currentProfile = structuredClone(BASE_MEMBER_PROFILE);

    await page.route(`**/api/v1/registrations/countries/${IN_ID}/locations`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: LOC_BLR_ID,
            parentId: 'loc-ka',
            level: 'DISTRICT',
            code: 'BLR',
            name: 'Bengaluru Urban',
          },
          { id: LOC_MYS_ID, parentId: 'loc-ka', level: 'DISTRICT', code: 'MYS', name: 'Mysuru' },
        ]),
      });
    });

    await page.route(`**/api/v1/members/me/photo/${PHOTO_ID}/download-url`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          documentId: PHOTO_ID,
          downloadUrl: '/api/v1/storage/signed-download?token=mock-photo',
          expiresAt: '2026-10-02T10:30:00.000Z',
        }),
      });
    });

    await page.route('**/api/v1/storage/signed-download?*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64',
        ),
      });
    });

    await page.route('**/api/v1/members/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(currentProfile),
      });
    });

    await page.route('**/api/v1/members/me/profile', async (route) => {
      const payload = route.request().postDataJSON() as Record<string, unknown>;
      if (typeof payload.fullName === 'string' && payload.fullName.trim().length < 2) {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'fullName must be at least 2 characters' }),
        });
        return;
      }

      currentProfile = {
        ...currentProfile,
        person: {
          ...currentProfile.person,
          legalName: String(payload.fullName),
          preferredName: (payload.preferredName as string | null) ?? null,
          primaryLocale: String(payload.preferredLanguage),
        },
        profile: {
          ...currentProfile.profile,
          version: currentProfile.profile.version + 1,
          fullName: String(payload.fullName),
          preferredLanguage: String(payload.preferredLanguage),
          primaryLocationId: (payload.primaryLocationId as string | null) ?? null,
          primaryLocationName:
            payload.primaryLocationId === LOC_MYS_ID ? 'Mysuru' : 'Bengaluru Urban',
          pincode: (payload.pincode as string | null) ?? null,
          skills: (payload.skills as string[]) ?? [],
          experienceYears: (payload.experienceYears as number | null) ?? null,
          availabilityStatus: (payload.availabilityStatus as string | null) ?? null,
        },
      };

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(currentProfile),
      });
    });

    await page.goto('/member');

    // Membership overview & read-only sections visible
    await expect(page.getByText('GIT-IN-2026-AABBCCDD')).toBeVisible();
    await expect(page.getByText('Bengaluru Tech Chapter (KA-BLR)')).toBeVisible();
    await expect(page.getByText('MEMBERSHIP_ENROLLMENT')).toBeVisible();
    await expect(page.getByText('Approved from registration REG-IN-2026-0001')).toBeVisible();
    await expect(page.getByText('asha@example.org')).toBeVisible();

    // Enter edit mode, trigger client validation error, then save valid update
    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await page.getByLabel('Full Name').fill('A');
    await page.getByRole('button', { name: 'Save Profile Changes' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: /at least 2 character/i }),
    ).toBeVisible();

    await page.getByLabel('Full Name').fill('Asha Updated');
    await page.getByLabel('Preferred Language').selectOption('kn');
    await page.getByLabel('Primary Location').selectOption(LOC_MYS_ID);
    await page.getByLabel('Pincode').fill('570001');
    await page.getByLabel('Skills (comma-separated)').fill('TypeScript, PostgreSQL, Community');
    await page.getByRole('button', { name: 'Save Profile Changes' }).click();

    await expect(page.getByText('Profile saved cleanly (version 2).')).toBeVisible();
    await expect(page.getByText('Profile Version v2')).toBeVisible();
    await expect(page.getByText('570001')).toBeVisible();
  });
});
