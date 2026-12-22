import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { CoordinatorAssignmentStatus } from '@prisma/client';
import { UserRole } from '@gitpronet/types';
import { type AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { type PrismaService } from '../prisma/prisma.service';
import { CoordinatorAssignmentsService } from './coordinator-assignments.service';

const INDIA_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_PERSON_ID = '33333333-3333-4333-8333-333333333333';
const TARGET_PERSON_ID = '99999999-9999-4999-8999-999999999999';
const LOC_ID = '88888888-8888-4888-8888-888888888881';
const ASSIGN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeContext(overrides: Partial<RequestSecurityContext> = {}): RequestSecurityContext {
  return {
    personId: ADMIN_PERSON_ID,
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
    permissions: ['coordinator:read', 'coordinator:manage'],
    localityScopeIds: [],
    allowSensitiveInclusion: false,
    sessionExpiresAt: new Date(Date.now() + 3600_000),
    ...overrides,
  };
}

describe('CoordinatorAssignmentsService (unit)', () => {
  it('blocks coordinator self-assignment even for an administrator', async () => {
    const prisma = { runInContext: jest.fn() } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;
    const service = new CoordinatorAssignmentsService(prisma, audit);

    await expect(
      service.createAssignment(makeContext(), {
        countryId: INDIA_ID,
        personId: ADMIN_PERSON_ID,
        locationId: LOC_ID,
        reason: 'Self escalation attempt',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('requires either chapterId or locationId when creating an assignment', async () => {
    const mockTx = {
      country: { findUnique: jest.fn().mockResolvedValue({ id: INDIA_ID }) },
      person: {
        findUnique: jest.fn().mockResolvedValue({ id: TARGET_PERSON_ID, status: 'ACTIVE' }),
      },
    };
    const prisma = {
      runInContext: jest.fn(async (_ctx, cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;
    const service = new CoordinatorAssignmentsService(prisma, audit);

    await expect(
      service.createAssignment(makeContext(), {
        countryId: INDIA_ID,
        personId: TARGET_PERSON_ID,
        locationId: null,
        chapterId: null,
        reason: 'Missing scope',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects revoking an assignment that is already ENDED', async () => {
    const now = new Date();
    const prisma = {
      coordinatorAssignment: {
        findUnique: jest.fn().mockResolvedValue({
          id: ASSIGN_ID,
          countryId: INDIA_ID,
          personId: TARGET_PERSON_ID,
          locationId: LOC_ID,
          chapterId: null,
          assignedByPersonId: ADMIN_PERSON_ID,
          handoverToAssignmentId: null,
          status: CoordinatorAssignmentStatus.ENDED,
          reason: 'Old',
          startDate: now,
          endDate: now,
          createdAt: now,
          updatedAt: now,
          person: {
            id: TARGET_PERSON_ID,
            legalName: 'Coord User',
            preferredName: null,
            status: 'ACTIVE',
          },
          location: { id: LOC_ID, code: 'KA', name: 'Karnataka', level: 'STATE' },
          chapter: null,
        }),
      },
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;
    const service = new CoordinatorAssignmentsService(prisma, audit);

    await expect(
      service.revokeAssignment(makeContext(), ASSIGN_ID, {
        status: 'ENDED',
        reason: 'Duplicate revoke',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
