import { ConflictException, ForbiddenException } from '@nestjs/common';
import { CountryStatus } from '@prisma/client';
import { UserRole } from '@gitpronet/types';
import { type AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { type PrismaService } from '../prisma/prisma.service';
import { CountriesService } from './countries.service';

const INDIA_ID = '11111111-1111-4111-8111-111111111111';
const KENYA_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_PERSON_ID = '33333333-3333-4333-8333-333333333333';

function makeContext(overrides: Partial<RequestSecurityContext> = {}): RequestSecurityContext {
  return {
    personId: ADMIN_PERSON_ID,
    authIdentityId: 'auth-1',
    issuer: 'https://idp.example.org',
    authSessionId: 'sess-1',
    legalName: 'Global Admin',
    preferredName: 'Global Admin',
    onboardingPending: false,
    countryId: INDIA_ID,
    activeCountry: null,
    authorizedCountries: [],
    effectiveRoles: [],
    roleCodes: [UserRole.GLOBAL_ADMIN],
    permissions: [
      'country:read',
      'country:create',
      'country:config:manage',
      'country:lifecycle:manage',
    ],
    localityScopeIds: [],
    allowSensitiveInclusion: false,
    sessionExpiresAt: new Date(Date.now() + 3600_000),
    ...overrides,
  };
}

describe('CountriesService (unit)', () => {
  it('blocks non-GLOBAL_ADMIN from creating a country', async () => {
    const prisma = { runInContext: jest.fn() } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;
    const service = new CountriesService(prisma, audit);

    const countryAdminCtx = makeContext({
      roleCodes: [UserRole.COUNTRY_ADMIN],
      permissions: ['country:read', 'country:config:manage'],
    });

    await expect(
      service.createCountry(countryAdminCtx, {
        code: 'KE',
        name: 'Kenya',
        currencyCode: 'KES',
        timezone: 'Africa/Nairobi',
        supportedLanguages: ['en'],
        status: CountryStatus.PLANNED,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents deactivation when active memberships, locations, chapters, coordinators, or cases exist', async () => {
    const mockTx = {
      country: {
        findUnique: jest.fn().mockResolvedValue({
          id: INDIA_ID,
          code: 'IN',
          name: 'India',
          status: CountryStatus.ACTIVE,
        }),
        update: jest.fn(),
      },
      membership: { count: jest.fn().mockResolvedValue(2) },
      location: { count: jest.fn().mockResolvedValue(1) },
      chapter: { count: jest.fn().mockResolvedValue(0) },
      coordinatorAssignment: { count: jest.fn().mockResolvedValue(1) },
      supportCase: { count: jest.fn().mockResolvedValue(0) },
    };

    const prisma = {
      runInContext: jest.fn(async (_ctx, cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;

    const service = new CountriesService(prisma, audit);

    await expect(service.deactivateCountry(makeContext(), INDIA_ID)).rejects.toThrow(
      ConflictException,
    );
    expect(mockTx.country.update).not.toHaveBeenCalled();
    expect(audit.recordEvent).not.toHaveBeenCalled();
  });

  it('deactivates country cleanly when all dependencies are closed/inactive and records critical audit', async () => {
    const now = new Date();
    const mockTx = {
      country: {
        findUnique: jest.fn().mockResolvedValue({
          id: KENYA_ID,
          code: 'KE',
          name: 'Kenya',
          currencyCode: 'KES',
          timezone: 'Africa/Nairobi',
          supportedLanguages: ['en'],
          status: CountryStatus.ACTIVE,
          createdAt: now,
          updatedAt: now,
        }),
        update: jest.fn().mockResolvedValue({
          id: KENYA_ID,
          code: 'KE',
          name: 'Kenya',
          currencyCode: 'KES',
          timezone: 'Africa/Nairobi',
          supportedLanguages: ['en'],
          status: CountryStatus.INACTIVE,
          createdAt: now,
          updatedAt: now,
        }),
      },
      membership: { count: jest.fn().mockResolvedValue(0) },
      location: { count: jest.fn().mockResolvedValue(0) },
      chapter: { count: jest.fn().mockResolvedValue(0) },
      coordinatorAssignment: { count: jest.fn().mockResolvedValue(0) },
      supportCase: { count: jest.fn().mockResolvedValue(0) },
    };

    const prisma = {
      runInContext: jest.fn(async (_ctx, cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn().mockResolvedValue({}) } as unknown as AuditService;

    const service = new CountriesService(prisma, audit);
    const result = await service.deactivateCountry(makeContext(), KENYA_ID);

    expect(result.status).toBe('INACTIVE');
    expect(audit.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'COUNTRY_DEACTIVATED',
        countryId: KENYA_ID,
        critical: true,
      }),
      mockTx,
    );
  });

  it('creates sequential immutable configuration versions when updating configuration', async () => {
    const now = new Date();
    const countryRow = {
      id: INDIA_ID,
      code: 'IN',
      name: 'India',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
      supportedLanguages: ['en'],
      status: CountryStatus.ACTIVE,
      createdAt: now,
      updatedAt: now,
    };
    const createdConfig = {
      id: 'cfg-2',
      countryId: INDIA_ID,
      versionNumber: 2,
      isCurrent: true,
      membershipConfig: { maxAge: 99 },
      campaignConfig: { target: 100000 },
      effectiveFrom: now,
      effectiveTo: null,
      approvedByPersonId: ADMIN_PERSON_ID,
      approvedAt: now,
      createdAt: now,
    };
    const mockTx = {
      country: {
        findUnique: jest.fn().mockResolvedValue(countryRow),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          ...countryRow,
          configurations: [createdConfig],
          domains: [],
        }),
      },
      countryConfiguration: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cfg-1',
          countryId: INDIA_ID,
          versionNumber: 1,
          isCurrent: true,
        }),
        aggregate: jest.fn().mockResolvedValue({
          _max: { versionNumber: 1 },
        }),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue(createdConfig),
        findMany: jest.fn().mockResolvedValue([]),
      },
      countryDomain: {
        updateMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const prisma = {
      country: {
        findUnique: jest.fn().mockResolvedValue({
          id: INDIA_ID,
          code: 'IN',
          name: 'India',
          currencyCode: 'INR',
          timezone: 'Asia/Kolkata',
          supportedLanguages: ['en'],
          status: CountryStatus.ACTIVE,
          createdAt: now,
          updatedAt: now,
        }),
      },
      runInContext: jest.fn(async (_ctx, cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn().mockResolvedValue({}) } as unknown as AuditService;

    const service = new CountriesService(prisma, audit);
    const response = await service.updateConfiguration(makeContext(), INDIA_ID, {
      membershipConfig: { maxAge: 99 },
      campaignConfig: { target: 100000 },
    });

    expect(mockTx.countryConfiguration.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ versionNumber: 2, isCurrent: true }),
      }),
    );
    expect(response.currentConfiguration?.versionNumber).toBe(2);
    expect(audit.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'COUNTRY_CONFIGURATION_UPDATED',
        critical: true,
      }),
      mockTx,
    );
  });
});
