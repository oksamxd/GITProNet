import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  ContactType,
  EntitlementPurpose,
  EntitlementStatus,
  FundingStatus,
  MembershipType,
  ProfessionalGroup,
  RegistrationDocumentScanStatus,
  RegistrationDocumentUploadStatus,
  RegistrationStatus,
} from '@prisma/client';
import { UserRole } from '@gitpronet/types';
import { type AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { resetApiEnvCache } from '../config/env.loader';
import { type PrismaService } from '../prisma/prisma.service';
import { type MalwareScannerService } from '../storage/malware-scanner.service';
import { type ObjectStorageService } from '../storage/object-storage.service';
import { MembersService } from './members.service';

describe('MembersService (Unit)', () => {
  const COUNTRY_ID = '11111111-1111-4111-8111-111111111111';
  const PERSON_ID = '22222222-2222-4222-8222-222222222222';
  const MEMBERSHIP_ID = '33333333-3333-4333-8333-333333333333';
  const PROFILE_ID = '44444444-4444-4444-8444-444444444444';
  const LOCATION_ID = '55555555-5555-4555-8555-555555555555';
  const PHOTO_ID = '66666666-6666-4666-8666-666666666666';

  const memberCtx: RequestSecurityContext = {
    personId: PERSON_ID,
    authIdentityId: '77777777-7777-4777-8777-777777777777',
    issuer: 'https://idp.example.org',
    authSessionId: '88888888-8888-4888-8888-888888888888',
    legalName: 'Asha Rao',
    preferredName: 'Asha',
    onboardingPending: false,
    countryId: COUNTRY_ID,
    activeCountry: {
      id: COUNTRY_ID,
      code: 'IN',
      name: 'India',
      currencyCode: 'INR',
      roles: [UserRole.MEMBER],
    },
    authorizedCountries: [],
    effectiveRoles: [],
    roleCodes: [UserRole.MEMBER],
    permissions: ['membership:self:read', 'membership:self:write'],
    localityScopeIds: [],
    allowSensitiveInclusion: false,
    sessionExpiresAt: new Date('2027-01-01T00:00:00Z'),
  };

  beforeEach(() => {
    process.env.DATABASE_URL = 'postgresql://gitpronet_app:test@127.0.0.1:5432/gitpronet_test';
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    process.env.APP_BASE_URL = 'http://localhost:4000';
    resetApiEnvCache();
  });

  function makeMembershipRecord(overrides: Record<string, unknown> = {}) {
    const now = new Date('2026-06-01T00:00:00Z');
    return {
      id: MEMBERSHIP_ID,
      personId: PERSON_ID,
      countryId: COUNTRY_ID,
      membershipType: MembershipType.PROFESSIONAL,
      registrationStatus: RegistrationStatus.VERIFIED,
      fundingStatus: FundingStatus.UNFUNDED,
      version: 1,
      submittedAt: now,
      verifiedAt: now,
      activatedAt: null,
      closedAt: null,
      createdAt: now,
      updatedAt: now,
      person: {
        id: PERSON_ID,
        legalName: 'Asha Rao',
        preferredName: 'Asha',
        primaryLocale: 'en',
      },
      country: {
        id: COUNTRY_ID,
        code: 'IN',
        name: 'India',
        currencyCode: 'INR',
        supportedLanguages: ['en', 'kn', 'hi'],
      },
      identifier: {
        identifierValue: 'GIT-IN-2026-AABBCCDD',
        issuedAt: now,
      },
      profiles: [
        {
          id: PROFILE_ID,
          membershipId: MEMBERSHIP_ID,
          countryId: COUNTRY_ID,
          version: 1,
          isCurrent: true,
          fullName: 'Asha Rao',
          preferredLanguage: 'en',
          primaryLocationId: LOCATION_ID,
          primaryLocation: { id: LOCATION_ID, name: 'Bengaluru Urban' },
          pincode: '560001',
          professionalGroup: ProfessionalGroup.TECHNOLOGY_AND_AI,
          skills: ['TypeScript'],
          experienceYears: 5,
          availabilityStatus: 'AVAILABLE',
          updatedAt: now,
        },
      ],
      entitlements: [
        {
          id: '99999999-9999-4999-8999-999999999999',
          purpose: EntitlementPurpose.MEMBERSHIP_ENROLLMENT,
          periodStart: now,
          periodEnd: new Date('2027-06-01T00:00:00Z'),
          entitlementStatus: EntitlementStatus.PENDING,
          fundingStatus: FundingStatus.UNFUNDED,
        },
      ],
      history: [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          version: 1,
          previousRegistrationStatus: null,
          newRegistrationStatus: RegistrationStatus.VERIFIED,
          previousFundingStatus: null,
          newFundingStatus: FundingStatus.UNFUNDED,
          reason: 'Converted from approved registration',
          createdAt: now,
        },
      ],
      profilePhotos: [],
      ...overrides,
    };
  }

  function makeHarness(mockTx: Record<string, unknown>) {
    const prisma = {
      runInContext: jest.fn(async (_ctx, cb: (tx: unknown) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;
    const auditService = {
      recordEvent: jest.fn().mockResolvedValue({}),
    } as unknown as AuditService;
    const storageService = {
      getProviderAndBucket: jest.fn().mockReturnValue({ provider: 'local', bucket: 'test-bucket' }),
      createPresignedUpload: jest.fn().mockReturnValue({
        uploadUrl: 'http://localhost:4000/api/v1/storage/signed-upload?token=up',
        requiredHeaders: { 'Content-Type': 'image/jpeg' },
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      }),
      createPresignedDownload: jest.fn().mockReturnValue({
        downloadUrl: 'http://localhost:4000/api/v1/storage/signed-download?token=dl',
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      }),
      inspectAndVerifyUploadedObject: jest.fn().mockResolvedValue({
        detectedMimeType: 'image/jpeg',
        sizeBytes: 1024,
        sha256: 'a'.repeat(64),
      }),
      readObjectBytes: jest.fn().mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff, 0xe0])),
    } as unknown as ObjectStorageService;
    const malwareScanner = {
      scanBuffer: jest
        .fn()
        .mockResolvedValue({ provider: 'clamav', status: 'CLEAN', details: 'OK' }),
    } as unknown as MalwareScannerService;

    return {
      service: new MembersService(prisma, auditService, storageService, malwareScanner),
      auditService,
      storageService,
      malwareScanner,
    };
  }

  it('retrieves member workspace profile with location hierarchy, chapters, contacts, entitlements, and history', async () => {
    const record = makeMembershipRecord();
    const mockTx = {
      membership: { findUnique: jest.fn().mockResolvedValue(record) },
      locationClosure: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { ancestor: { id: LOCATION_ID, level: 'DISTRICT', code: 'BLR', name: 'Bengaluru' } },
          ]),
      },
      chapterScope: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { chapter: { id: 'chap-1', code: 'KA-BLR', name: 'Bengaluru Chapter' } },
          ]),
      },
      contact: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c-1',
            contactType: ContactType.EMAIL,
            valueNormalized: 'asha@example.org',
            isPrimary: true,
            verifiedAt: new Date('2026-06-01T00:00:00Z'),
          },
        ]),
      },
    };
    const { service } = makeHarness(mockTx);

    const profile = await service.getMyProfile(memberCtx);

    expect(profile.identifier?.identifierValue).toBe('GIT-IN-2026-AABBCCDD');
    expect(profile.profile.locationHierarchy).toHaveLength(1);
    expect(profile.profile.associatedChapters).toEqual([
      { id: 'chap-1', code: 'KA-BLR', name: 'Bengaluru Chapter' },
    ]);
    expect(profile.entitlements).toHaveLength(1);
    expect(profile.history).toHaveLength(1);
    expect(profile.contacts).toHaveLength(1);
  });

  it('fails closed when active countryId is missing', async () => {
    const { service } = makeHarness({});
    await expect(service.getMyProfile({ ...memberCtx, countryId: null })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('rejects stale profile version update with 409 ConflictException', async () => {
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      membership: {
        findUnique: jest.fn().mockResolvedValue(
          makeMembershipRecord({
            profiles: [{ ...makeMembershipRecord().profiles[0], version: 3 }],
          }),
        ),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(
      service.updateMyProfile(memberCtx, {
        version: 1,
        fullName: 'Asha Rao',
        preferredLanguage: 'en',
        primaryLocationId: LOCATION_ID,
        pincode: '560001',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects student attempting to set professionalGroup or unsupported language', async () => {
    const studentMembership = makeMembershipRecord({
      membershipType: MembershipType.STUDENT,
      profiles: [{ ...makeMembershipRecord().profiles[0], professionalGroup: null }],
    });
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      membership: { findUnique: jest.fn().mockResolvedValue(studentMembership) },
      location: { findUnique: jest.fn().mockResolvedValue({ id: LOCATION_ID, isActive: true }) },
    };
    const { service } = makeHarness(mockTx);

    await expect(
      service.updateMyProfile(memberCtx, {
        version: 1,
        fullName: 'Student Name',
        preferredLanguage: 'en',
        primaryLocationId: LOCATION_ID,
        pincode: '560001',
        professionalGroup: 'TECHNOLOGY_AND_AI',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateMyProfile(memberCtx, {
        version: 1,
        fullName: 'Student Name',
        preferredLanguage: 'fr',
        primaryLocationId: LOCATION_ID,
        pincode: '560001',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents releasing the sole remaining verified contact and non-owner contact access', async () => {
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      contact: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c-1',
          personId: PERSON_ID,
          contactType: ContactType.EMAIL,
          verifiedAt: new Date(),
          releasedAt: null,
        }),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(service.releaseContact(memberCtx, 'c-1')).rejects.toThrow(BadRequestException);

    const outsiderTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      contact: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'c-2',
          personId: '99999999-9999-4999-8999-999999999999',
          contactType: ContactType.EMAIL,
          verifiedAt: new Date(),
          releasedAt: null,
        }),
      },
    };
    const { service: outsiderService } = makeHarness(outsiderTx);
    await expect(outsiderService.releaseContact(memberCtx, 'c-2')).rejects.toThrow(
      NotFoundException,
    );
  });

  it.each([
    RegistrationDocumentScanStatus.PENDING_SCAN,
    RegistrationDocumentScanStatus.SCANNING,
    RegistrationDocumentScanStatus.SCAN_FAILED,
    RegistrationDocumentScanStatus.INFECTED,
  ])('denies profile photo signed download when scanStatus is %s', async (scanStatus) => {
    const mockTx = {
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: PHOTO_ID,
          membershipId: MEMBERSHIP_ID,
          personId: PERSON_ID,
          countryId: COUNTRY_ID,
          storageBucket: 'test-bucket',
          storageKey: 'members/photo.jpg',
          uploadStatus: RegistrationDocumentUploadStatus.UPLOADED,
          scanStatus,
          deletedAt: null,
        }),
      },
    };
    const { service, storageService } = makeHarness(mockTx);

    await expect(service.getSignedPhotoDownloadUrl(memberCtx, PHOTO_ID)).rejects.toThrow(
      ForbiddenException,
    );
    expect(storageService.createPresignedDownload).not.toHaveBeenCalled();
  });

  it('queues outbox purge on deletePhoto and remains idempotent when already DELETED', async () => {
    const photoUpdate = jest.fn().mockResolvedValue({});
    const outboxCreate = jest.fn().mockResolvedValue({ id: 'out-1' });
    const mockTx = {
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: PHOTO_ID,
          membershipId: MEMBERSHIP_ID,
          personId: PERSON_ID,
          countryId: COUNTRY_ID,
          storageBucket: 'test-bucket',
          storageKey: 'members/photo.jpg',
          uploadStatus: RegistrationDocumentUploadStatus.UPLOADED,
        }),
        update: photoUpdate,
      },
      outboxEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: outboxCreate,
      },
    };
    const { service, auditService } = makeHarness(mockTx);
    const res = await service.deletePhoto(memberCtx, PHOTO_ID);

    expect(res).toEqual({ deleted: true, photoId: PHOTO_ID });
    expect(photoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          uploadStatus: RegistrationDocumentUploadStatus.DELETED,
          isCurrent: false,
          deletedAt: expect.any(Date),
        }),
      }),
    );
    expect(outboxCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
          dedupKey: `delete-photo:${PHOTO_ID}`,
        }),
      }),
    );
    expect(auditService.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'MEMBER_PHOTO_DELETED', critical: true }),
      mockTx,
    );
  });

  it('denies stale photo finalization from displacing a newer CLEAN photo and rejects deleted photo finalization', async () => {
    const staleUpdate = jest.fn().mockResolvedValue({
      id: PHOTO_ID,
      membershipId: MEMBERSHIP_ID,
      storageBucket: 'test-bucket',
      storageKey: 'members/stale.jpg',
      fileName: 'stale.jpg',
      declaredMimeType: 'image/jpeg',
      detectedMimeType: 'image/jpeg',
      uploadStatus: RegistrationDocumentUploadStatus.SUPERSEDED,
      scanStatus: RegistrationDocumentScanStatus.CLEAN,
      isCurrent: false,
      sizeBytes: BigInt(1024),
      scannedAt: new Date('2026-06-01T00:05:00Z'),
      uploadedAt: new Date('2026-06-01T00:04:00Z'),
      uploadExpiresAt: new Date('2027-01-01T00:00:00Z'),
      createdAt: new Date('2026-06-01T00:00:00Z'),
    });
    const outboxCreate = jest.fn().mockResolvedValue({ id: 'out-stale' });
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: PHOTO_ID,
          membershipId: MEMBERSHIP_ID,
          personId: PERSON_ID,
          countryId: COUNTRY_ID,
          storageBucket: 'test-bucket',
          storageKey: 'members/stale.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: BigInt(1024),
          uploadStatus: RegistrationDocumentUploadStatus.PENDING_UPLOAD,
          uploadExpiresAt: new Date('2027-01-01T00:00:00Z'),
          createdAt: new Date('2026-06-01T00:00:00Z'),
          deletedAt: null,
        }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: PHOTO_ID,
          membershipId: MEMBERSHIP_ID,
          personId: PERSON_ID,
          countryId: COUNTRY_ID,
          storageBucket: 'test-bucket',
          storageKey: 'members/stale.jpg',
          uploadStatus: RegistrationDocumentUploadStatus.PENDING_UPLOAD,
          createdAt: new Date('2026-06-01T00:00:00Z'),
          deletedAt: null,
        }),
        findFirst: jest.fn().mockResolvedValue({ id: '99999999-9999-4999-8999-999999999998' }),
        update: staleUpdate,
      },
      outboxEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: outboxCreate,
      },
    };
    const { service } = makeHarness(mockTx);
    const finalized = await service.finalizePhotoUpload(memberCtx, PHOTO_ID, {
      sha256: 'a'.repeat(64),
    });
    expect(finalized.isCurrent).toBe(false);
    expect(finalized.uploadStatus).toBe(RegistrationDocumentUploadStatus.SUPERSEDED);
    expect(outboxCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
          dedupKey: `delete-photo:${PHOTO_ID}`,
        }),
      }),
    );

    const deletedTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: PHOTO_ID,
          membershipId: MEMBERSHIP_ID,
          personId: PERSON_ID,
          countryId: COUNTRY_ID,
          storageBucket: 'test-bucket',
          storageKey: 'members/deleted.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: BigInt(1024),
          uploadStatus: RegistrationDocumentUploadStatus.PENDING_UPLOAD,
          uploadExpiresAt: new Date('2027-01-01T00:00:00Z'),
          createdAt: new Date('2026-06-01T00:00:00Z'),
          deletedAt: new Date('2026-06-02T00:00:00Z'),
        }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: PHOTO_ID,
          membershipId: MEMBERSHIP_ID,
          personId: PERSON_ID,
          countryId: COUNTRY_ID,
          storageBucket: 'test-bucket',
          storageKey: 'members/deleted.jpg',
          uploadStatus: RegistrationDocumentUploadStatus.PENDING_UPLOAD,
          createdAt: new Date('2026-06-01T00:00:00Z'),
          deletedAt: new Date('2026-06-02T00:00:00Z'),
        }),
      },
    };
    const { service: deletedService } = makeHarness(deletedTx);
    await expect(
      deletedService.finalizePhotoUpload(memberCtx, PHOTO_ID, { sha256: 'a'.repeat(64) }),
    ).rejects.toThrow(ConflictException);
  });
});
