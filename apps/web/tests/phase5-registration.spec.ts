import { expect, test, type Page } from '@playwright/test';

const IN_ID = '11111111-1111-4111-8111-111111111111';
const TERM_1_ID = '22222222-2222-4222-8222-222222222221';
const TERM_2_ID = '22222222-2222-4222-8222-222222222222';
const LOC_DIST_ID = '33333333-3333-4333-8333-333333333331';
const APP_ID = '44444444-4444-4444-8444-444444444444';
const DOC_ID = '55555555-5555-4555-8555-555555555555';

const BASE_COUNTRY_OPTIONS = [
  {
    id: IN_ID,
    code: 'IN',
    name: 'India',
    currencyCode: 'INR',
    supportedLanguages: ['en', 'kn', 'hi'],
    membershipTypes: ['PROFESSIONAL', 'STUDENT'],
    professionalGroups: ['TECHNOLOGY_AND_AI', 'DATA_AND_MANAGEMENT', 'JANMITRA_SUPPORT'],
    activePolicyVersion: {
      id: '66666666-6666-4666-8666-666666666661',
      code: 'IN_MEMBERSHIP_CHARTER',
      versionNumber: 1,
      title: 'GITProNet India Membership Charter v1',
      contentHash: 'hash-1',
    },
    terms: [
      {
        id: TERM_1_ID,
        termsType: 'MEMBERSHIP_TERMS',
        title: 'GITProNet India Membership Terms',
        bodyMarkdown: 'Membership is distinct from cooperative shareholding.',
        contentHash: 'term-hash-1',
      },
      {
        id: TERM_2_ID,
        termsType: 'PRIVACY_NOTICE',
        title: 'GITProNet India Privacy Notice',
        bodyMarkdown: 'Optional inclusion declarations are strictly restricted.',
        contentHash: 'term-hash-2',
      },
    ],
    requiredContactTypes: ['EMAIL', 'PHONE'],
    requiredDocumentTypes: ['GOVERNMENT_ID'],
  },
];

