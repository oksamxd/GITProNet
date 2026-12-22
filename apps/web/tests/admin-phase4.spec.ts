import { expect, test, type Page } from '@playwright/test';

const IN_ID = '11111111-1111-4111-8111-111111111111';
const KE_ID = '22222222-2222-4222-8222-222222222222';
const IN_LOC_ROOT = '33333333-3333-4333-8333-333333333331';
const IN_LOC_STATE = '33333333-3333-4333-8333-333333333332';
const IN_LOC_DIST = '33333333-3333-4333-8333-333333333333';
const CHAP_ID = '44444444-4444-4444-8444-444444444444';
const CANDIDATE_PERSON_ID = '55555555-5555-4555-8555-555555555555';
const ASSIGN_ID = '66666666-6666-4666-8666-666666666666';

async function mockAuthMe(
  page: Page,
  options: {
    roles: string[];
    permissions: string[];
    country?: { id: string; code: string; name: string } | null;
  },
) {
  await page.route('**/api/v1/auth/me', async (route) => {
    const activeCountry = options.country
      ? {
          ...options.country,
          currencyCode: options.country.code === 'IN' ? 'INR' : 'KES',
          roles: options.roles,
        }
      : null;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        personId: '99999999-9999-4999-8999-999999999999',
        authIdentityId: '88888888-8888-4888-8888-888888888888',
        issuer: 'http://localhost:8080/realms/gitpronet-dev',
        legalName: 'Admin Tester',
        preferredName: 'Admin',
        onboardingPending: false,
        activeCountry,
        authorizedCountries: activeCountry ? [activeCountry] : [],
        effectiveRoles: options.roles.map((roleCode, idx) => ({
          id: `77777777-7777-4777-8777-77777777777${idx}`,
          roleCode,
          countryId: activeCountry?.id ?? null,
          locationId: null,
          chapterId: null,
          startDate: '2026-01-01T00:00:00.000Z',
          endDate: null,
        })),
        permissions: options.permissions,
        localityScopeIds: [],
        allowSensitiveInclusion: false,
        sessionExpiresAt: '2027-01-01T00:00:00.000Z',
      }),
    });
  });
}

