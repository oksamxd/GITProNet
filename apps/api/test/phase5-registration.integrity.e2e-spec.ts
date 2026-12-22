import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  CountryStatus,
  LocationLevel,
  PrismaClient,
  RoleAssignmentStatus,
  SystemRoleCode,
} from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { AuditService } from '../src/audit/audit.service';
import { SessionService } from '../src/auth/session.service';
import { resetApiEnvCache } from '../src/config/env.loader';
import { PrismaService } from '../src/prisma/prisma.service';
import { ContactOtpDeliveryAdapter } from '../src/registrations/contact-verification.service';
import { ObjectStorageService } from '../src/storage/object-storage.service';
import { runControlledSeed } from '../prisma/seed';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

describe('Phase 5 Resumable Registration & Onboarding (Real PostgreSQL NOBYPASSRLS)', () => {
  const runTag = crypto.randomUUID().slice(0, 8).toUpperCase();
  let originalDbUrl: string;
  let tmpStorageDir: string;
  let adminPrisma: PrismaClient;
  let app: INestApplication;
  let runtimePrisma: PrismaService;
  let sessionService: SessionService;
  let auditService: AuditService;
  let otpAdapter: ContactOtpDeliveryAdapter;

  let countryInId: string;
  let countryZzId: string;
  let districtAId: string;
  let districtBId: string;

  let indiaAdminPersonId: string;
  let zzAdminPersonId: string;
  let localCoordAId: string;
  let applicantAPersonId: string;
  let applicantBPersonId: string;
  let studentPersonId: string;

  const capturedOtps: Array<{ destination: string; otpCode: string }> = [];

  async function createPersonWithOidc(name: string): Promise<string> {
    const uid = crypto.randomUUID();
    const person = await adminPrisma.person.create({
      data: { legalName: name, preferredName: name },
    });
    await adminPrisma.authIdentity.create({
      data: {
        personId: person.id,
        providerType: 'oidc',
        issuer: `https://idp.example.org/p5-${runTag}`,
        subject: `p5-sub-${uid}`,
        lastVerifiedAt: new Date(),
      },
    });
    return person.id;
  }

  async function assignRole(params: {
    personId: string;
    role: SystemRoleCode;
    countryId: string | null;
    locationId?: string;
    grantorId?: string;
  }) {
    await adminPrisma.roleAssignment.create({
      data: {
        personId: params.personId,
        roleCode: params.role,
        countryId: params.countryId,
        locationId: params.locationId ?? null,
        grantedByPersonId: params.grantorId ?? params.personId,
        reason: `Phase 5 integration setup ${runTag}`,
        status: RoleAssignmentStatus.ACTIVE,
        startDate: new Date(),
      },
    });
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
          // Wait until zINSTREAM 4-byte zero EOF terminator arrives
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
    tmpStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitpronet-p5-storage-'));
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

    // Create secondary active country NP for strict cross-country tests (avoids KE used in Phase 4 tests)
    const zzCode = 'NP';
    const existingZz = await adminPrisma.country.findUnique({ where: { code: zzCode } });
    if (existingZz) {
      countryZzId = existingZz.id;
    } else {
      const zz = await adminPrisma.country.create({
        data: {
          code: zzCode,
          name: `Nepal Test ${runTag}`,
          currencyCode: 'NPR',
          timezone: 'Asia/Kathmandu',
          supportedLanguages: ['en'],
          status: CountryStatus.ACTIVE,
        },
      });
      countryZzId = zz.id;
      await adminPrisma.countryConfiguration.create({
        data: {
          countryId: zz.id,
          versionNumber: 1,
          isCurrent: true,
          effectiveFrom: new Date(),
          membershipConfig: {},
          campaignConfig: {},
        },
      });
    }

    const inRoot = await adminPrisma.location.findFirstOrThrow({
      where: { countryId: countryInId, level: LocationLevel.COUNTRY },
    });
    const st = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: inRoot.id,
        level: LocationLevel.STATE,
        code: `ST-${runTag}`,
        name: `Karnataka ${runTag}`,
      },
    });
    const distA = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: st.id,
        level: LocationLevel.DISTRICT,
        code: `DA-${runTag}`,
        name: `Bengaluru ${runTag}`,
      },
    });
    const distB = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: st.id,
        level: LocationLevel.DISTRICT,
        code: `DB-${runTag}`,
        name: `Mysuru ${runTag}`,
      },
    });
    districtAId = distA.id;
    districtBId = distB.id;

    // Populate closure entries for distA & distB so locality scoping queries work authentically
    for (const loc of [st, distA, distB]) {
      await adminPrisma.locationClosure.createMany({
        data: [{ countryId: countryInId, ancestorId: loc.id, descendantId: loc.id, depth: 0 }],
        skipDuplicates: true,
      });
    }
    await adminPrisma.locationClosure.createMany({
      data: [
        { countryId: countryInId, ancestorId: inRoot.id, descendantId: st.id, depth: 1 },
        { countryId: countryInId, ancestorId: st.id, descendantId: distA.id, depth: 1 },
        { countryId: countryInId, ancestorId: st.id, descendantId: distB.id, depth: 1 },
        { countryId: countryInId, ancestorId: inRoot.id, descendantId: distA.id, depth: 2 },
        { countryId: countryInId, ancestorId: inRoot.id, descendantId: distB.id, depth: 2 },
      ],
      skipDuplicates: true,
    });

    indiaAdminPersonId = await createPersonWithOidc(`India Admin ${runTag}`);
    zzAdminPersonId = await createPersonWithOidc(`ZZ Admin ${runTag}`);
    localCoordAId = await createPersonWithOidc(`Coord A ${runTag}`);
    applicantAPersonId = await createPersonWithOidc(`Applicant A ${runTag}`);
    applicantBPersonId = await createPersonWithOidc(`Applicant B ${runTag}`);
    studentPersonId = await createPersonWithOidc(`Student S ${runTag}`);

    await assignRole({
      personId: indiaAdminPersonId,
      role: SystemRoleCode.COUNTRY_ADMIN,
      countryId: countryInId,
    });
    await assignRole({
      personId: zzAdminPersonId,
      role: SystemRoleCode.COUNTRY_ADMIN,
      countryId: countryZzId,
    });
    await assignRole({
      personId: localCoordAId,
      role: SystemRoleCode.LOCAL_COORDINATOR,
      countryId: countryInId,
      locationId: districtAId,
      grantorId: indiaAdminPersonId,
    });
    await adminPrisma.coordinatorAssignment.create({
      data: {
        personId: localCoordAId,
        countryId: countryInId,
        locationId: districtAId,
        assignedByPersonId: indiaAdminPersonId,
        reason: `Phase 5 coordinator setup ${runTag}`,
        startDate: new Date(),
      },
    });

    // Switch runtime AppModule to gitpronet_app (LOGIN NOSUPERUSER NOBYPASSRLS)
    const migrationBaseUrl = process.env.DATABASE_MIGRATION_URL ?? originalDbUrl;
    let runtimeUrl = migrationBaseUrl;
    const roleCheck = await adminPrisma.$queryRaw<
      Array<{ rolsuper: boolean; rolbypassrls: boolean }>
    >`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;

    if (roleCheck[0]?.rolsuper || roleCheck[0]?.rolbypassrls) {
      const appPw = `AppP5_${runTag}_Sec!`;
      await adminPrisma.$executeRawUnsafe(
        `ALTER ROLE "gitpronet_app" WITH LOGIN PASSWORD '${appPw}' NOSUPERUSER NOBYPASSRLS`,
      );
      const parsed = new URL(migrationBaseUrl);
      parsed.username = 'gitpronet_app';
      parsed.password = appPw;
      runtimeUrl = parsed.toString();
    }

    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = runtimeUrl;
    process.env.SESSION_SECRET = 'phase5-integration-session-secret-32chars';
    process.env.CORS_ORIGIN = 'http://127.0.0.1:3000';
    process.env.FRONTEND_URL = 'http://127.0.0.1:3000';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';
    process.env.STORAGE_PROVIDER = 'local';
    process.env.STORAGE_LOCAL_DIR = tmpStorageDir;
    process.env.STORAGE_BUCKET = 'gitpronet-p5-test';
    process.env.STORAGE_SIGNED_URL_SECRET = 'phase5-test-signed-url-secret-value-9999';
    process.env.MALWARE_SCANNER_PROVIDER = 'none';
    process.env.REGISTRATION_REQUIRE_CLEAN_SCAN = 'true';
    resetApiEnvCache();

    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modRef.createNestApplication();
    configureApiApp(app);
    await app.init();

    runtimePrisma = app.get(PrismaService);
    sessionService = app.get(SessionService);
    auditService = app.get(AuditService);
    otpAdapter = app.get(ContactOtpDeliveryAdapter);

    jest.spyOn(otpAdapter, 'dispatchOtp').mockImplementation(async (payload) => {
      capturedOtps.push({ destination: payload.destination, otpCode: payload.otpCode });
      return { provider: 'test-capture', status: 'SENT', providerMessageId: 'msg-1' };
    });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await adminPrisma?.$disconnect();
    await fs.rm(tmpStorageDir, { recursive: true, force: true });
    process.env.DATABASE_URL = originalDbUrl;
    resetApiEnvCache();
  });

  it('verifies gitpronet_app runs NOBYPASSRLS and blocks unauthenticated protected routes', async () => {
    const info = await runtimePrisma.$queryRaw<
      Array<{ current_user_name: string; rolsuper: boolean; rolbypassrls: boolean }>
    >`SELECT current_user AS current_user_name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user`;
    expect(info[0]?.rolsuper).toBe(false);
    expect(info[0]?.rolbypassrls).toBe(false);

    // Public country eligibility succeeds without session
    const pubCountries = await request(app.getHttpServer())
      .get('/api/v1/registrations/countries')
      .expect(200);
    expect(Array.isArray(pubCountries.body)).toBe(true);
    expect(pubCountries.body.some((c: { code: string }) => c.code === 'IN')).toBe(true);

    // Protected endpoints fail closed (APP_GUARD default-deny)
    await request(app.getHttpServer()).get('/api/v1/registrations/me').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/registrations').expect(401);

    // Unsigned private storage PUT/GET denied
    await request(app.getHttpServer())
      .put('/api/v1/storage/signed-upload?token=bad.token')
      .send('hello')
      .expect(403);
  });

  it('enforces complete resumable onboarding, OTP conflict protection, scan gating, review, and atomic Membership conversion', async () => {
    const sessionA = await issueSession(applicantAPersonId, null);
    const sessionB = await issueSession(applicantBPersonId, null);
    const adminInSession = await issueSession(indiaAdminPersonId, countryInId);
    const zzAdminSession = await issueSession(zzAdminPersonId, countryZzId);
    const coordASession = await issueSession(localCoordAId, countryInId);

    // 1. Start draft in India
    const startRes = await request(app.getHttpServer())
      .post('/api/v1/registrations/drafts')
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ countryId: countryInId, membershipType: 'PROFESSIONAL', preferredLanguage: 'en' })
      .expect(201);

    const appId = startRes.body.id as string;
    expect(startRes.body.status).toBe('DRAFT');
    expect(startRes.body.version).toBe(1);
    expect(startRes.body.requirementSnapshot).toBeTruthy();
    const requiredTermsIds = startRes.body.requirementSnapshot.requiredTermsIds as string[];
    expect(requiredTermsIds.length).toBeGreaterThanOrEqual(2);

    // Starting again returns the exact same active draft (partial unique index protection)
    const resumeRes = await request(app.getHttpServer())
      .post('/api/v1/registrations/drafts')
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ countryId: countryInId, membershipType: 'PROFESSIONAL', preferredLanguage: 'en' })
      .expect(201);
    expect(resumeRes.body.id).toBe(appId);

    // Applicant B cannot view Applicant A's draft (RLS + application guard)
    await request(app.getHttpServer())
      .get(`/api/v1/registrations/${appId}`)
      .set('Cookie', sessionB.cookie)
      .expect(404);

    // Verify PostgreSQL RLS cross-applicant isolation directly under gitpronet_app
    const bVisibleCount = await runtimePrisma.runInContext(
      { countryId: null, personId: applicantBPersonId, role: 'SELF_ONBOARDING' },
      (tx) => tx.registrationApplication.count({ where: { id: appId } }),
    );
    expect(bVisibleCount).toBe(0);

    // 2. Unsupported language rejected
    await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${appId}`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: 1, preferredLanguage: 'fr' })
      .expect(400);

    // Valid draft save -> version 2
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${appId}`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({
        version: 1,
        fullName: 'Asha Devi Rao',
        primaryLocationId: districtAId,
        pincode: '560001',
        professionalGroup: 'TECHNOLOGY_AND_AI',
        skills: ['TypeScript', 'PostgreSQL'],
        experienceYears: 6,
        availabilityStatus: 'AVAILABLE',
        eligibilityAnswers: { residesOrWorksInCountry: true, understandsNonShareholding: true },
      })
      .expect(200);
    expect(patchRes.body.version).toBe(2);
    expect(patchRes.body.status).toBe('IN_PROGRESS');

    // Stale version update -> 409 Conflict
    await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${appId}`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: 1, fullName: 'Stale Write' })
      .expect(409);

    // 3. Contact OTP verification (EMAIL & PHONE) + hijack protection
    const emailVal = `asha.${runTag.toLowerCase()}@example.org`;
    const phoneVal = `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`;

    const emailChal = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ contactType: 'EMAIL', value: emailVal })
      .expect(200);
    const capturedEmailOtp = capturedOtps.find((x) => x.destination === emailVal)!.otpCode;

    // Wrong OTP rejected
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ challengeId: emailChal.body.challengeId, otpCode: '000000' })
      .expect(400);

    // Right OTP verifies email
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ challengeId: emailChal.body.challengeId, otpCode: capturedEmailOtp })
      .expect(200);

    const phoneChal = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ contactType: 'PHONE', value: phoneVal })
      .expect(200);
    const capturedPhoneOtp = capturedOtps.find((x) => x.destination === phoneVal)!.otpCode;
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ challengeId: phoneChal.body.challengeId, otpCode: capturedPhoneOtp })
      .expect(200);

    // Applicant B cannot hijack Applicant A's verified email or phone -> 409 Conflict
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionB.cookie)
      .set('x-csrf-token', sessionB.csrf)
      .send({ contactType: 'EMAIL', value: emailVal })
      .expect(409);

    // 4. Record immutable consents -> version 3
    const consentRes = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/consents`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({
        version: 2,
        acceptances: [
          {
            consentScope: 'MEMBERSHIP_TERMS',
            membershipTermsId: requiredTermsIds[0],
            granted: true,
          },
          { consentScope: 'PRIVACY_POLICY', membershipTermsId: requiredTermsIds[1], granted: true },
          { consentScope: 'EMAIL_CAMPAIGN', granted: true },
        ],
      })
      .expect(200);
    expect(consentRes.body.version).toBe(3);

    // 5. Document Upload: reject disguised payload, block PENDING_SCAN & INFECTED, pass CLEAN via ClamAV
    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n');
    const pdfSha = crypto.createHash('sha256').update(pdfBytes).digest('hex');

    // Disguised shell script claiming application/pdf rejected at finalize
    const badPresign = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/presign-upload`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({
        version: 3,
        documentType: 'IDENTITY_PROOF',
        fileName: 'fake.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: 128,
      })
      .expect(201);
    const badPayload = Buffer.from('#!/bin/sh\necho bad\n');
    await request(app.getHttpServer())
      .put(toRelativePath(badPresign.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(badPayload)
      .expect(400);

    // Real PDF upload under MALWARE_SCANNER_PROVIDER='none' -> stays PENDING_SCAN and blocks submission
    const presign1 = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/presign-upload`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({
        version: 3,
        documentType: 'IDENTITY_PROOF',
        fileName: 'gov-id.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: pdfBytes.length,
        replaceDocumentId: badPresign.body.document.id,
      })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(presign1.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(pdfBytes)
      .expect(200);
    const fin1 = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/${presign1.body.document.id}/finalize`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ sha256: pdfSha })
      .expect(200);
    expect(fin1.body.scanStatus).toBe('PENDING_SCAN');

    // Submission MUST be blocked while required document scan is PENDING_SCAN (finalize bumped version to 4)
    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/submit`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: 4, idempotencyKey: 'idem-blocked-pending' })
      .expect(400);

    // Mock ClamAV server: first INFECTED (must block), then CLEAN
    const infectedServer = await startMockClamAvServer('EICAR');
    process.env.MALWARE_SCANNER_PROVIDER = 'clamav';
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(infectedServer.port);
    resetApiEnvCache();

    const presignInf = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/presign-upload`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({
        version: 4,
        documentType: 'IDENTITY_PROOF',
        fileName: 'infected-gov-id.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: pdfBytes.length,
        replaceDocumentId: presign1.body.document.id,
      })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(presignInf.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(pdfBytes)
      .expect(200);
    const finInf = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/${presignInf.body.document.id}/finalize`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ sha256: pdfSha })
      .expect(200);
    expect(finInf.body.scanStatus).toBe('INFECTED');
    await infectedServer.close();

    // Submission blocked for INFECTED document (finalize bumped version to 5)
    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/submit`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: 5, idempotencyKey: 'idem-blocked-infected' })
      .expect(400);

    // Clean ClamAV scan passes and permits submission
    const cleanServer = await startMockClamAvServer('OK');
    process.env.CLAMAV_PORT = String(cleanServer.port);
    resetApiEnvCache();

    const presignClean = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/presign-upload`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({
        version: 5,
        documentType: 'IDENTITY_PROOF',
        fileName: 'clean-gov-id.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: pdfBytes.length,
        replaceDocumentId: presignInf.body.document.id,
      })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(presignClean.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(pdfBytes)
      .expect(200);
    const finClean = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/${presignClean.body.document.id}/finalize`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ sha256: pdfSha })
      .expect(200);
    expect(finClean.body.scanStatus).toBe('CLEAN');
    await cleanServer.close();

    // Owner signed download works; Applicant B cannot request signed download
    const dlUrlRes = await request(app.getHttpServer())
      .get(`/api/v1/registrations/${appId}/documents/${presignClean.body.document.id}/download-url`)
      .set('Cookie', sessionA.cookie)
      .expect(200);
    await request(app.getHttpServer()).get(toRelativePath(dlUrlRes.body.downloadUrl)).expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/registrations/${appId}/documents/${presignClean.body.document.id}/download-url`)
      .set('Cookie', sessionB.cookie)
      .expect(404);

    // 6. Submit application (version 6 -> 7), idempotent retry creates no duplicates & NO membership
    const submit1 = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/submit`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: 6, idempotencyKey: `idem-submit-${runTag}` })
      .expect(200);
    expect(submit1.body.status).toBe('SUBMITTED');
    expect(submit1.body.version).toBe(7);
    expect(submit1.body.approvalMembershipId).toBeNull();

    const submitDup = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/submit`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: 6, idempotencyKey: `idem-submit-${runTag}` })
      .expect(200);
    expect(submitDup.body.version).toBe(7);

    const noMembershipYet = await adminPrisma.membership.findUnique({
      where: { personId_countryId: { personId: applicantAPersonId, countryId: countryInId } },
    });
    expect(noMembershipYet).toBeNull();

    // Submitted application cannot be freely edited by applicant -> 409 Conflict
    await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${appId}`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: 7, fullName: 'Tampered Name' })
      .expect(409);

    // 7. Review Authorization & Locality / Country Isolation
    // Applicant without review permission gets 403 on admin queue
    await request(app.getHttpServer())
      .get('/api/v1/admin/registrations')
      .set('Cookie', sessionA.cookie)
      .expect(403);

    // Cross-country ZZ Admin is denied accessing India application (404 via PostgreSQL RLS country isolation or 403)
    const zzGetRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/registrations/${appId}`)
      .set('Cookie', zzAdminSession.cookie);
    expect([403, 404]).toContain(zzGetRes.status);

    // LOCAL_COORDINATOR A can view District A application, CANNOT decide/approve
    const coordList = await request(app.getHttpServer())
      .get('/api/v1/admin/registrations')
      .set('Cookie', coordASession.cookie)
      .expect(200);
    expect(coordList.body.items.some((x: { id: string }) => x.id === appId)).toBe(true);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appId}/approve`)
      .set('Cookie', coordASession.cookie)
      .set('x-csrf-token', coordASession.csrf)
      .send({ notes: 'Coord unauthorized approve' })
      .expect(403);

    // 8. India COUNTRY_ADMIN reviews -> requests correction -> Applicant fixes & resubmits
    await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appId}/start-review`)
      .set('Cookie', adminInSession.cookie)
      .set('x-csrf-token', adminInSession.csrf)
      .expect(200);

    const corrRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appId}/request-correction`)
      .set('Cookie', adminInSession.cookie)
      .set('x-csrf-token', adminInSession.csrf)
      .send({ notes: 'Please update pincode to exact ward pincode', correctionFields: ['pincode'] })
      .expect(200);
    expect(corrRes.body.status).toBe('NEEDS_CORRECTION');

    const fixRes = await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${appId}`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: corrRes.body.version, pincode: '560002' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/submit`)
      .set('Cookie', sessionA.cookie)
      .set('x-csrf-token', sessionA.csrf)
      .send({ version: fixRes.body.version, idempotencyKey: `idem-resub-${runTag}` })
      .expect(200);

    // 9. Critical Audit Failure Rollback Test before real Approval
    const auditSpy = jest
      .spyOn(auditService, 'recordEvent')
      .mockRejectedValueOnce(new Error('Simulated audit disk failure'));
    await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appId}/approve`)
      .set('Cookie', adminInSession.cookie)
      .set('x-csrf-token', adminInSession.csrf)
      .send({ notes: 'Should roll back cleanly' })
      .expect(500);
    auditSpy.mockRestore();

    const rolledBackMembership = await adminPrisma.membership.findUnique({
      where: { personId_countryId: { personId: applicantAPersonId, countryId: countryInId } },
    });
    expect(rolledBackMembership).toBeNull();

    // 10. Official Approval converts to Membership + Identifier + Profile + Entitlement + RoleAssignment
    const approveRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appId}/approve`)
      .set('Cookie', adminInSession.cookie)
      .set('x-csrf-token', adminInSession.csrf)
      .send({ notes: 'Verified all documents cleanly' })
      .expect(200);

    expect(approveRes.body.status).toBe('APPROVED');
    expect(approveRes.body.approvalMembershipId).toBeTruthy();

    const membership = await adminPrisma.membership.findUniqueOrThrow({
      where: { id: approveRes.body.approvalMembershipId },
      include: { identifier: true, profiles: true, entitlements: true },
    });
    expect(membership.personId).toBe(applicantAPersonId);
    expect(membership.identifier?.identifierValue).toMatch(/^GIT-IN-/);
    expect(membership.profiles[0]?.pincode).toBe('560002');
    expect(membership.entitlements).toHaveLength(1);

    const roleGrant = await adminPrisma.roleAssignment.findFirst({
      where: {
        personId: applicantAPersonId,
        countryId: countryInId,
        roleCode: SystemRoleCode.MEMBER,
        status: RoleAssignmentStatus.ACTIVE,
      },
    });
    expect(roleGrant).toBeTruthy();

    // Duplicate approval rejected with 409 Conflict
    await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appId}/approve`)
      .set('Cookie', adminInSession.cookie)
      .set('x-csrf-token', adminInSession.csrf)
      .send({ notes: 'Duplicate approve' })
      .expect(409);

    // 11. Student category grants STUDENT role and District B application stays hidden from Coord A
    const sessionS = await issueSession(studentPersonId, null);
    process.env.MALWARE_SCANNER_PROVIDER = 'none';
    process.env.REGISTRATION_REQUIRE_CLEAN_SCAN = 'false';
    resetApiEnvCache();

    const stStart = await request(app.getHttpServer())
      .post('/api/v1/registrations/drafts')
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({ countryId: countryInId, membershipType: 'STUDENT', preferredLanguage: 'kn' })
      .expect(201);
    const stId = stStart.body.id as string;

    const sEmail = `student.${runTag.toLowerCase()}@example.org`;
    const sPhone = `+9197${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    const sEChal = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({ contactType: 'EMAIL', value: sEmail })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({
        challengeId: sEChal.body.challengeId,
        otpCode: capturedOtps.find((x) => x.destination === sEmail)!.otpCode,
      })
      .expect(200);
    const sPChal = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({ contactType: 'PHONE', value: sPhone })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({
        challengeId: sPChal.body.challengeId,
        otpCode: capturedOtps.find((x) => x.destination === sPhone)!.otpCode,
      })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${stId}`)
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({
        version: 1,
        fullName: 'Student Mysuru',
        primaryLocationId: districtBId,
        pincode: '570001',
        eligibilityAnswers: { residesOrWorksInCountry: true, understandsNonShareholding: true },
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${stId}/consents`)
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({
        version: 2,
        acceptances: [
          {
            consentScope: 'MEMBERSHIP_TERMS',
            membershipTermsId: requiredTermsIds[0],
            granted: true,
          },
          { consentScope: 'PRIVACY_POLICY', membershipTermsId: requiredTermsIds[1], granted: true },
        ],
      })
      .expect(200);

    const sPre = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${stId}/documents/presign-upload`)
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({
        version: 3,
        documentType: 'IDENTITY_PROOF',
        fileName: 'student-id.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: pdfBytes.length,
      })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(sPre.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(pdfBytes)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${stId}/documents/${sPre.body.document.id}/finalize`)
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({ sha256: pdfSha })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${stId}/submit`)
      .set('Cookie', sessionS.cookie)
      .set('x-csrf-token', sessionS.csrf)
      .send({ version: 4, idempotencyKey: `idem-st-${runTag}` })
      .expect(200);

    // Coord A (District A) MUST NOT see District B Student application -> 403 Locality Denied
    await request(app.getHttpServer())
      .get(`/api/v1/admin/registrations/${stId}`)
      .set('Cookie', coordASession.cookie)
      .expect(403);

    const stApprove = await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${stId}/approve`)
      .set('Cookie', adminInSession.cookie)
      .set('x-csrf-token', adminInSession.csrf)
      .send({ notes: 'Approved student onboarding' })
      .expect(200);
    expect(stApprove.body.status).toBe('APPROVED');

    const studentRole = await adminPrisma.roleAssignment.findFirst({
      where: {
        personId: studentPersonId,
        countryId: countryInId,
        roleCode: SystemRoleCode.STUDENT,
        status: RoleAssignmentStatus.ACTIVE,
      },
    });
    expect(studentRole).toBeTruthy();
  }, 60_000);

  it('enforces Phase 5 audit hardening: OTP persistence/lockout, direct SQL RLS/immutability, storage replay, self-review, and concurrent approval', async () => {
    const auditRunTag = `${runTag}AUD`;
    const personX = await createPersonWithOidc(`AuditX ${auditRunTag}`);
    const personY = await createPersonWithOidc(`AuditY ${auditRunTag}`);
    // Grant personX COUNTRY_ADMIN in IN to test self-review/self-approval blocking
    await assignRole({
      personId: personX,
      role: SystemRoleCode.COUNTRY_ADMIN,
      countryId: countryInId,
    });

    const sessionX = await issueSession(personX, countryInId);
    const sessionY = await issueSession(personY, countryInId);
    const adminInSession = await issueSession(indiaAdminPersonId, countryInId);

    // A. OTP Security: persistent attempt counter, invalidation on reissue, timing-safe length mismatch, concurrent verify, 429 limits
    const otpEmail = `audit.otp.${auditRunTag.toLowerCase()}@example.org`;
    const chal1 = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ contactType: 'EMAIL', value: otpEmail })
      .expect(200);
    const code1 = capturedOtps.findLast((x) => x.destination === otpEmail)!.otpCode;

    // Short/malformed OTP length is rejected cleanly at DTO validation -> 400
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ challengeId: chal1.body.challengeId, otpCode: '123' })
      .expect(400);

    // 5 failed 6-digit attempts MUST persist across transactions and trigger 429 on 6th
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/registrations/contacts/verify-otp')
        .set('Cookie', sessionX.cookie)
        .set('x-csrf-token', sessionX.csrf)
        .send({ challengeId: chal1.body.challengeId, otpCode: '000000' })
        .expect(400);
    }
    const chalRow = await adminPrisma.registrationContactVerification.findUnique({
      where: { id: chal1.body.challengeId },
    });
    expect(chalRow?.attempts).toBe(5);

    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ challengeId: chal1.body.challengeId, otpCode: code1 })
      .expect(429);

    // Reissuing OTP yields chal2; verifying chal1 or reissuing invalidates older OTPs
    const chal2 = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ contactType: 'EMAIL', value: otpEmail })
      .expect(200);
    const code2 = capturedOtps.findLast((x) => x.destination === otpEmail)!.otpCode;

    // Concurrent verify against chal2: at most one 200, second gets 409 Conflict
    const [v1, v2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/registrations/contacts/verify-otp')
        .set('Cookie', sessionX.cookie)
        .set('x-csrf-token', sessionX.csrf)
        .send({ challengeId: chal2.body.challengeId, otpCode: code2 }),
      request(app.getHttpServer())
        .post('/api/v1/registrations/contacts/verify-otp')
        .set('Cookie', sessionX.cookie)
        .set('x-csrf-token', sessionX.csrf)
        .send({ challengeId: chal2.body.challengeId, otpCode: code2 }),
    ]);
    expect([v1.status, v2.status].sort()).toEqual([200, 409]);

    // Verify phone for personX and complete email+phone for personY
    const xPhone = `+9196${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    const xPChal = await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ contactType: 'PHONE', value: xPhone })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/verify-otp')
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({
        challengeId: xPChal.body.challengeId,
        otpCode: capturedOtps.findLast((x) => x.destination === xPhone)!.otpCode,
      })
      .expect(200);

    // Per-contact OTP resend rate limit (>5 within 10 mins -> 429)
    const rateEmail = `rate.${auditRunTag.toLowerCase()}@example.org`;
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/registrations/contacts/request-otp')
        .set('Cookie', sessionY.cookie)
        .set('x-csrf-token', sessionY.csrf)
        .send({ contactType: 'EMAIL', value: rateEmail })
        .expect(200);
    }
    await request(app.getHttpServer())
      .post('/api/v1/registrations/contacts/request-otp')
      .set('Cookie', sessionY.cookie)
      .set('x-csrf-token', sessionY.csrf)
      .send({ contactType: 'EMAIL', value: rateEmail })
      .expect(429);

    // B. Start draft for personX, verify storage replay / MIME enforcement / self-review / concurrent approval
    process.env.MALWARE_SCANNER_PROVIDER = 'none';
    process.env.REGISTRATION_REQUIRE_CLEAN_SCAN = 'false';
    resetApiEnvCache();

    const startX = await request(app.getHttpServer())
      .post('/api/v1/registrations/drafts')
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ countryId: countryInId, membershipType: 'STUDENT', preferredLanguage: 'en' })
      .expect(201);
    const appXId = startX.body.id as string;
    const reqTermIds = startX.body.requirementSnapshot.requiredTermsIds as string[];

    await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${appXId}`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({
        version: 1,
        fullName: 'Audit Applicant X',
        primaryLocationId: districtAId,
        pincode: '560010',
        eligibilityAnswers: { residesOrWorksInCountry: true, understandsNonShareholding: true },
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appXId}/consents`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({
        version: 2,
        acceptances: [
          { consentScope: 'MEMBERSHIP_TERMS', membershipTermsId: reqTermIds[0], granted: true },
          { consentScope: 'PRIVACY_POLICY', membershipTermsId: reqTermIds[1], granted: true },
        ],
      })
      .expect(200);

    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n');
    const pdfSha = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const preX = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appXId}/documents/presign-upload`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({
        version: 3,
        documentType: 'IDENTITY_PROOF',
        fileName: 'id-proof.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: Math.max(pdfBytes.length, pngBytes.length),
      })
      .expect(201);

    const toRel = (u: string) => {
      const parsed = new URL(u, 'http://127.0.0.1');
      return `${parsed.pathname}${parsed.search}`;
    };

    // Wrong MIME content (PNG uploaded under signed PDF token) -> 400
    await request(app.getHttpServer())
      .put(toRel(preX.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(pngBytes)
      .expect(400);

    await request(app.getHttpServer())
      .put(toRel(preX.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(pdfBytes)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appXId}/documents/${preX.body.document.id}/finalize`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ sha256: pdfSha })
      .expect(200);

    // Upload token replay AFTER finalize MUST fail (409) & duplicate finalize MUST fail (409)
    await request(app.getHttpServer())
      .put(toRel(preX.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(pdfBytes)
      .expect(409);

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appXId}/documents/${preX.body.document.id}/finalize`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ sha256: pdfSha })
      .expect(409);

    // Direct SQL Security Verification under actual gitpronet_app NOBYPASSRLS role
    const [roleRow] = await adminPrisma.$queryRaw<
      Array<{
        rolcanlogin: boolean;
        rolsuper: boolean;
        rolbypassrls: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
      }>
    >`SELECT rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = 'gitpronet_app'`;
    expect(roleRow).toEqual({
      rolcanlogin: true,
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
    });

    await adminPrisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE "gitpronet_app"');

      // Missing context returns 0 rows
      const missingCount = await tx.$queryRaw<Array<{ c: bigint }>>`
        SELECT COUNT(*) AS c FROM "public"."registration_applications"
      `;
      expect(Number(missingCount[0]?.c ?? -1)).toBe(0);

      // SELF_ONBOARDING cannot escalate status to APPROVED or scan_status to CLEAN
      await tx.$executeRaw`
        SELECT set_config('app.current_role', 'SELF_ONBOARDING', true),
               set_config('app.current_person_id', ${personX}, true),
               set_config('app.current_country_id', '', true)
      `;
      await expect(
        tx.$executeRaw`UPDATE "public"."registration_applications" SET "status" = 'APPROVED' WHERE "id" = ${appXId}::uuid`,
      ).rejects.toThrow();
      await expect(
        tx.$executeRaw`UPDATE "public"."registration_documents" SET "scan_status" = 'CLEAN' WHERE "id" = ${preX.body.document.id}::uuid`,
      ).rejects.toThrow();
      await expect(
        tx.$executeRaw`UPDATE "public"."consent_events" SET "granted" = false WHERE "person_id" = ${personX}::uuid`,
      ).rejects.toThrow();
      await expect(
        tx.$executeRaw`DELETE FROM "public"."registration_consents" WHERE "application_id" = ${appXId}::uuid`,
      ).rejects.toThrow();
      await expect(
        tx.$executeRaw`DELETE FROM "public"."registration_status_history" WHERE "application_id" = ${appXId}::uuid`,
      ).rejects.toThrow();
      await expect(
        tx.$executeRaw`UPDATE "public"."registration_reviews" SET "notes" = 'tampered' WHERE "application_id" = ${appXId}::uuid`,
      ).rejects.toThrow();
    });

    // Submit using shared predictable key "shared-key-audit"
    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appXId}/submit`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ version: 4, idempotencyKey: `shared-key-${auditRunTag}` })
      .expect(200);

    // Self-review & self-approval MUST be blocked even when applicant holds COUNTRY_ADMIN role -> 403
    await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appXId}/start-review`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appXId}/approve`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ notes: 'Self approve attempt' })
      .expect(403);

    // India Admin requests correction scoped strictly to ['pincode']
    const corrX = await request(app.getHttpServer())
      .post(`/api/v1/admin/registrations/${appXId}/request-correction`)
      .set('Cookie', adminInSession.cookie)
      .set('x-csrf-token', adminInSession.csrf)
      .send({ notes: 'Only fix pincode', correctionFields: ['pincode'] })
      .expect(200);

    // Changing unrequested field (fullName) during scoped correction -> 400
    await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${appXId}`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ version: corrX.body.version, fullName: 'Sneaky Name Change' })
      .expect(400);

    const fixedX = await request(app.getHttpServer())
      .patch(`/api/v1/registrations/${appXId}`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ version: corrX.body.version, pincode: '560011' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appXId}/submit`)
      .set('Cookie', sessionX.cookie)
      .set('x-csrf-token', sessionX.csrf)
      .send({ version: fixedX.body.version, idempotencyKey: `shared-key-${auditRunTag}` })
      .expect(200);

    // Simultaneous double approval race -> exactly ONE 200 and ONE 409, zero partial duplicates
    const [appR1, appR2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/admin/registrations/${appXId}/approve`)
        .set('Cookie', adminInSession.cookie)
        .set('x-csrf-token', adminInSession.csrf)
        .send({ notes: 'Concurrent approve 1' }),
      request(app.getHttpServer())
        .post(`/api/v1/admin/registrations/${appXId}/approve`)
        .set('Cookie', adminInSession.cookie)
        .set('x-csrf-token', adminInSession.csrf)
        .send({ notes: 'Concurrent approve 2' }),
    ]);
    expect([appR1.status, appR2.status].sort()).toEqual([200, 409]);

    const membershipsX = await adminPrisma.membership.findMany({
      where: { personId: personX, countryId: countryInId },
    });
    expect(membershipsX).toHaveLength(1);

    // Withdrawn draft cannot be submitted later & Person Y using same idempotencyKey does NOT hit global P2002
    const yStart = await request(app.getHttpServer())
      .post('/api/v1/registrations/drafts')
      .set('Cookie', sessionY.cookie)
      .set('x-csrf-token', sessionY.csrf)
      .send({ countryId: countryInId, membershipType: 'STUDENT', preferredLanguage: 'en' })
      .expect(201);
    const appYId = yStart.body.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appYId}/withdraw`)
      .set('Cookie', sessionY.cookie)
      .set('x-csrf-token', sessionY.csrf)
      .send({ version: 1, reason: 'No longer applying' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appYId}/submit`)
      .set('Cookie', sessionY.cookie)
      .set('x-csrf-token', sessionY.csrf)
      .send({ version: 2, idempotencyKey: `shared-key-${auditRunTag}` })
      .expect(409);
  }, 60_000);

  it('enforces scanStatus === CLEAN across applicant/reviewer downloads, token reuse, cross-access, and idempotent outbox deletion', async () => {
    const docPerson = await createPersonWithOidc(`Doc Security Applicant ${runTag}`);
    const otherPerson = await createPersonWithOidc(`Doc Security Outsider ${runTag}`);
    const docSession = await issueSession(docPerson, null);
    const otherSession = await issueSession(otherPerson, null);
    const inAdminSess = await issueSession(indiaAdminPersonId, countryInId);
    const zzAdminSess = await issueSession(zzAdminPersonId, countryZzId);
    const storageSvc = app.get(ObjectStorageService);

    const startRes = await request(app.getHttpServer())
      .post('/api/v1/registrations/drafts')
      .set('Cookie', docSession.cookie)
      .set('x-csrf-token', docSession.csrf)
      .send({ countryId: countryInId, membershipType: 'STUDENT', preferredLanguage: 'en' })
      .expect(201);
    const appId = startRes.body.id as string;

    const cleanPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n');
    const cleanSha = crypto.createHash('sha256').update(cleanPdf).digest('hex');

    // Upload a CLEAN document (version 1 -> 2)
    const cleanServer = await startMockClamAvServer('OK');
    process.env.MALWARE_SCANNER_PROVIDER = 'clamav';
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(cleanServer.port);
    process.env.REGISTRATION_REQUIRE_CLEAN_SCAN = 'true';
    resetApiEnvCache();

    const preClean = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/presign-upload`)
      .set('Cookie', docSession.cookie)
      .set('x-csrf-token', docSession.csrf)
      .send({
        version: 1,
        documentType: 'IDENTITY_PROOF',
        fileName: 'doc-clean.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: cleanPdf.length,
      })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(preClean.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(cleanPdf)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/${preClean.body.document.id}/finalize`)
      .set('Cookie', docSession.cookie)
      .set('x-csrf-token', docSession.csrf)
      .send({ sha256: cleanSha })
      .expect(200);
    await cleanServer.close();

    const cleanDocId = preClean.body.document.id as string;

    // 1. CLEAN document: applicant + IN reviewer downloads succeed
    const appCleanDl = await request(app.getHttpServer())
      .get(`/api/v1/registrations/${appId}/documents/${cleanDocId}/download-url`)
      .set('Cookie', docSession.cookie)
      .expect(200);
    await request(app.getHttpServer()).get(toRelativePath(appCleanDl.body.downloadUrl)).expect(200);

    const revCleanDl = await request(app.getHttpServer())
      .get(`/api/v1/admin/registrations/${appId}/documents/${cleanDocId}/download-url`)
      .set('Cookie', inAdminSess.cookie)
      .expect(200);
    await request(app.getHttpServer()).get(toRelativePath(revCleanDl.body.downloadUrl)).expect(200);

    // 7. Applicant accessing another applicant's CLEAN document denied
    await request(app.getHttpServer())
      .get(`/api/v1/registrations/${appId}/documents/${cleanDocId}/download-url`)
      .set('Cookie', otherSession.cookie)
      .expect(404);

    // 8. Reviewer from unauthorized country (NP) accessing IN CLEAN document denied
    await request(app.getHttpServer())
      .get(`/api/v1/admin/registrations/${appId}/documents/${cleanDocId}/download-url`)
      .set('Cookie', zzAdminSess.cookie)
      .expect(404);

    // Upload a second document to exercise non-CLEAN statuses without triggering malware reject on finalize
    const preNonClean = await request(app.getHttpServer())
      .post(`/api/v1/registrations/${appId}/documents/presign-upload`)
      .set('Cookie', docSession.cookie)
      .set('x-csrf-token', docSession.csrf)
      .send({
        version: 2,
        documentType: 'ADDITIONAL_SUPPORT',
        fileName: 'doc-states.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: cleanPdf.length,
      })
      .expect(201);
    await request(app.getHttpServer())
      .put(toRelativePath(preNonClean.body.uploadUrl))
      .set('Content-Type', 'application/pdf')
      .send(cleanPdf)
      .expect(200);

    const stateDocId = preNonClean.body.document.id as string;
    const { bucket } = storageSvc.getProviderAndBucket();
    const stateDocRecord = await adminPrisma.registrationDocument.findUniqueOrThrow({
      where: { id: stateDocId },
    });
    // Simulate a pre-minted token bound to this UPLOADED document
    await adminPrisma.registrationDocument.update({
      where: { id: stateDocId },
      data: { uploadStatus: 'UPLOADED', scanStatus: 'PENDING_SCAN', sha256: cleanSha },
    });
    const forgedStateToken = storageSvc.signTransferToken({
      op: 'get',
      bucket,
      key: stateDocRecord.storageKey,
      documentId: stateDocId,
      countryId: countryInId,
      exp: Math.floor(Date.now() / 1000) + 120,
    });

    // 2-5. PENDING_SCAN, SCANNING, SCAN_FAILED, INFECTED denied for applicant, reviewer & token consumption
    for (const status of ['PENDING_SCAN', 'SCANNING', 'SCAN_FAILED', 'INFECTED'] as const) {
      await adminPrisma.registrationDocument.update({
        where: { id: stateDocId },
        data: { scanStatus: status },
      });
      await request(app.getHttpServer())
        .get(`/api/v1/registrations/${appId}/documents/${stateDocId}/download-url`)
        .set('Cookie', docSession.cookie)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/v1/admin/registrations/${appId}/documents/${stateDocId}/download-url`)
        .set('Cookie', inAdminSess.cookie)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/v1/storage/signed-download?token=${encodeURIComponent(forgedStateToken)}`)
        .expect(403);
    }

    // 6. Previously CLEAN document changed to INFECTED invalidates previously issued download URL
    await adminPrisma.registrationDocument.update({
      where: { id: cleanDocId },
      data: { scanStatus: 'INFECTED' },
    });
    await request(app.getHttpServer()).get(toRelativePath(appCleanDl.body.downloadUrl)).expect(403);
    await request(app.getHttpServer()).get(toRelativePath(revCleanDl.body.downloadUrl)).expect(403);

    // 9. Document deletion is idempotent, records outbox purge + audit, and blocks old signed download URL
    const del1 = await request(app.getHttpServer())
      .delete(`/api/v1/registrations/${appId}/documents/${stateDocId}`)
      .set('Cookie', docSession.cookie)
      .set('x-csrf-token', docSession.csrf)
      .expect(200);
    expect(del1.body).toEqual({ deleted: true, documentId: stateDocId });

    const del2 = await request(app.getHttpServer())
      .delete(`/api/v1/registrations/${appId}/documents/${stateDocId}`)
      .set('Cookie', docSession.cookie)
      .set('x-csrf-token', docSession.csrf)
      .expect(200);
    expect(del2.body).toEqual({ deleted: true, documentId: stateDocId });

    const deletedDoc = await adminPrisma.registrationDocument.findUniqueOrThrow({
      where: { id: stateDocId },
    });
    expect(deletedDoc.uploadStatus).toBe('DELETED');
    expect(deletedDoc.deletedAt).not.toBeNull();

    const outboxDeletes = await adminPrisma.outboxEvent.findMany({
      where: { eventType: 'REGISTRATION_DOCUMENT_DELETE_REQUESTED', aggregateId: stateDocId },
    });
    expect(outboxDeletes).toHaveLength(1);

    const deleteAudits = await adminPrisma.auditEvent.findMany({
      where: { action: 'REGISTRATION_DOCUMENT_DELETED', objectId: stateDocId },
    });
    expect(deleteAudits.length).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .get(`/api/v1/registrations/${appId}/documents/${stateDocId}/download-url`)
      .set('Cookie', docSession.cookie)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/storage/signed-download?token=${encodeURIComponent(forgedStateToken)}`)
      .expect(404);
  }, 60_000);
});
