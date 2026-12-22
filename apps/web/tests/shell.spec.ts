import { expect, test } from '@playwright/test';

const SHELL_ROUTES = [
  { path: '/', heading: 'GITProNet Membership & JANA Sponsorship Platform' },
  { path: '/login', heading: 'Sign in to GITProNet' },
  { path: '/register', heading: 'Membership Registration' },
  { path: '/member', heading: 'Member Workspace' },
  { path: '/sponsor', heading: 'Sponsor Workspace' },
  { path: '/admin', heading: 'Administrator Workspace' },
] as const;

test.describe('Application Shell & OIDC Auth UI', () => {
  for (const route of SHELL_ROUTES) {
    test(`renders ${route.path} without uncaught errors`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.goto(route.path);
      await expect(page.getByText(route.heading, { exact: false }).first()).toBeVisible();
      expect(pageErrors).toEqual([]);
    });
  }

  test('login page renders OIDC initiation link and displays callback error notice', async ({
    page,
  }) => {
    await page.goto('/login?error=access_denied&returnTo=/member');
    await expect(page.getByRole('alert').filter({ hasText: 'access_denied' })).toBeVisible();
    const oidcButton = page.getByRole('link', { name: 'Continue with OpenID Connect' });
    await expect(oidcButton).toBeVisible();
    await expect(oidcButton).toHaveAttribute('href', /\/api\/v1\/auth\/login\?returnTo=%2Fmember$/);
  });

  test('authenticated session from /auth/me displays active country selector and role context', async ({
    page,
  }) => {
    await page.route('**/api/v1/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          authenticated: true,
          personId: '11111111-1111-4111-8111-111111111111',
          authIdentityId: '22222222-2222-4222-8222-222222222222',
          issuer: 'http://localhost:8080/realms/gitpronet-dev',
          legalName: 'Asha Rao',
          preferredName: 'Asha',
          onboardingPending: false,
          activeCountry: {
            id: '33333333-3333-4333-8333-333333333333',
            code: 'IN',
            name: 'India',
            currencyCode: 'INR',
            roles: ['MEMBER'],
          },
          authorizedCountries: [
            {
              id: '33333333-3333-4333-8333-333333333333',
              code: 'IN',
              name: 'India',
              currencyCode: 'INR',
              roles: ['MEMBER'],
            },
          ],
          effectiveRoles: [
            {
              id: '44444444-4444-4444-8444-444444444444',
              roleCode: 'MEMBER',
              countryId: '33333333-3333-4333-8333-333333333333',
              locationId: null,
              chapterId: null,
              startDate: '2026-01-01T00:00:00.000Z',
              endDate: null,
            },
          ],
          permissions: ['membership:self:read'],
          localityScopeIds: [],
          allowSensitiveInclusion: false,
          sessionExpiresAt: '2026-12-12T00:00:00.000Z',
        }),
      });
    });

    await page.goto('/member');
    await expect(page.getByText('Authenticated Security Context Active')).toBeVisible();
    await expect(page.getByLabel('Active country context')).toHaveValue(
      '33333333-3333-4333-8333-333333333333',
    );
    await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();
  });
});
