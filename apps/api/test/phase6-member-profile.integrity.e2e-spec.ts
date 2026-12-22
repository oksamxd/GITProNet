import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ChapterStatus,
  CountryStatus,
  EntitlementPurpose,
  EntitlementStatus,
  FundingStatus,
  LocationLevel,
  MembershipReviewType,
  MembershipType,
  PrismaClient,
  ProfessionalGroup,
  RegistrationStatus,
  ReviewDecision,
  RoleAssignmentStatus,
  SystemRoleCode,
} from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { AuditService } from '../src/audit/audit.service';
import { SessionService } from '../src/auth/session.service';
import { resetApiEnvCache } from '../src/config/env.loader';
import { ContactOtpDeliveryAdapter } from '../src/registrations/contact-verification.service';
import { runControlledSeed } from '../prisma/seed';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

describe('Phase 6 Member Profile Management (Real PostgreSQL 18 NOBYPASSRLS)', () => {
  const runTag = crypto.randomUUID().slice(0, 8).toUpperCase();
  let originalDbUrl: string;
  let tmpStorageDir: string;
  let adminPrisma: PrismaClient;
  let app: INestApplication;
  let sessionService: SessionService;
  let auditService: AuditService;
  let otpAdapter: ContactOtpDeliveryAdapter;

  let countryInId: string;
  let countryKeId: string;
  let districtInAId: string;
  let districtInBId: string;
  let chapterInAId: string;

  let memberAPersonId: string;
  let memberAMembershipId: string;
  let memberBPersonId: string;
  let memberBMembershipId: string;
  let studentPersonId: string;
  let sponsorPersonId: string;
  let keMemberPersonId: string;

  const capturedOtps: Array<{ destination: string; otpCode: string }> = [];

  async function createPersonWithOidc(name: string): Promise<string> {
    const uid = crypto.randomUUID();
    const person = await adminPrisma.person.create({
      data: { legalName: name, preferredName: name, primaryLocale: 'en' },
    });
    await adminPrisma.authIdentity.create({
      data: {
        personId: person.id,
        providerType: 'oidc',
        issuer: `https://idp.example.org/p6-${runTag}`,
        subject: `p6-sub-${uid}`,
        lastVerifiedAt: new Date(),
      },
    });
    return person.id;
  }

  async function createApprovedMembership(params: {
    personId: string;
    countryId: string;
    countryCode: string;
    fullName: string;
    membershipType: MembershipType;
    roleCode: SystemRoleCode;
    locationId: string | null;
    email: string;
    phone: string;
  }): Promise<string> {
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setUTCFullYear(periodEnd.getUTCFullYear() + 1);

    const membership = await adminPrisma.membership.create({
      data: {
        personId: params.personId,
        countryId: params.countryId,
        membershipType: params.membershipType,
        registrationStatus: RegistrationStatus.VERIFIED,
        fundingStatus: FundingStatus.UNFUNDED,
        version: 1,
        submittedAt: now,
        verifiedAt: now,
      },
    });

    await adminPrisma.membershipIdentifier.create({
      data: {
        membershipId: membership.id,
        countryId: params.countryId,
        identifierValue: `GIT-${params.countryCode}-${now.getUTCFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        issuedAt: now,
      },
    });

    await adminPrisma.membershipProfile.create({
      data: {
        membershipId: membership.id,
        countryId: params.countryId,
        version: 1,
        isCurrent: true,
        fullName: params.fullName,
        preferredLanguage: 'en',
        primaryLocationId: params.locationId,
        pincode: '560001',
        professionalGroup:
          params.membershipType === MembershipType.PROFESSIONAL
            ? ProfessionalGroup.TECHNOLOGY_AND_AI
            : null,
        skills: params.membershipType === MembershipType.PROFESSIONAL ? ['TypeScript'] : [],
        experienceYears: params.membershipType === MembershipType.PROFESSIONAL ? 5 : null,
        availabilityStatus: 'AVAILABLE',
      },
    });

    await adminPrisma.membershipEntitlement.create({
      data: {
        membershipId: membership.id,
        countryId: params.countryId,
        purpose: EntitlementPurpose.MEMBERSHIP_ENROLLMENT,
        periodStart: now,
        periodEnd,
        entitlementStatus: EntitlementStatus.PENDING,
        fundingStatus: FundingStatus.UNFUNDED,
      },
    });

    await adminPrisma.membershipHistory.create({
      data: {
        membershipId: membership.id,
        countryId: params.countryId,
        version: 1,
        previousRegistrationStatus: null,
        newRegistrationStatus: RegistrationStatus.VERIFIED,
        previousFundingStatus: null,
        newFundingStatus: FundingStatus.UNFUNDED,
        reason: `Phase 6 setup ${runTag}`,
        snapshot: { membershipType: params.membershipType },
      },
    });

    await adminPrisma.membershipReview.create({
      data: {
        membershipId: membership.id,
        countryId: params.countryId,
        reviewType: MembershipReviewType.VERIFICATION,
        decision: ReviewDecision.APPROVED,
        blocking: false,
        notes: 'INTERNAL ADMIN NOTE — DO NOT EXPOSE TO MEMBER',
        resolvedAt: now,
      },
    });

    await adminPrisma.roleAssignment.create({
      data: {
        personId: params.personId,
        roleCode: params.roleCode,
        countryId: params.countryId,
        grantedByPersonId: params.personId,
        reason: `Phase 6 role ${runTag}`,
        status: RoleAssignmentStatus.ACTIVE,
        startDate: now,
      },
    });

    await adminPrisma.contact.createMany({
      data: [
        {
          personId: params.personId,
          contactType: 'EMAIL',
          valueNormalized: params.email.toLowerCase(),
          isPrimary: true,
          verifiedAt: now,
        },
        {
          personId: params.personId,
          contactType: 'PHONE',
          valueNormalized: params.phone,
          isPrimary: true,
          verifiedAt: now,
        },
      ],
    });

    return membership.id;
  }

  async function issueSession(personId: string, activeCountryId: string | null) {
    const identity = await adminPrisma.authIdentity.findFirstOrThrow({ where: { personId } });
    const issued = await sessionService.createSession({
      personId,
      authIdentityId: identity.id,
      activeCountryId,
    });
    return {
      cookie: `gitpronet_session=${issued.rawSessionToken}`,
      csrf: issued.rawCsrfToken,
    };
  }

  function toRelativePath(rawUrl: string): string {
    const parsed = new URL(rawUrl, 'http://localhost');
    return `${parsed.pathname}${parsed.search}`;
  }

  function startMockClamAvServer(outcome: 'OK' | 'EICAR'): Promise<{
    port: number;
    close: () => Promise<void>;
  }> {
    return new Promise((resolve) => {
      const server = net.createServer((socket) => {
        socket.on('data', (chunk) => {
          if (chunk.length >= 4 && chunk.subarray(chunk.length - 4).readUInt32BE(0) === 0) {
            socket.end(outcome === 'OK' ? 'stream: OK\0' : 'stream: Eicar-Test-Signature FOUND\0');
          }
        });
      });
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as net.AddressInfo;
        resolve({
          port: addr.port,
          close: () => new Promise((res) => server.close(() => res())),
        });
      });
    });
  }

  beforeAll(async () => {
    tmpStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitpronet-p6-storage-'));
    const migrationUrl = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
    if (!migrationUrl) {
      throw new Error('DATABASE_MIGRATION_URL or DATABASE_URL must be configured');
    }
    originalDbUrl = process.env.DATABASE_URL ?? migrationUrl;

    adminPrisma = new PrismaClient({ datasources: { db: { url: migrationUrl } } });
    await adminPrisma.$connect();
    await runControlledSeed(adminPrisma);

    const india = await adminPrisma.country.findUniqueOrThrow({ where: { code: 'IN' } });
    countryInId = india.id;

    const existingKe = await adminPrisma.country.findUnique({ where: { code: 'UG' } });
    if (existingKe) {
      countryKeId = existingKe.id;
    } else {
      const ke = await adminPrisma.country.create({
        data: {
          code: 'UG',
          name: `Uganda Test ${runTag}`,
          currencyCode: 'UGX',
          timezone: 'Africa/Kampala',
          supportedLanguages: ['en', 'sw'],
          status: CountryStatus.ACTIVE,
        },
      });
      countryKeId = ke.id;
    }

    const inRoot = await adminPrisma.location.findFirstOrThrow({
      where: { countryId: countryInId, level: LocationLevel.COUNTRY },
    });
    const st = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: inRoot.id,
        level: LocationLevel.STATE,
        code: `ST6-${runTag}`,
        name: `Karnataka P6 ${runTag}`,
      },
    });
    const dA = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: st.id,
        level: LocationLevel.DISTRICT,
        code: `DA6-${runTag}`,
        name: `Bengaluru P6 ${runTag}`,
      },
    });
    const dB = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: st.id,
        level: LocationLevel.DISTRICT,
        code: `DB6-${runTag}`,
        name: `Mysuru P6 ${runTag}`,
      },
    });
    districtInAId = dA.id;
    districtInBId = dB.id;

    for (const loc of [st, dA, dB]) {
      await adminPrisma.locationClosure.createMany({
        data: [{ countryId: countryInId, ancestorId: loc.id, descendantId: loc.id, depth: 0 }],
        skipDuplicates: true,
      });
    }
    await adminPrisma.locationClosure.createMany({
      data: [
        { countryId: countryInId, ancestorId: inRoot.id, descendantId: st.id, depth: 1 },
        { countryId: countryInId, ancestorId: st.id, descendantId: dA.id, depth: 1 },
        { countryId: countryInId, ancestorId: st.id, descendantId: dB.id, depth: 1 },
        { countryId: countryInId, ancestorId: inRoot.id, descendantId: dA.id, depth: 2 },
        { countryId: countryInId, ancestorId: inRoot.id, descendantId: dB.id, depth: 2 },
      ],
      skipDuplicates: true,
    });

    const chap = await adminPrisma.chapter.create({
      data: {
        countryId: countryInId,
        code: `CH6-${runTag}`,
        name: `Bengaluru Tech Chapter ${runTag}`,
        status: ChapterStatus.ACTIVE,
      },
    });
    chapterInAId = chap.id;
    await adminPrisma.chapterScope.create({
      data: {
        chapterId: chap.id,
        countryId: countryInId,
        locationId: st.id,
      },
    });

    memberAPersonId = await createPersonWithOidc(`Member A ${runTag}`);
    memberBPersonId = await createPersonWithOidc(`Member B ${runTag}`);
    studentPersonId = await createPersonWithOidc(`Student C ${runTag}`);
    sponsorPersonId = await createPersonWithOidc(`Sponsor D ${runTag}`);
    keMemberPersonId = await createPersonWithOidc(`Kenya Member E ${runTag}`);

    memberAMembershipId = await createApprovedMembership({
      personId: memberAPersonId,
      countryId: countryInId,
      countryCode: 'IN',
      fullName: `Member A ${runTag}`,
      membershipType: MembershipType.PROFESSIONAL,
      roleCode: SystemRoleCode.MEMBER,
      locationId: districtInAId,
      email: `member.a.${runTag.toLowerCase()}@example.org`,
      phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    });

    memberBMembershipId = await createApprovedMembership({
      personId: memberBPersonId,
      countryId: countryInId,
      countryCode: 'IN',
      fullName: `Member B ${runTag}`,
      membershipType: MembershipType.PROFESSIONAL,
      roleCode: SystemRoleCode.MEMBER,
      locationId: districtInBId,
      email: `member.b.${runTag.toLowerCase()}@example.org`,
      phone: `+9197${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    });

    await createApprovedMembership({
      personId: studentPersonId,
      countryId: countryInId,
      countryCode: 'IN',
      fullName: `Student C ${runTag}`,
      membershipType: MembershipType.STUDENT,
      roleCode: SystemRoleCode.STUDENT,
      locationId: districtInAId,
      email: `student.c.${runTag.toLowerCase()}@example.org`,
      phone: `+9196${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    });

    await adminPrisma.sponsorProfile.create({
      data: {
        personId: sponsorPersonId,
        countryId: countryInId,
        sponsorType: 'INDIVIDUAL',
        displayName: `Sponsor ${runTag}`,
        status: 'ACTIVE',
      },
    });
    await adminPrisma.roleAssignment.create({
      data: {
        personId: sponsorPersonId,
        roleCode: SystemRoleCode.SPONSOR,
        countryId: countryInId,
        grantedByPersonId: sponsorPersonId,
        reason: `Sponsor setup ${runTag}`,
        status: RoleAssignmentStatus.ACTIVE,
        startDate: new Date(),
      },
    });

    await createApprovedMembership({
      personId: keMemberPersonId,
      countryId: countryKeId,
      countryCode: 'UG',
      fullName: `Kenya Member E ${runTag}`,
      membershipType: MembershipType.PROFESSIONAL,
      roleCode: SystemRoleCode.MEMBER,
      locationId: null,
      email: `ke.member.${runTag.toLowerCase()}@example.org`,
      phone: `+2547${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    });

    const appPw = `p6app_${crypto.randomBytes(8).toString('hex')}`;
    await adminPrisma.$executeRawUnsafe(
      `ALTER ROLE "gitpronet_app" WITH LOGIN PASSWORD '${appPw}' NOSUPERUSER NOBYPASSRLS`,
    );
    const parsedUrl = new URL(migrationUrl);
    parsedUrl.username = 'gitpronet_app';
    parsedUrl.password = appPw;
    process.env.DATABASE_URL = parsedUrl.toString();
    process.env.STORAGE_PROVIDER = 'local';
    process.env.STORAGE_LOCAL_DIR = tmpStorageDir;
    process.env.STORAGE_BUCKET = 'gitpronet-p6-test';
    process.env.STORAGE_SIGNED_URL_SECRET = 'phase6-signed-storage-secret-123456';
    process.env.SESSION_SECRET = 'phase6-session-secret-0123456789abcdef';
    process.env.REGISTRATION_REQUIRE_CLEAN_SCAN = 'true';
    resetApiEnvCache();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApiApp(app);
    await app.init();

    sessionService = app.get(SessionService);
    auditService = app.get(AuditService);
    otpAdapter = app.get(ContactOtpDeliveryAdapter);

    jest.spyOn(otpAdapter, 'dispatchOtp').mockImplementation(async (payload) => {
      capturedOtps.push({ destination: payload.destination, otpCode: payload.otpCode });
      return { provider: 'test-capture', status: 'SENT', providerMessageId: 'msg-p6' };
    });
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = originalDbUrl;
    resetApiEnvCache();
    await app?.close();
    await adminPrisma?.$disconnect();
    await fs.rm(tmpStorageDir, { recursive: true, force: true });
  });

  it('supports member profile view, strict field updates, concurrency, student guard, and contact lifecycle', async () => {
    const sessA = await issueSession(memberAPersonId, countryInId);
    const sessStudent = await issueSession(studentPersonId, countryInId);
    const sessSponsor = await issueSession(sponsorPersonId, countryInId);
    const sessKe = await issueSession(keMemberPersonId, countryKeId);

    // Unauthenticated access rejected 401
    await request(app.getHttpServer()).get('/api/v1/members/me').expect(401);

    // Non-member (SPONSOR without membership:self:read) rejected 403
    await request(app.getHttpServer())
      .get('/api/v1/members/me')
      .set('Cookie', sessSponsor.cookie)
      .expect(403);

    // Kenya member has only KE membership; country switcher cannot target IN -> 403
    await request(app.getHttpServer())
      .post('/api/v1/auth/switch-country')
      .set('Cookie', sessKe.cookie)
      .set('x-csrf-token', sessKe.csrf)
      .send({ countryId: countryInId })
      .expect(403);

    // Member A views complete own workspace profile with location hierarchy & chapter
    const getRes = await request(app.getHttpServer())
      .get('/api/v1/members/me')
      .set('Cookie', sessA.cookie)
      .expect(200);

    expect(getRes.body.identifier.identifierValue).toMatch(/^GIT-IN-/);
    expect(getRes.body.membership.registrationStatus).toBe('VERIFIED');
    expect(getRes.body.membership.fundingStatus).toBe('UNFUNDED');
    expect(getRes.body.entitlements).toHaveLength(1);
    expect(getRes.body.history).toHaveLength(1);
    expect(getRes.body.profile.locationHierarchy.length).toBeGreaterThanOrEqual(2);
    expect(getRes.body.profile.associatedChapters).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: chapterInAId })]),
    );
    // Internal administrative review notes must not leak in member profile payload
    expect(JSON.stringify(getRes.body)).not.toContain('INTERNAL ADMIN NOTE');

    // Attempt to inject protected fields MUST be rejected 400
    await request(app.getHttpServer())
      .patch('/api/v1/members/me/profile')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({
        version: 1,
        fullName: 'Hacker Name',
        preferredLanguage: 'en',
        primaryLocationId: districtInAId,
        pincode: '560001',
        registrationStatus: 'CLOSED',
      })
      .expect(400);

    // Audit failure rollback atomicity check
    const auditSpy = jest
      .spyOn(auditService, 'recordEvent')
      .mockRejectedValueOnce(new Error('Simulated Phase 6 audit outage'));
    try {
      await request(app.getHttpServer())
        .patch('/api/v1/members/me/profile')
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf)
        .send({
          version: 1,
          fullName: 'Rolled Back Name',
          preferredName: 'RB',
          preferredLanguage: 'kn',
          primaryLocationId: districtInBId,
          pincode: '570001',
          professionalGroup: 'DATA_AND_MANAGEMENT',
          skills: ['SQL'],
          experienceYears: 7,
          availabilityStatus: 'PART_TIME',
        })
        .expect(500);
    } finally {
      auditSpy.mockRestore();
    }

    const afterRollback = await request(app.getHttpServer())
      .get('/api/v1/members/me')
      .set('Cookie', sessA.cookie)
      .expect(200);
    expect(afterRollback.body.profile.version).toBe(1);
    expect(afterRollback.body.profile.fullName).toBe(`Member A ${runTag}`);

    // Valid profile update succeeds (version 1 -> 2)
    const patchRes = await request(app.getHttpServer())
      .patch('/api/v1/members/me/profile')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({
        version: 1,
        fullName: `Asha Updated ${runTag}`,
        preferredName: 'AshaU',
        preferredLanguage: 'kn',
        primaryLocationId: districtInBId,
        pincode: '570001',
        professionalGroup: 'DATA_AND_MANAGEMENT',
        skills: ['SQL', 'TypeScript', 'SQL'],
        experienceYears: 8,
        availabilityStatus: 'PART_TIME',
      })
      .expect(200);

    expect(patchRes.body.profile.version).toBe(2);
    expect(patchRes.body.profile.fullName).toBe(`Asha Updated ${runTag}`);
    expect(patchRes.body.person.preferredName).toBe('AshaU');
    expect(patchRes.body.profile.skills).toEqual(['SQL', 'TypeScript']);

    // Stale version 1 rejected with 409 Conflict
    await request(app.getHttpServer())
      .patch('/api/v1/members/me/profile')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({
        version: 1,
        fullName: 'Stale Write',
        preferredLanguage: 'en',
        primaryLocationId: districtInAId,
        pincode: '560001',
      })
      .expect(409);

    // Student cannot assign a professionalGroup
    await request(app.getHttpServer())
      .patch('/api/v1/members/me/profile')
      .set('Cookie', sessStudent.cookie)
      .set('x-csrf-token', sessStudent.csrf)
      .send({
        version: 1,
        fullName: `Student C ${runTag}`,
        preferredLanguage: 'en',
        primaryLocationId: districtInAId,
        pincode: '560001',
        professionalGroup: 'TECHNOLOGY_AND_AI',
      })
      .expect(400);

    // Contact verification reuse: verify secondary email, switch primary, release secondary
    const newEmail = `member.a.secondary.${runTag.toLowerCase()}@example.org`;
    const otpReq = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ contactType: 'EMAIL', value: newEmail })
      .expect(200);

    const otpCode = capturedOtps.find((x) => x.destination === newEmail)?.otpCode;
    expect(otpCode).toBeTruthy();

    const verifiedContact = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ challengeId: otpReq.body.challengeId, otpCode })
      .expect(200);
    expect(verifiedContact.body.isPrimary).toBe(true);

    const refreshed = await request(app.getHttpServer())
      .get('/api/v1/members/me')
      .set('Cookie', sessA.cookie)
      .expect(200);
    const emailContacts = refreshed.body.contacts.filter(
      (c: { contactType: string }) => c.contactType === 'EMAIL',
    );
    expect(emailContacts).toHaveLength(2);
    expect(emailContacts.filter((c: { isPrimary: boolean }) => c.isPrimary)).toHaveLength(1);

    const oldEmailContact = emailContacts.find(
      (c: { valueNormalized: string }) => c.valueNormalized !== newEmail,
    );
    await request(app.getHttpServer())
      .post(`/api/v1/members/me/contacts/${oldEmailContact.id}/set-primary`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/v1/members/me/contacts/${verifiedContact.body.id}`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .expect(200);

    // Cannot delete sole remaining verified email -> 400
    await request(app.getHttpServer())
      .delete(`/api/v1/members/me/contacts/${oldEmailContact.id}`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .expect(400);

    // Cannot claim another member's verified email -> 409
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ contactType: 'EMAIL', value: `member.b.${runTag.toLowerCase()}@example.org` })
      .expect(409);
  }, 60_000);

  it('enforces malware scanning, magic-byte validation, cross-member isolation, and direct PostgreSQL RLS under gitpronet_app', async () => {
    const sessA = await issueSession(memberAPersonId, countryInId);
    const sessB = await issueSession(memberBPersonId, countryInId);

    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const jpegSha = crypto.createHash('sha256').update(jpegBytes).digest('hex');
    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');

    // Disguised PDF rejected as profile photo
    await request(app.getHttpServer())
      .post('/api/v1/members/me/photo/presign-upload')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({
        fileName: 'bad.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: pdfBytes.length,
      })
      .expect(400);

    // Infected JPEG is quarantined, not isCurrent, and cannot be downloaded
    const infServer = await startMockClamAvServer('EICAR');
    process.env.MALWARE_SCANNER_PROVIDER = 'clamav';
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(infServer.port);
    resetApiEnvCache();

    const preInf = await request(app.getHttpServer())
      .post('/api/v1/members/me/photo/presign-upload')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({
        fileName: 'infected.jpg',
        declaredMimeType: 'image/jpeg',
        sizeBytes: jpegBytes.length,
      })
      .expect(201);

    await request(app.getHttpServer())
      .put(toRelativePath(preInf.body.uploadUrl))
      .set('Content-Type', 'image/jpeg')
      .send(jpegBytes)
      .expect(200);

    const finInf = await request(app.getHttpServer())
      .post(`/api/v1/members/me/photo/${preInf.body.photo.id}/finalize`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ sha256: jpegSha })
      .expect(200);
    await infServer.close();

    expect(finInf.body.scanStatus).toBe('INFECTED');
    expect(finInf.body.isCurrent).toBe(false);

    await request(app.getHttpServer())
      .get(`/api/v1/members/me/photo/${finInf.body.id}/download-url`)
      .set('Cookie', sessA.cookie)
      .expect(403);

    // Clean JPEG upload promotes to CLEAN + isCurrent and serves signed download
    const okServer = await startMockClamAvServer('OK');
    process.env.CLAMAV_PORT = String(okServer.port);
    resetApiEnvCache();

    const preOk = await request(app.getHttpServer())
      .post('/api/v1/members/me/photo/presign-upload')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({
        fileName: 'avatar.jpg',
        declaredMimeType: 'image/jpeg',
        sizeBytes: jpegBytes.length,
      })
      .expect(201);

    // Putting PDF bytes into JPEG signed upload URL fails magic-byte check -> 400
    await request(app.getHttpServer())
      .put(toRelativePath(preOk.body.uploadUrl))
      .set('Content-Type', 'image/jpeg')
      .send(pdfBytes)
      .expect(400);

    await request(app.getHttpServer())
      .put(toRelativePath(preOk.body.uploadUrl))
      .set('Content-Type', 'image/jpeg')
      .send(jpegBytes)
      .expect(200);

    const finOk = await request(app.getHttpServer())
      .post(`/api/v1/members/me/photo/${preOk.body.photo.id}/finalize`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ sha256: jpegSha })
      .expect(200);
    await okServer.close();

    expect(finOk.body.scanStatus).toBe('CLEAN');
    expect(finOk.body.isCurrent).toBe(true);

    const dlUrl = await request(app.getHttpServer())
      .get(`/api/v1/members/me/photo/${finOk.body.id}/download-url`)
      .set('Cookie', sessA.cookie)
      .expect(200);
    const imgRes = await request(app.getHttpServer())
      .get(toRelativePath(dlUrl.body.downloadUrl))
      .expect(200);
    expect(imgRes.headers['cache-control']).toBe('no-store');
    expect(imgRes.headers['x-content-type-options']).toBe('nosniff');

    // Member B cannot download or delete Member A's photo
    await request(app.getHttpServer())
      .get(`/api/v1/members/me/photo/${finOk.body.id}/download-url`)
      .set('Cookie', sessB.cookie)
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/members/me/photo/${finOk.body.id}`)
      .set('Cookie', sessB.cookie)
      .set('x-csrf-token', sessB.csrf)
      .expect(404);

    // Member A idempotent deletion enqueues outbox purge and invalidates old download token
    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/members/me/photo/${finOk.body.id}`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .expect(200);
    expect(delRes.body).toEqual({ deleted: true, photoId: finOk.body.id });
    await request(app.getHttpServer())
      .delete(`/api/v1/members/me/photo/${finOk.body.id}`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .expect(200);

    const outboxPurges = await adminPrisma.outboxEvent.findMany({
      where: { eventType: 'MEMBER_PHOTO_DELETE_REQUESTED', aggregateId: finOk.body.id },
    });
    expect(outboxPurges).toHaveLength(1);

    await request(app.getHttpServer()).get(toRelativePath(dlUrl.body.downloadUrl)).expect(404);

    // Direct SQL RLS verification under actual gitpronet_app NOBYPASSRLS role
    await adminPrisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE "gitpronet_app"');

      // Missing context returns 0 rows across all membership tables
      const bareMemberships = await tx.$queryRaw<Array<{ c: bigint }>>`
        SELECT COUNT(*) AS c FROM "public"."memberships"
      `;
      const bareProfiles = await tx.$queryRaw<Array<{ c: bigint }>>`
        SELECT COUNT(*) AS c FROM "public"."membership_profiles"
      `;
      const barePhotos = await tx.$queryRaw<Array<{ c: bigint }>>`
        SELECT COUNT(*) AS c FROM "public"."member_profile_photos"
      `;
      expect(Number(bareMemberships[0]?.c ?? -1)).toBe(0);
      expect(Number(bareProfiles[0]?.c ?? -1)).toBe(0);
      expect(Number(barePhotos[0]?.c ?? -1)).toBe(0);

      // Member A context: sees ONLY Member A's membership, NEVER Member B's or reviews
      await tx.$executeRaw`
        SELECT
          set_config('app.current_role', 'MEMBER', true),
          set_config('app.current_person_id', ${memberAPersonId}, true),
          set_config('app.current_country_id', ${countryInId}, true)
      `;

      const visibleMemberships = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "public"."memberships"
      `;
      expect(visibleMemberships.map((r) => r.id)).toEqual([memberAMembershipId]);
      expect(visibleMemberships.some((r) => r.id === memberBMembershipId)).toBe(false);

      const visibleReviews = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "public"."membership_reviews"
      `;
      expect(visibleReviews).toHaveLength(0);

      // Member cannot directly escalate membership status, funding, entitlements, or photo scan status in SQL
      const updatedMembershipCount = await tx.$executeRaw`
        UPDATE "public"."memberships"
        SET "funding_status" = 'SELF_FUNDED'::"public"."FundingStatus"
        WHERE "id" = ${memberAMembershipId}::uuid
      `;
      expect(Number(updatedMembershipCount)).toBe(0);

      const unchangedRows = await tx.$queryRaw<Array<{ funding_status: string }>>`
        SELECT "funding_status"::text FROM "public"."memberships" WHERE "id" = ${memberAMembershipId}::uuid
      `;
      expect(unchangedRows[0]?.funding_status).toBe('UNFUNDED');
    });

    const runAsMemberASql = async (
      fn: (tx: Parameters<Parameters<typeof adminPrisma.$transaction>[0]>[0]) => Promise<unknown>,
    ) =>
      adminPrisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE "gitpronet_app"');
        await tx.$executeRaw`
          SELECT
            set_config('app.current_role', 'MEMBER', true),
            set_config('app.current_person_id', ${memberAPersonId}, true),
            set_config('app.current_country_id', ${countryInId}, true)
        `;
        return fn(tx);
      });

    await expect(
      runAsMemberASql(
        (tx) =>
          tx.$executeRaw`
          UPDATE "public"."membership_profiles"
          SET "full_name" = 'Mutated In Place'
          WHERE "membership_id" = ${memberAMembershipId}::uuid
        `,
      ),
    ).rejects.toThrow(/Historical membership profile versions cannot be mutated in place/i);

    await expect(
      runAsMemberASql(
        (tx) =>
          tx.$executeRaw`
          UPDATE "public"."member_profile_photos"
          SET "scan_status" = 'CLEAN'::"public"."RegistrationDocumentScanStatus", "is_current" = true
          WHERE "id" = ${preInf.body.photo.id}::uuid
        `,
      ),
    ).rejects.toThrow(/Member role cannot alter verified scan metadata/i);

    await expect(
      runAsMemberASql(
        (tx) =>
          tx.$executeRaw`
          INSERT INTO "public"."membership_entitlements"
            ("id", "membership_id", "country_id", "purpose", "period_start", "period_end", "entitlement_status", "funding_status", "updated_at")
          VALUES
            (gen_random_uuid(), ${memberAMembershipId}::uuid, ${countryInId}::uuid, 'MEMBERSHIP_RENEWAL'::"public"."EntitlementPurpose", NOW(), NOW() + interval '1 year', 'ACTIVE'::"public"."EntitlementStatus", 'SELF_FUNDED'::"public"."FundingStatus", NOW())
        `,
      ),
    ).rejects.toThrow(/row-level security/i);
  }, 60_000);

  it('prevents concurrent profile/contact/photo races, upload replay tampering, and direct SQL deletions/duplicates', async () => {
    const sessA = await issueSession(memberAPersonId, countryInId);

    // 1. Concurrent PATCH /members/me/profile with identical version -> exactly one 200 and one 409
    const currentMe = await request(app.getHttpServer())
      .get('/api/v1/members/me')
      .set('Cookie', sessA.cookie)
      .expect(200);
    const currentVersion = Number(currentMe.body.profile.version);

    const [patch1, patch2] = await Promise.all([
      request(app.getHttpServer())
        .patch('/api/v1/members/me/profile')
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf)
        .send({
          version: currentVersion,
          fullName: `Concurrent Edit One ${runTag}`,
          preferredLanguage: 'en',
          primaryLocationId: districtInAId,
          pincode: '560001',
        }),
      request(app.getHttpServer())
        .patch('/api/v1/members/me/profile')
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf)
        .send({
          version: currentVersion,
          fullName: `Concurrent Edit Two ${runTag}`,
          preferredLanguage: 'en',
          primaryLocationId: districtInAId,
          pincode: '560001',
        }),
    ]);
    const patchStatuses = [patch1.status, patch2.status].sort((a, b) => a - b);
    expect(patchStatuses).toEqual([200, 409]);

    // 2. Concurrent set-primary and concurrent release-last-verified contact races
    const altEmail1 = `member.a.race1.${runTag.toLowerCase()}@example.org`;
    const altOtpReq = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ contactType: 'EMAIL', value: altEmail1 })
      .expect(200);
    const altOtpCode = capturedOtps.find((x) => x.destination === altEmail1)?.otpCode;
    const altContact = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ challengeId: altOtpReq.body.challengeId, otpCode: altOtpCode })
      .expect(200);

    const meAfterOtp = await request(app.getHttpServer())
      .get('/api/v1/members/me')
      .set('Cookie', sessA.cookie)
      .expect(200);
    const twoEmails = meAfterOtp.body.contacts.filter(
      (c: { contactType: string }) => c.contactType === 'EMAIL',
    );
    expect(twoEmails).toHaveLength(2);

    // Concurrent primary switch -> DB partial unique index ensures exactly 1 primary email
    await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/members/me/contacts/${twoEmails[0].id}/set-primary`)
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf)
        .expect(200),
      request(app.getHttpServer())
        .post(`/api/v1/members/me/contacts/${twoEmails[1].id}/set-primary`)
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf)
        .expect(200),
    ]);
    const activePrimaryCount = await adminPrisma.contact.count({
      where: { personId: memberAPersonId, contactType: 'EMAIL', isPrimary: true, releasedAt: null },
    });
    expect(activePrimaryCount).toBe(1);

    // Concurrent release of BOTH remaining verified emails -> one succeeds (200), one blocked (400)
    const [rel1, rel2] = await Promise.all([
      request(app.getHttpServer())
        .delete(`/api/v1/members/me/contacts/${twoEmails[0].id}`)
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf),
      request(app.getHttpServer())
        .delete(`/api/v1/members/me/contacts/${twoEmails[1].id}`)
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf),
    ]);
    expect([rel1.status, rel2.status].sort((a, b) => a - b)).toEqual([200, 400]);
    const remainingVerified = await adminPrisma.contact.count({
      where: {
        personId: memberAPersonId,
        contactType: 'EMAIL',
        verifiedAt: { not: null },
        releasedAt: null,
      },
    });
    expect(remainingVerified).toBe(1);
    expect(altContact.body.id).toBeTruthy();

    // Direct SQL duplicate active primary contact blocked by uq_contacts_primary_per_person_type
    await expect(
      adminPrisma.$executeRaw`
        INSERT INTO "public"."contacts"
          ("id", "person_id", "contact_type", "value_normalized", "is_primary", "verified_at", "updated_at")
        VALUES
          (gen_random_uuid(), ${memberAPersonId}::uuid, 'EMAIL'::"public"."ContactType", ${`dup.primary.${runTag.toLowerCase()}@example.org`}, true, NOW(), NOW())
      `,
    ).rejects.toThrow(/23505|already exists|uq_contacts_primary_per_person_type/i);

    // 3. Stale photo finalization vs newer CLEAN photo + SHA-256 download tamper detection + PUT replay protection
    const jpegA = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x01]);
    const shaA = crypto.createHash('sha256').update(jpegA).digest('hex');
    const jpegB = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x02]);
    const shaB = crypto.createHash('sha256').update(jpegB).digest('hex');

    const okClam = await startMockClamAvServer('OK');
    process.env.MALWARE_SCANNER_PROVIDER = 'clamav';
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(okClam.port);
    resetApiEnvCache();

    // Initiate photo 1, upload bytes, pause before finalize
    const p1Pre = await request(app.getHttpServer())
      .post('/api/v1/members/me/photo/presign-upload')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ fileName: 'older.jpg', declaredMimeType: 'image/jpeg', sizeBytes: jpegA.length })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(p1Pre.body.uploadUrl))
      .set('Content-Type', 'image/jpeg')
      .send(jpegA)
      .expect(200);

    // Initiate photo 2 (newer createdAt) -> expires pending p1 or marks SUPERSEDED
    const p2Pre = await request(app.getHttpServer())
      .post('/api/v1/members/me/photo/presign-upload')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ fileName: 'newer.jpg', declaredMimeType: 'image/jpeg', sizeBytes: jpegB.length })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(p2Pre.body.uploadUrl))
      .set('Content-Type', 'image/jpeg')
      .send(jpegB)
      .expect(200);

    // Finalize p2 first -> becomes CLEAN + isCurrent=true
    const p2Fin = await request(app.getHttpServer())
      .post(`/api/v1/members/me/photo/${p2Pre.body.photo.id}/finalize`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ sha256: shaB })
      .expect(200);
    expect(p2Fin.body.isCurrent).toBe(true);

    // Replaying signed-upload PUT after finalize fails 409 Conflict
    await request(app.getHttpServer())
      .put(toRelativePath(p2Pre.body.uploadUrl))
      .set('Content-Type', 'image/jpeg')
      .send(jpegA)
      .expect(409);

    // Concurrent identical finalize requests on same photoId -> exactly one 200 and one 409
    const p3Pre = await request(app.getHttpServer())
      .post('/api/v1/members/me/photo/presign-upload')
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ fileName: 'conc.jpg', declaredMimeType: 'image/jpeg', sizeBytes: jpegB.length })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(p3Pre.body.uploadUrl))
      .set('Content-Type', 'image/jpeg')
      .send(jpegB)
      .expect(200);
    const [finConc1, finConc2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/members/me/photo/${p3Pre.body.photo.id}/finalize`)
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf)
        .send({ sha256: shaB }),
      request(app.getHttpServer())
        .post(`/api/v1/members/me/photo/${p3Pre.body.photo.id}/finalize`)
        .set('Cookie', sessA.cookie)
        .set('x-csrf-token', sessA.csrf)
        .send({ sha256: shaB }),
    ]);
    expect([finConc1.status, finConc2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // Stale p1 was expired when p2 was initiated and scheduled for storage cleanup
    await request(app.getHttpServer())
      .post(`/api/v1/members/me/photo/${p1Pre.body.photo.id}/finalize`)
      .set('Cookie', sessA.cookie)
      .set('x-csrf-token', sessA.csrf)
      .send({ sha256: shaA })
      .expect(409);

    const p1PurgeOutbox = await adminPrisma.outboxEvent.findMany({
      where: { eventType: 'MEMBER_PHOTO_DELETE_REQUESTED', aggregateId: p1Pre.body.photo.id },
    });
    expect(p1PurgeOutbox).toHaveLength(1);

    // Exactly one active current photo on membership
    const currentPhotoCount = await adminPrisma.memberProfilePhoto.count({
      where: { membershipId: memberAMembershipId, isCurrent: true },
    });
    expect(currentPhotoCount).toBe(1);

    const p3After = await adminPrisma.memberProfilePhoto.findUniqueOrThrow({
      where: { id: p3Pre.body.photo.id },
    });
    expect(p3After.isCurrent).toBe(true);

    // Simulate post-finalize storage tampering (e.g., S3 PUT replay overwrite) -> download fails 403 SHA-256 guard!
    const dlBeforeTamper = await request(app.getHttpServer())
      .get(`/api/v1/members/me/photo/${p3Pre.body.photo.id}/download-url`)
      .set('Cookie', sessA.cookie)
      .expect(200);

    const cleanBucket = p3After.storageBucket.replace(/[^a-zA-Z0-9._-]/g, '_');
    const localPhotoPath = path.resolve(
      tmpStorageDir,
      cleanBucket,
      ...p3After.storageKey.split('/'),
    );
    await fs.writeFile(
      localPhotoPath,
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x99]),
    );
    await request(app.getHttpServer())
      .get(toRelativePath(dlBeforeTamper.body.downloadUrl))
      .expect(403);
    await okClam.close();

    // 4. Direct PG18 verification: FORCE RLS + zero DELETE grants on all 7 membership tables + BEFORE DELETE trigger
    const membershipTables = [
      'memberships',
      'membership_identifiers',
      'membership_profiles',
      'membership_entitlements',
      'membership_history',
      'membership_reviews',
      'member_profile_photos',
    ];
    const rlsCatalog = await adminPrisma.$queryRaw<
      Array<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>
    >`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = ANY(${membershipTables}::text[])
      ORDER BY c.relname
    `;
    expect(rlsCatalog).toHaveLength(7);
    for (const row of rlsCatalog) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }

    const deletePrivs = await adminPrisma.$queryRaw<
      Array<{ table_name: string; has_delete: boolean }>
    >`
      SELECT t AS table_name,
             has_table_privilege('gitpronet_app', format('public.%I', t), 'DELETE') AS has_delete
      FROM unnest(${membershipTables}::text[]) AS t
    `;
    for (const priv of deletePrivs) {
      expect(priv.has_delete).toBe(false);
    }

    await expect(
      adminPrisma.$executeRaw`
        DELETE FROM "public"."membership_profiles"
        WHERE "membership_id" = ${memberAMembershipId}::uuid
      `,
    ).rejects.toThrow(/membership_profiles rows are immutable/i);
  }, 60_000);
});