test.describe('Phase 4 Administrative Workflows', () => {
  test('1. GLOBAL_ADMIN creates country via UI', async ({ page }) => {
    await mockAuthMe(page, {
      roles: ['GLOBAL_ADMIN'],
      permissions: [
        'country:read',
        'country:create',
        'country:config:manage',
        'country:lifecycle:manage',
      ],
      country: { id: IN_ID, code: 'IN', name: 'India' },
    });

    const countries = [
      {
        id: IN_ID,
        code: 'IN',
        name: 'India',
        currencyCode: 'INR',
        timezone: 'Asia/Kolkata',
        supportedLanguages: ['en', 'kn', 'hi'],
        status: 'ACTIVE',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        domains: [],
      },
    ];

    await page.route('**/api/v1/countries?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: countries,
          page: 1,
          limit: 10,
          total: countries.length,
          totalPages: 1,
        }),
      });
    });

    await page.route('**/api/v1/countries', async (route) => {
      if (route.request().method() === 'POST') {
        const created = {
          id: KE_ID,
          code: 'KE',
          name: 'Kenya',
          currencyCode: 'KES',
          timezone: 'Africa/Nairobi',
          supportedLanguages: ['en'],
          status: 'PLANNED',
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
          domains: [],
        };
        countries.push(created);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(created),
        });
        return;
      }
      await route.continue();
    });

    await page.goto('/admin/countries');
    await expect(page.getByText('India (IN)')).toBeVisible();
    await page.getByRole('button', { name: 'Create Country' }).click();
    await page.getByLabel('ISO Country Code (2 letters)').fill('KE');
    await page.getByLabel('Country Name').fill('Kenya');
    await page.getByLabel('ISO Currency Code (3 letters)').fill('KES');
    await page.getByLabel('IANA Timezone').fill('Africa/Nairobi');
    await page.getByLabel('Supported Languages (comma-separated)').fill('en');
    await page.getByRole('button', { name: 'Save Country' }).click();

    await expect(page.getByRole('status')).toContainText('Country KE (Kenya) created.');
    await expect(page.getByText('Kenya (KE)')).toBeVisible();
  });

  test('2. GLOBAL_ADMIN configures country and publishes policy version', async ({ page }) => {
    await mockAuthMe(page, {
      roles: ['GLOBAL_ADMIN'],
      permissions: ['country:read', 'country:config:manage', 'country:lifecycle:manage'],
      country: { id: IN_ID, code: 'IN', name: 'India' },
    });

    const configState = {
      country: {
        id: IN_ID,
        code: 'IN',
        name: 'India',
        currencyCode: 'INR',
        timezone: 'Asia/Kolkata',
        supportedLanguages: ['en'],
        status: 'ACTIVE',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      currentConfiguration: {
        id: 'cfg-1',
        countryId: IN_ID,
        versionNumber: 1,
        isCurrent: true,
        membershipConfig: { target: 100000 },
        campaignConfig: { pilotUrban: true },
        effectiveFrom: '2026-01-01T00:00:00.000Z',
        effectiveTo: null,
        approvedByPersonId: null,
        approvedAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      configurationHistory: [],
      domains: [],
    };
    configState.configurationHistory = [configState.currentConfiguration];

    const policies: Array<Record<string, unknown>> = [];

    await page.route(`**/api/v1/countries/${IN_ID}/configuration`, async (route) => {
      if (route.request().method() === 'PATCH') {
        const nextCfg = {
          ...configState.currentConfiguration,
          id: 'cfg-2',
          versionNumber: 2,
          membershipConfig: { target: 120000 },
        };
        configState.currentConfiguration = nextCfg;
        configState.configurationHistory = [nextCfg, ...configState.configurationHistory];
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(configState),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(configState),
      });
    });

    await page.route(`**/api/v1/countries/${IN_ID}/policies`, async (route) => {
      if (route.request().method() === 'POST') {
        const created = {
          id: 'pol-1',
          countryId: IN_ID,
          code: 'IN_CHARTER',
          versionNumber: 1,
          title: 'India Governance Charter',
          contentHash: 'b'.repeat(64),
          status: 'ACTIVE',
          effectiveFrom: '2026-01-01T00:00:00.000Z',
          effectiveTo: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          isLinkedActive: true,
        };
        policies.push(created);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(created),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(policies),
      });
    });

    await page.goto(`/admin/countries/${IN_ID}`);
    await page.getByLabel('Membership Configuration (JSON)').fill('{"target": 120000}');
    await page.getByRole('button', { name: 'Publish New Configuration Version' }).click();
    await expect(page.getByRole('status')).toContainText('Published configuration version v2.');

    await page.getByLabel('Policy Code').fill('IN_CHARTER');
    await page.getByLabel('Title').fill('India Governance Charter');
    await page.getByLabel('Content Hash (64+ hex chars)').fill('b'.repeat(64));
    await page.getByRole('button', { name: 'Create Policy Version' }).click();
    await expect(page.getByText('IN_CHARTER')).toBeVisible();
  });

  test('3 & 4. COUNTRY_ADMIN manages assigned country and is denied cross-country access', async ({
    page,
  }) => {
    await mockAuthMe(page, {
      roles: ['COUNTRY_ADMIN'],
      permissions: ['country:read', 'country:config:manage'],
      country: { id: IN_ID, code: 'IN', name: 'India' },
    });

    await page.route('**/api/v1/countries?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: IN_ID,
              code: 'IN',
              name: 'India',
              currencyCode: 'INR',
              timezone: 'Asia/Kolkata',
              supportedLanguages: ['en'],
              status: 'ACTIVE',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
        }),
      });
    });

    await page.route(`**/api/v1/countries/${KE_ID}/**`, async (route) => {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'You are not authorized for the requested country' }),
      });
    });

    await page.goto('/admin/countries');
    await expect(page.getByText('India (IN)')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create Country' })).toHaveCount(0);

    await page.goto(`/admin/countries/${KE_ID}`);
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'You are not authorized for the requested country' }),
    ).toBeVisible();
  });

  test('5 & 6. Authorized admin creates location hierarchy and invalid hierarchy move is rejected', async ({
    page,
  }) => {
    await mockAuthMe(page, {
      roles: ['COUNTRY_ADMIN'],
      permissions: ['country:read', 'location:read', 'location:manage'],
      country: { id: IN_ID, code: 'IN', name: 'India' },
    });

    await page.route('**/api/v1/countries?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: IN_ID,
              code: 'IN',
              name: 'India',
              currencyCode: 'INR',
              timezone: 'Asia/Kolkata',
              supportedLanguages: ['en'],
              status: 'ACTIVE',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          page: 1,
          limit: 100,
          total: 1,
          totalPages: 1,
        }),
      });
    });

    const flatList = [
      {
        id: IN_LOC_ROOT,
        countryId: IN_ID,
        parentId: null,
        level: 'COUNTRY',
        code: 'IN',
        name: 'India',
        isActive: true,
        parentName: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: IN_LOC_STATE,
        countryId: IN_ID,
        parentId: IN_LOC_ROOT,
        level: 'STATE',
        code: 'KA',
        name: 'Karnataka',
        isActive: true,
        parentName: 'India',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const buildTree = () => [
      {
        ...flatList[0]!,
        children: flatList.slice(1).map((node) => ({ ...node, children: [] })),
      },
    ];

    await page.route(`**/api/v1/countries/${IN_ID}/locations/tree`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(buildTree()),
      });
    });

    await page.route('**/api/v1/locations?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: flatList,
          page: 1,
          limit: 15,
          total: flatList.length,
          totalPages: 1,
        }),
      });
    });

    await page.route('**/api/v1/locations', async (route) => {
      if (route.request().method() === 'POST') {
        const created = {
          id: IN_LOC_DIST,
          countryId: IN_ID,
          parentId: IN_LOC_STATE,
          level: 'DISTRICT',
          code: 'BLR',
          name: 'Bengaluru Urban',
          isActive: true,
          parentName: 'Karnataka',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        };
        flatList.push(created);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(created),
        });
        return;
      }
      await route.continue();
    });

    await page.route(`**/api/v1/locations/*/descendants`, async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });

    await page.route(`**/api/v1/locations/${IN_LOC_STATE}/move`, async (route) => {
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          message: 'Circular hierarchy move rejected: target parent is a descendant',
        }),
      });
    });

    await page.goto('/admin/locations');
    await page.getByRole('button', { name: 'Create Location' }).click();
    await page.getByLabel('Parent Location').selectOption(IN_LOC_STATE);
    await page.getByLabel('Hierarchy Level').selectOption('DISTRICT');
    await page.getByLabel('Location Code').fill('BLR');
    await page.getByLabel('Location Name').fill('Bengaluru Urban');
    await page.getByRole('button', { name: 'Create Location' }).last().click();

    await expect(page.getByRole('status')).toContainText('Location Bengaluru Urban (BLR) created.');

    // Select Karnataka node & attempt backend-rejected move
    await page
      .getByRole('button', { name: /Karnataka/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Move Node' }).click();
    await page.getByRole('button', { name: 'Confirm Move' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Circular hierarchy move rejected' }),
    ).toBeVisible();
  });

  test('7 & 8. Authorized admin creates chapter and configures chapter scopes', async ({
    page,
  }) => {
    await mockAuthMe(page, {
      roles: ['COUNTRY_ADMIN'],
      permissions: ['country:read', 'location:read', 'chapter:read', 'chapter:manage'],
      country: { id: IN_ID, code: 'IN', name: 'India' },
    });

    const chapters: Array<Record<string, unknown>> = [];

    await page.route('**/api/v1/countries?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: IN_ID,
              code: 'IN',
              name: 'India',
              currencyCode: 'INR',
              timezone: 'Asia/Kolkata',
              supportedLanguages: ['en'],
              status: 'ACTIVE',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          page: 1,
          limit: 100,
          total: 1,
          totalPages: 1,
        }),
      });
    });

    await page.route('**/api/v1/locations?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: IN_LOC_DIST,
              countryId: IN_ID,
              parentId: IN_LOC_STATE,
              level: 'DISTRICT',
              code: 'BLR',
              name: 'Bengaluru Urban',
              isActive: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          page: 1,
          limit: 100,
          total: 1,
          totalPages: 1,
        }),
      });
    });

    await page.route('**/api/v1/chapters?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: chapters,
          page: 1,
          limit: 12,
          total: chapters.length,
          totalPages: 1,
        }),
      });
    });

    await page.route('**/api/v1/chapters', async (route) => {
      if (route.request().method() === 'POST') {
        const ch = {
          id: CHAP_ID,
          countryId: IN_ID,
          code: 'KA_URBAN',
          name: 'Bengaluru Chapter',
          status: 'ACTIVE',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          scopeCount: 0,
          scopes: [],
        };
        chapters.push(ch);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(ch),
        });
        return;
      }
      await route.continue();
    });

    await page.route(`**/api/v1/chapters/${CHAP_ID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(chapters[0]),
      });
    });

    await page.route(`**/api/v1/chapters/${CHAP_ID}/scopes`, async (route) => {
      const scopes = [
        {
          id: 'sc-1',
          countryId: IN_ID,
          chapterId: CHAP_ID,
          locationId: IN_LOC_DIST,
          locationCode: 'BLR',
          locationName: 'Bengaluru Urban',
          locationLevel: 'DISTRICT',
          locationIsActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ];
      if (chapters[0]) {
        chapters[0] = { ...chapters[0], scopeCount: 1, scopes };
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(scopes),
      });
    });

    await page.goto('/admin/chapters');
    await page.getByRole('button', { name: 'Create Chapter' }).click();
    await page.getByLabel('Chapter Code').fill('KA_URBAN');
    await page.getByLabel('Chapter Name').fill('Bengaluru Chapter');
    await page.getByRole('button', { name: 'Save Chapter' }).click();
    await expect(page.getByRole('status')).toContainText(
      'Chapter Bengaluru Chapter (KA_URBAN) created.',
    );

    // Configure chapter scopes via checkbox + confirm dialog
    await page
      .getByRole('checkbox', { name: /Bengaluru Urban/ })
      .first()
      .check();
    await page.getByRole('button', { name: 'Save Scopes' }).click();
    await page.getByRole('button', { name: 'Save Scopes' }).last().click();
    await expect(page.getByRole('status')).toContainText('Updated scopes for Bengaluru Chapter.');
  });

  test('9. Authorized admin assigns and revokes coordinator', async ({ page }) => {
    await mockAuthMe(page, {
      roles: ['COUNTRY_ADMIN'],
      permissions: [
        'country:read',
        'location:read',
        'chapter:read',
        'coordinator:read',
        'coordinator:manage',
      ],
      country: { id: IN_ID, code: 'IN', name: 'India' },
    });

    const assignments: Array<Record<string, unknown>> = [];

    await page.route('**/api/v1/countries?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: IN_ID,
              code: 'IN',
              name: 'India',
              currencyCode: 'INR',
              timezone: 'Asia/Kolkata',
              supportedLanguages: ['en'],
              status: 'ACTIVE',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          page: 1,
          limit: 100,
          total: 1,
          totalPages: 1,
        }),
      });
    });

    await page.route('**/api/v1/locations?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: IN_LOC_DIST,
              countryId: IN_ID,
              parentId: IN_LOC_STATE,
              level: 'DISTRICT',
              code: 'BLR',
              name: 'Bengaluru Urban',
              isActive: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          page: 1,
          limit: 100,
          total: 1,
          totalPages: 1,
        }),
      });
    });

    await page.route('**/api/v1/chapters?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], page: 1, limit: 100, total: 0, totalPages: 1 }),
      });
    });

    await page.route('**/api/v1/coordinator-assignments/candidates**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: CANDIDATE_PERSON_ID,
            legalName: 'Kavitha Nair',
            preferredName: 'Kavitha Nair',
            status: 'ACTIVE',
          },
        ]),
      });
    });

    await page.route('**/api/v1/coordinator-assignments?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: assignments,
          page: 1,
          limit: 12,
          total: assignments.length,
          totalPages: 1,
        }),
      });
    });

    await page.route('**/api/v1/coordinator-assignments', async (route) => {
      if (route.request().method() === 'POST') {
        const created = {
          id: ASSIGN_ID,
          countryId: IN_ID,
          personId: CANDIDATE_PERSON_ID,
          chapterId: null,
          locationId: IN_LOC_DIST,
          assignedByPersonId: '99999999-9999-4999-8999-999999999999',
          handoverToAssignmentId: null,
          status: 'ACTIVE',
          reason: 'District onboarding lead',
          startDate: '2026-01-01T00:00:00.000Z',
          endDate: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          person: {
            id: CANDIDATE_PERSON_ID,
            legalName: 'Kavitha Nair',
            preferredName: 'Kavitha Nair',
            status: 'ACTIVE',
          },
          location: { id: IN_LOC_DIST, code: 'BLR', name: 'Bengaluru Urban', level: 'DISTRICT' },
          chapter: null,
        };
        assignments.push(created);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(created),
        });
        return;
      }
      await route.continue();
    });

    await page.route(`**/api/v1/coordinator-assignments/${ASSIGN_ID}/revoke`, async (route) => {
      if (assignments[0]) {
        assignments[0] = { ...assignments[0], status: 'ENDED' };
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(assignments[0]),
      });
    });

    await page.goto('/admin/coordinators');
    await page.getByRole('button', { name: 'Assign Coordinator' }).click();
    await page.getByLabel('Candidate Person').selectOption(CANDIDATE_PERSON_ID);
    await page.getByLabel('Location Scope (optional if chapter set)').selectOption(IN_LOC_DIST);
    await page.getByLabel('Assignment Reason').fill('District onboarding lead');
    await page.getByRole('button', { name: 'Save Assignment' }).click();
    await expect(page.getByRole('status')).toContainText('Assigned Kavitha Nair as coordinator.');

    await page.getByRole('button', { name: 'Revoke' }).click();
    await page.getByRole('button', { name: 'Confirm Revoke' }).click();
    await expect(page.getByRole('status')).toContainText(
      'Coordinator assignment for Kavitha Nair marked ENDED.',
    );
  });

  test('10. Unauthorized MEMBER cannot access admin functionality', async ({ page }) => {
    await mockAuthMe(page, {
      roles: ['MEMBER'],
      permissions: ['membership:self:read'],
      country: { id: IN_ID, code: 'IN', name: 'India' },
    });

    await page.goto('/admin/countries');
    await expect(page.getByText('Access Denied')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'country:read' })).toBeVisible();
  });
});
