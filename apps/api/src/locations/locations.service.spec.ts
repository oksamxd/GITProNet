import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { LocationLevel } from '@prisma/client';
import { UserRole } from '@gitpronet/types';
import { type AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { type PrismaService } from '../prisma/prisma.service';
import { LocationsService } from './locations.service';

const INDIA_ID = '11111111-1111-4111-8111-111111111111';
const KENYA_ID = '22222222-2222-4222-8222-222222222222';
const PARENT_LOC_ID = '44444444-4444-4444-8444-444444444444';
const CHILD_LOC_ID = '55555555-5555-4555-8555-555555555555';
const GRANDCHILD_LOC_ID = '66666666-6666-4666-8666-666666666666';

function makeContext(overrides: Partial<RequestSecurityContext> = {}): RequestSecurityContext {
  return {
    personId: '33333333-3333-4333-8333-333333333333',
    authIdentityId: 'auth-1',
    issuer: 'https://idp.example.org',
    authSessionId: 'sess-1',
    legalName: 'Country Admin',
    preferredName: 'Country Admin',
    onboardingPending: false,
    countryId: INDIA_ID,
    activeCountry: null,
    authorizedCountries: [],
    effectiveRoles: [],
    roleCodes: [UserRole.COUNTRY_ADMIN],
    permissions: ['location:read', 'location:manage'],
    localityScopeIds: [],
    allowSensitiveInclusion: false,
    sessionExpiresAt: new Date(Date.now() + 3600_000),
    ...overrides,
  };
}

describe('LocationsService (unit)', () => {
  it('rejects self-parenting on moveLocation', async () => {
    const prisma = {
      location: {
        findUnique: jest.fn().mockResolvedValue({
          id: PARENT_LOC_ID,
          countryId: INDIA_ID,
          parentId: null,
          level: LocationLevel.STATE,
          code: 'KA',
          name: 'Karnataka',
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      },
      runInContext: jest.fn(),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;

    const service = new LocationsService(prisma, audit);

    await expect(service.moveLocation(makeContext(), PARENT_LOC_ID, PARENT_LOC_ID)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects circular hierarchy move into a descendant via LocationClosure', async () => {
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      location: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: PARENT_LOC_ID,
          countryId: INDIA_ID,
          parentId: null,
          code: 'KA',
        }),
        findUnique: jest.fn().mockResolvedValue({
          id: GRANDCHILD_LOC_ID,
          countryId: INDIA_ID,
        }),
        update: jest.fn(),
      },
      locationClosure: {
        findFirst: jest.fn().mockResolvedValue({
          ancestorId: PARENT_LOC_ID,
          descendantId: GRANDCHILD_LOC_ID,
          depth: 2,
        }),
      },
    };

    const prisma = {
      location: {
        findUnique: jest.fn().mockResolvedValue({
          id: PARENT_LOC_ID,
          countryId: INDIA_ID,
          parentId: null,
          level: LocationLevel.STATE,
          code: 'KA',
          name: 'Karnataka',
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      },
      runInContext: jest.fn(async (_ctx, cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;

    const service = new LocationsService(prisma, audit);

    await expect(
      service.moveLocation(makeContext(), PARENT_LOC_ID, GRANDCHILD_LOC_ID),
    ).rejects.toThrow(BadRequestException);
    expect(mockTx.location.update).not.toHaveBeenCalled();
  });

  it('rejects cross-country parent assignment when creating a location', async () => {
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      country: {
        findUnique: jest.fn().mockResolvedValue({ id: INDIA_ID }),
      },
      location: {
        findUnique: jest.fn().mockResolvedValue({
          id: CHILD_LOC_ID,
          countryId: KENYA_ID,
        }),
        create: jest.fn(),
      },
    };

    const prisma = {
      runInContext: jest.fn(async (_ctx, cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;

    const service = new LocationsService(prisma, audit);

    await expect(
      service.createLocation(makeContext(), {
        countryId: INDIA_ID,
        parentId: CHILD_LOC_ID,
        level: LocationLevel.DISTRICT,
        code: 'BLR',
        name: 'Bengaluru',
        isActive: true,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(mockTx.location.create).not.toHaveBeenCalled();
  });

  it('enforces LOCAL_COORDINATOR localityScopeIds boundary when reading a location', async () => {
    const prisma = {
      location: {
        findUnique: jest.fn().mockResolvedValue({
          id: CHILD_LOC_ID,
          countryId: INDIA_ID,
          parentId: PARENT_LOC_ID,
          level: LocationLevel.DISTRICT,
          code: 'BLR',
          name: 'Bengaluru',
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          parent: { name: 'Karnataka' },
        }),
      },
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;

    const service = new LocationsService(prisma, audit);
    const coordinatorCtx = makeContext({
      roleCodes: [UserRole.LOCAL_COORDINATOR],
      permissions: ['location:read'],
      localityScopeIds: [GRANDCHILD_LOC_ID],
    });

    await expect(service.getLocationById(coordinatorCtx, CHILD_LOC_ID)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
