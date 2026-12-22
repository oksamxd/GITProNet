import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ChapterStatus } from '@prisma/client';
import { UserRole } from '@gitpronet/types';
import { type AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { type PrismaService } from '../prisma/prisma.service';
import { ChaptersService } from './chapters.service';

const INDIA_ID = '11111111-1111-4111-8111-111111111111';
const KENYA_ID = '22222222-2222-4222-8222-222222222222';
const CHAPTER_ID = '77777777-7777-4777-8777-777777777777';
const LOC_IN_1 = '88888888-8888-4888-8888-888888888881';
const LOC_KE_1 = '88888888-8888-4888-8888-888888888882';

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
    permissions: ['chapter:read', 'chapter:manage'],
    localityScopeIds: [],
    allowSensitiveInclusion: false,
    sessionExpiresAt: new Date(Date.now() + 3600_000),
    ...overrides,
  };
}

describe('ChaptersService (unit)', () => {
  it('rejects duplicate locationIds when assigning chapter scopes', async () => {
    const now = new Date();
    const mockTx = {
      chapter: {
        findUnique: jest.fn().mockResolvedValue({
          id: CHAPTER_ID,
          countryId: INDIA_ID,
          code: 'KA_01',
          name: 'Bengaluru Chapter',
          status: ChapterStatus.ACTIVE,
          createdAt: now,
          updatedAt: now,
          scopes: [],
          coordinatorAssignments: [],
        }),
      },
      location: { findMany: jest.fn() },
      chapterScope: { deleteMany: jest.fn(), createMany: jest.fn() },
    };

    const prisma = {
      runInContext: jest.fn(async (_ctx, cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;

    const service = new ChaptersService(prisma, audit);

    await expect(
      service.setChapterScopes(makeContext(), CHAPTER_ID, [LOC_IN_1, LOC_IN_1]),
    ).rejects.toThrow(BadRequestException);
    expect(mockTx.chapterScope.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects cross-country location scopes when configuring a chapter', async () => {
    const now = new Date();
    const mockTx = {
      chapter: {
        findUnique: jest.fn().mockResolvedValue({
          id: CHAPTER_ID,
          countryId: INDIA_ID,
          code: 'KA_01',
          name: 'Bengaluru Chapter',
          status: ChapterStatus.ACTIVE,
          createdAt: now,
          updatedAt: now,
          scopes: [],
          coordinatorAssignments: [],
        }),
      },
      location: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: LOC_KE_1, countryId: KENYA_ID, name: 'Nairobi' }]),
      },
      chapterScope: { deleteMany: jest.fn(), createMany: jest.fn() },
    };

    const prisma = {
      runInContext: jest.fn(async (_ctx, cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
    const audit = { recordEvent: jest.fn() } as unknown as AuditService;

    const service = new ChaptersService(prisma, audit);

    await expect(service.setChapterScopes(makeContext(), CHAPTER_ID, [LOC_KE_1])).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockTx.chapterScope.deleteMany).not.toHaveBeenCalled();
  });
});