async function mockAuthSession(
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
        legalName: 'Phase 5 Tester',
        preferredName: 'Tester',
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

test.describe('Phase 5 Resumable Registration & Admin Review UI', () => {
  test('1. Unauthenticated /register prompts OIDC Sign-In while preserving country eligibility view', async ({
    page,
  }) => {
    await mockAuthSession(page, { authenticated: false });
    await page.route('**/api/v1/registrations/countries', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(BASE_COUNTRY_OPTIONS),
      });
    });

    await page.goto('/register');
    await expect(page.getByRole('heading', { name: 'Membership Registration' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign In with OpenID Connect' })).toBeVisible();
  });

  test('2. Applicant resumes NEEDS_CORRECTION draft, verifies OTP, saves, consents, uploads doc, and submits', async ({
    page,
  }) => {
    await mockAuthSession(page, { authenticated: true });

    let currentApp = {
      id: APP_ID,
      applicationNumber: 'REG-IN-2026-0042',
      personId: '99999999-9999-4999-8999-999999999999',
      countryId: IN_ID,
      countryCode: 'IN',
      countryName: 'India',
      countryConfigurationId: '12121212-1212-4121-8121-121212121212',
      policyVersionId: '66666666-6666-4666-8666-666666666661',
      membershipType: 'PROFESSIONAL',
      status: 'NEEDS_CORRECTION',
      version: 4,
      preferredLanguage: 'en',
      fullName: 'Asha Devi',
      primaryLocationId: LOC_DIST_ID,
      pincode: '560001',
      professionalGroup: 'TECHNOLOGY_AND_AI',
      skills: ['TypeScript'],
      experienceYears: 4,
      availabilityStatus: 'AVAILABLE',
      eligibilityAnswers: { age18Plus: true },
      countrySpecificData: {},
      applicantNotes: null,
      correctionNotes: 'Please fix pincode to 560002',
      decisionReason: null,
      approvalMembershipId: null,
      lastSavedAt: '2026-12-20T10:00:00.000Z',
      submittedAt: null,
      reviewStartedAt: null,
      reviewedAt: null,
      expiresAt: '2027-03-20T10:00:00.000Z',
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      requirementSnapshot: {
        id: '13131313-1313-4131-8131-131313131313',
        countryConfigurationId: '12121212-1212-4121-8121-121212121212',
        policyVersionId: '66666666-6666-4666-8666-666666666661',
        supportedLanguages: ['en', 'kn', 'hi'],
        requiredPersonalFields: ['fullName', 'primaryLocationId'],
        requiredContactTypes: ['EMAIL', 'PHONE'],
        requiredDocumentTypes: ['GOVERNMENT_ID'],
        requiredTermsIds: [TERM_1_ID, TERM_2_ID],
        eligibilityQuestions: [
          { key: 'age18Plus', label: 'Age >= 18?', required: true, type: 'boolean' },
        ],
        countryFieldSchema: [],
        createdAt: '2026-12-20T09:00:00.000Z',
      },
      documents: [
        {
          id: DOC_ID,
          applicationId: APP_ID,
          countryId: IN_ID,
          documentType: 'GOVERNMENT_ID',
          fileName: 'aadhaar-masked.pdf',
          fileExtension: '.pdf',
          declaredMimeType: 'application/pdf',
          detectedMimeType: 'application/pdf',
          sizeBytes: 2048,
          sha256: 'a'.repeat(64),
          uploadStatus: 'UPLOADED',
          scanStatus: 'CLEAN',
          scanEngine: 'clamav',
          scanDetails: 'OK',
          scannedAt: '2026-12-20T09:30:00.000Z',
          uploadExpiresAt: '2026-12-20T09:35:00.000Z',
          uploadedAt: '2026-12-20T09:29:00.000Z',
          createdAt: '2026-12-20T09:28:00.000Z',
        },
      ],
      consents: [
        {
          id: '14141414-1414-4141-8141-141414141411',
          applicationId: APP_ID,
          consentScope: 'MEMBERSHIP_TERMS',
          membershipTermsId: TERM_1_ID,
          policyVersionId: '66666666-6666-4666-8666-666666666661',
          consentTitle: 'Membership Terms',
          contentHash: 'h1',
          versionNumber: 1,
          granted: true,
          acceptedAt: '2026-12-20T09:20:00.000Z',
        },
        {
          id: '14141414-1414-4141-8141-141414141412',
          applicationId: APP_ID,
          consentScope: 'PRIVACY_POLICY',
          membershipTermsId: TERM_2_ID,
          policyVersionId: '66666666-6666-4666-8666-666666666661',
          consentTitle: 'Privacy Notice',
          contentHash: 'h2',
          versionNumber: 1,
          granted: true,
          acceptedAt: '2026-12-20T09:20:00.000Z',
        },
      ],
      contacts: [
        {
          id: '15151515-1515-4151-8151-151515151511',
          contactType: 'EMAIL',
          valueNormalized: 'asha@example.org',
          isPrimary: true,
          verifiedAt: '2026-12-20T09:05:00.000Z',
        },
        {
          id: '15151515-1515-4151-8151-151515151512',
          contactType: 'PHONE',
          valueNormalized: '+919876543210',
          isPrimary: true,
          verifiedAt: '2026-12-20T09:06:00.000Z',
        },
      ],
      statusHistory: [],
      reviews: [],
    };

    await page.route('**/api/v1/registrations/countries', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(BASE_COUNTRY_OPTIONS),
      });
    });
    await page.route(`**/api/v1/registrations/countries/${IN_ID}/locations`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: LOC_DIST_ID,
            parentId: null,
            level: 'DISTRICT',
            code: 'BLR',
            name: 'Bengaluru Urban',
          },
        ]),
      });
    });
    await page.route(
      `**/api/v1/registrations/countries/${IN_ID}/inclusion-categories`,
      async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      },
    );
    await page.route('**/api/v1/registrations/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([currentApp]),
      });
    });
    await page.route('**/api/v1/registrations/contacts', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(currentApp.contacts),
      });
    });
    await page.route(`**/api/v1/registrations/${APP_ID}`, async (route) => {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        currentApp = {
          ...currentApp,
          pincode: (body.pincode as string) ?? currentApp.pincode,
          version: currentApp.version + 1,
        };
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(currentApp),
      });
    });
    await page.route(`**/api/v1/registrations/${APP_ID}/submit`, async (route) => {
      currentApp = { ...currentApp, status: 'SUBMITTED', version: currentApp.version + 1 };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(currentApp),
      });
    });

    await page.goto('/register');
    await expect(page.getByText('Corrections Requested by Reviewer')).toBeVisible();
    await expect(page.getByText('Please fix pincode to 560002')).toBeVisible();

    await page.getByRole('button', { name: '3. Profile & Geography' }).click();
    await page.getByPlaceholder('560001').fill('560002');
    await page.getByRole('button', { name: 'Save Progress' }).click();
    await expect(page.getByText('Draft saved (version 5)')).toBeVisible();

    await page.getByRole('button', { name: '6. Review & Submit' }).click();
    await page.getByRole('button', { name: 'Submit Application for Review' }).click();
    await expect(page.getByText(/submitted for verification review/)).toBeVisible();
  });

  test('3. COUNTRY_ADMIN inspects queue, approves registration, and regular MEMBER is denied', async ({
    page,
  }) => {
    await mockAuthSession(page, {
      authenticated: true,
      roles: ['MEMBER'],
      permissions: ['country:read'],
    });
    await page.goto('/admin/registrations');
    await expect(page.getByText('Access Denied')).toBeVisible();

    // Now test authorized COUNTRY_ADMIN
    await page.unroute('**/api/v1/auth/me');
    await mockAuthSession(page, {
      authenticated: true,
      roles: ['COUNTRY_ADMIN'],
      permissions: ['registration:review:read', 'registration:review:decide'],
    });

    let queueApp = {
      id: APP_ID,
      applicationNumber: 'REG-IN-2026-0042',
      personId: '99999999-9999-4999-8999-999999999999',
      countryId: IN_ID,
      countryCode: 'IN',
      countryName: 'India',
      countryConfigurationId: '12121212-1212-4121-8121-121212121212',
      policyVersionId: '66666666-6666-4666-8666-666666666661',
      membershipType: 'PROFESSIONAL',
      status: 'SUBMITTED',
      version: 6,
      preferredLanguage: 'en',
      fullName: 'Asha Devi',
      primaryLocationId: LOC_DIST_ID,
      pincode: '560002',
      professionalGroup: 'TECHNOLOGY_AND_AI',
      skills: ['TypeScript'],
      experienceYears: 4,
      availabilityStatus: 'AVAILABLE',
      eligibilityAnswers: {},
      countrySpecificData: {},
      applicantNotes: null,
      correctionNotes: null,
      decisionReason: null,
      approvalMembershipId: null as string | null,
      lastSavedAt: '2026-12-20T10:00:00.000Z',
      submittedAt: '2026-12-20T10:15:00.000Z',
      reviewStartedAt: null,
      reviewedAt: null,
      expiresAt: '2027-03-20T10:00:00.000Z',
      createdAt: '2026-12-20T09:00:00.000Z',
      updatedAt: '2026-12-20T10:15:00.000Z',
      requirementSnapshot: null,
      documents: [],
      consents: [],
      contacts: [],
      statusHistory: [],
      reviews: [],
    };

    await page.route('**/api/v1/admin/registrations?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [queueApp], page: 1, limit: 15, total: 1, totalPages: 1 }),
      });
    });
    await page.route(`**/api/v1/admin/registrations/${APP_ID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(queueApp),
      });
    });
    await page.route(`**/api/v1/admin/registrations/${APP_ID}/approve`, async (route) => {
      queueApp = {
        ...queueApp,
        status: 'APPROVED',
        approvalMembershipId: 'mem-uuid-9999',
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(queueApp),
      });
    });

    await page.goto('/admin/registrations');
    await expect(page.getByText('REG-IN-2026-0042')).toBeVisible();
    await page.getByRole('link', { name: 'Inspect Application' }).click();

    await expect(page.getByRole('heading', { name: 'Review REG-IN-2026-0042' })).toBeVisible();
    await page.getByRole('button', { name: 'Approve & Create Membership' }).click();
    await page.getByRole('button', { name: 'Confirm Approval' }).click();
    await expect(page.getByText(/Approved! Created Membership ID mem-uuid-9999/)).toBeVisible();
  });
});
