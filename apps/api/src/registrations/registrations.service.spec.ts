import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import {
  ConsentScope,
  ContactType,
  MembershipType,
  RegistrationApplicationStatus,
  RegistrationDocumentScanStatus,
  RegistrationDocumentUploadStatus,
} from '@prisma/client';
import { UserRole } from '@gitpronet/types';
import { type AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { resetApiEnvCache } from '../config/env.loader';
import { type PrismaService } from '../prisma/prisma.service';
import { type MalwareScannerService } from '../storage/malware-scanner.service';
import { type ObjectStorageService } from '../storage/object-storage.service';
import { RegistrationsService } from './registrations.service';

describe('RegistrationsService (Unit)', () => {
  const COUNTRY_ID = '11111111-1111-4111-8111-111111111111';
  const PERSON_ID = '22222222-2222-4222-8222-222222222222';
  const OTHER_PERSON_ID = '33333333-3333-4333-8333-333333333333';
  const APP_ID = '44444444-4444-4444-8444-444444444444';
  const TERM_ID = '55555555-5555-4555-8555-555555555555';

  const selfCtx: RequestSecurityContext = {
    personId: PERSON_ID,
    authIdentityId: '66666666-6666-4666-8666-666666666666',
    issuer: 'https://idp.example.org',
    authSessionId: '12121212-1212-4121-8121-121212121212',
    legalName: 'Asha Rao',
    preferredName: 'Asha',
    onboardingPending: true,
    countryId: COUNTRY_ID,
    activeCountry: { id: COUNTRY_ID, code: 'IN', name: 'India', currencyCode: 'INR', roles: [] },
    authorizedCountries: [],
    effectiveRoles: [],
    roleCodes: [],
    permissions: [],
    localityScopeIds: [],
    allowSensitiveInclusion: false,
    sessionExpiresAt: new Date('2027-01-01T00:00:00Z'),
  };

  const adminCtx: RequestSecurityContext = {
    personId: '77777777-7777-4777-8777-777777777777',
    authIdentityId: '88888888-8888-4888-8888-888888888888',
    issuer: 'https://idp.example.org',
    authSessionId: '13131313-1313-4131-8131-131313131313',
    legalName: 'Country Admin',
    preferredName: 'Admin',
    onboardingPending: false,
    countryId: COUNTRY_ID,
    activeCountry: {
      id: COUNTRY_ID,
      code: 'IN',
      name: 'India',
      currencyCode: 'INR',
      roles: [UserRole.COUNTRY_ADMIN],
    },
    authorizedCountries: [],
    effectiveRoles: [
      {
        id: '99999999-9999-4999-8999-999999999999',
        roleCode: UserRole.COUNTRY_ADMIN,
        countryId: COUNTRY_ID,
        locationId: null,
        chapterId: null,
        startDate: '2026-01-01T00:00:00Z',
        endDate: null,
      },
    ],
    roleCodes: [UserRole.COUNTRY_ADMIN],
    permissions: ['registration:review:read', 'registration:review:decide'],
    localityScopeIds: [],
    allowSensitiveInclusion: false,
    sessionExpiresAt: new Date('2027-01-01T00:00:00Z'),
  };

  beforeEach(() => {
    process.env.DATABASE_URL = 'postgresql://gitpronet_app:test@127.0.0.1:5432/gitpronet_test';
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    process.env.REGISTRATION_REQUIRE_CLEAN_SCAN = 'true';
    resetApiEnvCache();
  });

  function makeBaseApplication(overrides: Record<string, unknown> = {}) {
    return {
      id: APP_ID,
      applicationNumber: 'REG-IN-2026-0001',
      personId: PERSON_ID,
      countryId: COUNTRY_ID,
      countryConfigurationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      policyVersionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      membershipType: MembershipType.PROFESSIONAL,
      status: RegistrationApplicationStatus.IN_PROGRESS,
      version: 2,
      preferredLanguage: 'en',
      fullName: 'Asha Rao',
      primaryLocationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      pincode: '560001',
      professionalGroup: 'TECHNOLOGY_AND_AI',
      skills: ['TypeScript'],
      experienceYears: 5,
      availabilityStatus: 'AVAILABLE',
      eligibilityAnswers: { age18Plus: true },
      countrySpecificData: {},
      inclusionDraft: null,
      applicantNotes: null,
      correctionNotes: null,
      decisionReason: null,
      approvalMembershipId: null,
      submissionIdempotencyKey: null,
      reviewedByPersonId: null,
      lastSavedAt: new Date(),
      submittedAt: null,
      reviewStartedAt: null,
      reviewedAt: null,
      expiresAt: new Date(Date.now() + 86_400_000),
      createdAt: new Date(),
      updatedAt: new Date(),
      country: { id: COUNTRY_ID, code: 'IN', name: 'India' },
      requirementSnapshot: {
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        countryConfigurationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        policyVersionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        supportedLanguages: ['en', 'kn', 'hi'],
        requiredPersonalFields: ['fullName', 'primaryLocationId'],
        requiredContactTypes: [ContactType.EMAIL, ContactType.PHONE],
        requiredDocumentTypes: ['GOVERNMENT_ID'],
        requiredTermsIds: [TERM_ID],
        eligibilityQuestions: [{ key: 'age18Plus', label: '18+', required: true, type: 'boolean' }],
        countryFieldSchema: [],
        createdAt: new Date(),
      },
      documents: [
        {
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          applicationId: APP_ID,
          countryId: COUNTRY_ID,
          documentType: 'GOVERNMENT_ID',
          fileName: 'id.pdf',
          fileExtension: '.pdf',
          declaredMimeType: 'application/pdf',
          detectedMimeType: 'application/pdf',
          sizeBytes: BigInt(1024),
          sha256: 'a'.repeat(64),
          uploadStatus: RegistrationDocumentUploadStatus.UPLOADED,
          scanStatus: RegistrationDocumentScanStatus.CLEAN,
          scanEngine: 'clamav',
          scanDetails: 'OK',
          scannedAt: new Date(),
          uploadExpiresAt: new Date(),
          uploadedAt: new Date(),
          createdAt: new Date(),
        },
      ],
      consents: [
        {
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          applicationId: APP_ID,
          consentScope: ConsentScope.MEMBERSHIP_TERMS,
          membershipTermsId: TERM_ID,
          policyVersionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          consentTitle: 'Membership Terms',
          contentHash: 'hash',
          versionNumber: 1,
          granted: true,
          acceptedAt: new Date(),
        },
      ],
      statusHistory: [],
      reviews: [],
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
      createPresignedDownload: jest.fn().mockReturnValue({
        downloadUrl: 'https://api.example.test/api/v1/storage/signed-download?token=signed-tok',
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      }),
      deleteObject: jest.fn().mockResolvedValue(undefined),
    } as unknown as ObjectStorageService;
    const malwareScanner = {
      scanBuffer: jest.fn(),
    } as unknown as MalwareScannerService;

    return {
      service: new RegistrationsService(prisma, auditService, storageService, malwareScanner),
      auditService,
      storageService,
    };
  }

  it('rejects stale draft updates with 409 ConflictException', async () => {
    const app = makeBaseApplication({ version: 4 });
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(app),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(
      service.saveDraft(selfCtx, APP_ID, { version: 2, fullName: 'Updated' }),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks access to another person application even inside service layer', async () => {
    const app = makeBaseApplication({ personId: OTHER_PERSON_ID });
    const mockTx = {
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(app),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(service.getMyApplication(selfCtx, APP_ID)).rejects.toThrow(ForbiddenException);
  });

  it('returns existing submitted application idempotently on repeated submit key', async () => {
    const submittedApp = makeBaseApplication({
      status: RegistrationApplicationStatus.SUBMITTED,
      version: 3,
      submissionIdempotencyKey: 'same-idem-key-1234',
      submittedAt: new Date(),
    });
    const updateSpy = jest.fn();
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(submittedApp),
        update: updateSpy,
      },
      contact: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const { service } = makeHarness(mockTx);

    const res = await service.submitApplication(selfCtx, APP_ID, {
      version: 2,
      idempotencyKey: 'same-idem-key-1234',
    });

    expect(res.status).toBe('SUBMITTED');
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('blocks submission when required document is still PENDING_SCAN or INFECTED', async () => {
    const pendingDocApp = makeBaseApplication({
      documents: [
        {
          ...makeBaseApplication().documents[0],
          scanStatus: RegistrationDocumentScanStatus.PENDING_SCAN,
        },
      ],
    });
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(pendingDocApp),
      },
      contact: {
        findMany: jest.fn().mockResolvedValue([
          { contactType: ContactType.EMAIL, verifiedAt: new Date(), releasedAt: null },
          { contactType: ContactType.PHONE, verifiedAt: new Date(), releasedAt: null },
        ]),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(
      service.submitApplication(selfCtx, APP_ID, {
        version: 2,
        idempotencyKey: 'submit-key-unscanned',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate approval of already APPROVED application', async () => {
    const approvedApp = makeBaseApplication({
      status: RegistrationApplicationStatus.APPROVED,
      approvalMembershipId: '99999999-1111-4111-8111-999999999999',
    });
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(approvedApp),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(
      service.approveApplication(adminCtx, APP_ID, { notes: 'Duplicate try' }),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks reviewer from reviewing or approving their own application', async () => {
    const selfOwnedApp = makeBaseApplication({
      personId: adminCtx.personId,
      status: RegistrationApplicationStatus.SUBMITTED,
    });
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(selfOwnedApp),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(
      service.approveApplication(adminCtx, APP_ID, { notes: 'Self approve' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects unrequested field edits during NEEDS_CORRECTION when correctionFields is scoped', async () => {
    const corrApp = makeBaseApplication({
      status: RegistrationApplicationStatus.NEEDS_CORRECTION,
      reviews: [
        {
          id: '19191919-1919-4191-8191-191919191919',
          reviewerPersonId: adminCtx.personId,
          decision: 'NEEDS_CORRECTION',
          notes: 'Update pincode only',
          correctionFields: ['pincode'],
          createdAt: new Date(),
          resolvedAt: new Date(),
        },
      ],
    });
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(corrApp),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(
      service.saveDraft(selfCtx, APP_ID, { version: 2, fullName: 'Attempted Name Change' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks duplicate finalizeDocumentUpload on already UPLOADED document', async () => {
    const uploadedApp = makeBaseApplication({
      documents: [
        {
          ...makeBaseApplication().documents[0],
          uploadStatus: RegistrationDocumentUploadStatus.UPLOADED,
        },
      ],
    });
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(uploadedApp),
      },
    };
    const { service } = makeHarness(mockTx);

    await expect(
      service.finalizeDocumentUpload(selfCtx, APP_ID, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', {
        sha256: 'a'.repeat(64),
      }),
    ).rejects.toThrow(ConflictException);
  });

  it.each([
    RegistrationDocumentScanStatus.PENDING_SCAN,
    RegistrationDocumentScanStatus.SCANNING,
    RegistrationDocumentScanStatus.SCAN_FAILED,
    RegistrationDocumentScanStatus.INFECTED,
  ])(
    'blocks getSignedDocumentDownloadUrl when scanStatus is %s for both applicant and reviewer',
    async (scanStatus) => {
      const appWithDoc = makeBaseApplication({
        documents: [
          {
            ...makeBaseApplication().documents[0],
            uploadStatus: RegistrationDocumentUploadStatus.UPLOADED,
            scanStatus,
          },
        ],
      });
      const mockTx = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        registrationApplication: {
          findUnique: jest.fn().mockResolvedValue(appWithDoc),
        },
      };
      const { service, storageService } = makeHarness(mockTx);

      await expect(
        service.getSignedDocumentDownloadUrl(
          selfCtx,
          APP_ID,
          'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          'applicant',
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.getSignedDocumentDownloadUrl(
          adminCtx,
          APP_ID,
          'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          'reviewer',
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(storageService.createPresignedDownload).not.toHaveBeenCalled();
    },
  );

  it('allows getSignedDocumentDownloadUrl when scanStatus is CLEAN and UPLOADED', async () => {
    const cleanApp = makeBaseApplication();
    const mockTx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(cleanApp),
      },
    };
    const { service, storageService, auditService } = makeHarness(mockTx);

    const res = await service.getSignedDocumentDownloadUrl(
      selfCtx,
      APP_ID,
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      'applicant',
      { apiOriginBaseUrl: 'http://127.0.0.1:4000' },
    );

    expect(res.downloadUrl).toContain('signed-download');
    expect(storageService.createPresignedDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        countryId: COUNTRY_ID,
      }),
    );
    expect(auditService.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REGISTRATION_DOCUMENT_DOWNLOAD_SIGNED' }),
      mockTx,
    );
  });

  it('enqueues outbox delete job on deleteDocument and remains idempotent when already DELETED', async () => {
    const docId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const outboxCreate = jest.fn().mockResolvedValue({ id: 'outbox-1' });
    const outboxFindFirst = jest.fn().mockResolvedValue(null);
    const docUpdate = jest.fn().mockResolvedValue({});
    const appUpdate = jest.fn().mockResolvedValue({});

    const mockTxFirst = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(makeBaseApplication()),
        update: appUpdate,
      },
      registrationDocument: {
        update: docUpdate,
      },
      outboxEvent: {
        findFirst: outboxFindFirst,
        create: outboxCreate,
      },
    };
    const { service: s1, storageService: store1, auditService: audit1 } = makeHarness(mockTxFirst);
    const r1 = await s1.deleteDocument(selfCtx, APP_ID, docId);
    expect(r1).toEqual({ deleted: true, documentId: docId });
    expect(docUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: docId },
        data: expect.objectContaining({
          uploadStatus: RegistrationDocumentUploadStatus.DELETED,
          deletedAt: expect.any(Date),
        }),
      }),
    );
    expect(outboxCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'REGISTRATION_DOCUMENT_DELETE_REQUESTED',
          dedupKey: `delete:${docId}`,
          countryId: COUNTRY_ID,
        }),
      }),
    );
    expect(store1.deleteObject).not.toHaveBeenCalled();
    expect(audit1.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REGISTRATION_DOCUMENT_DELETED', critical: true }),
      mockTxFirst,
    );

    // Repeated call on already-DELETED document stays idempotent and skips duplicate outbox insert
    const alreadyDeletedApp = makeBaseApplication({
      documents: [
        {
          ...makeBaseApplication().documents[0],
          uploadStatus: RegistrationDocumentUploadStatus.DELETED,
        },
      ],
    });
    const outboxFindExisting = jest.fn().mockResolvedValue({ id: 'outbox-1' });
    const outboxCreateRepeat = jest.fn();
    const mockTxRepeat = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationApplication: {
        findUnique: jest.fn().mockResolvedValue(alreadyDeletedApp),
        update: jest.fn(),
      },
      registrationDocument: {
        update: jest.fn(),
      },
      outboxEvent: {
        findFirst: outboxFindExisting,
        create: outboxCreateRepeat,
      },
    };
    const { service: s2 } = makeHarness(mockTxRepeat);
    const r2 = await s2.deleteDocument(selfCtx, APP_ID, docId);
    expect(r2).toEqual({ deleted: true, documentId: docId });
    expect(outboxCreateRepeat).not.toHaveBeenCalled();
  });
});
