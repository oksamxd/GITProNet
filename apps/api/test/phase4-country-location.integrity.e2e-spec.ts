import { randomUUID } from 'crypto';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ContactType,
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
import { runControlledSeed } from '../prisma/seed';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

describe('Phase 4 Country, Location Hierarchy, Chapter & Coordinator Management (Real PostgreSQL NOBYPASSRLS)', () => {
  const runTag = randomUUID().slice(0, 8).toUpperCase();
  let adminPrisma: PrismaClient;
  let app: INestApplication;
  let runtimePrisma: PrismaService;
  let sessionService: SessionService;
  let auditService: AuditService;

  let countryInId: string;
  let countryZzId: string;

  let globalAdminPersonId: string;
  let indiaAdminPersonId: string;
  let localCoordPersonId: string;
  let candidateCoordPersonId: string;
  let regularMemberPersonId: string;

  let inRootLocationId: string;
  let inStateBlrId: string;
  let inDistrictBlrId: string;
  let inWardBlrId: string;
  let inDistrictMysId: string;
  let zzStateLocationId: string;

  let inBlrChapterId: string;
  let inMysChapterId: string;

  async function issueSession(personId: string, activeCountryId: string | null) {
    const authIdentity = await adminPrisma.authIdentity.findFirstOrThrow({
      where: { personId },
    });
    const issued = await sessionService.createSession({
      personId,
      authIdentityId: authIdentity.id,
      activeCountryId,
    });
    return {
      cookie: `gitpronet_session=${issued.rawSessionToken}`,
      csrf: issued.rawCsrfToken,
    };
  }

  async function createPersonWithRole(params: {
    name: string;
    role: SystemRoleCode;
    countryId: string | null;
    grantorId?: string;
  }): Promise<string> {
    const uid = randomUUID();
    const person = await adminPrisma.person.create({
      data: {
        legalName: params.name,
        preferredName: params.name,
      },
    });

    await adminPrisma.authIdentity.create({
      data: {
        personId: person.id,
        providerType: 'oidc',
        issuer: `https://idp.example.org/p4-${runTag}`,
        subject: `p4-sub-${uid}`,
        lastVerifiedAt: new Date(),
      },
    });

    await adminPrisma.contact.create({
      data: {
        personId: person.id,
        contactType: ContactType.EMAIL,
        valueNormalized: `p4-${uid}@example.org`,
        verifiedAt: new Date(),
      },
    });

    await adminPrisma.roleAssignment.create({
      data: {
        personId: person.id,
        roleCode: params.role,
        countryId: params.countryId,
        grantedByPersonId: params.grantorId ?? person.id,
        reason: `Phase 4 test role ${params.role}`,
        status: RoleAssignmentStatus.ACTIVE,
        startDate: new Date(),
      },
    });

    return person.id;
  }

  beforeAll(async () => {
    const baseDbUrl = process.env.DATABASE_URL;
    if (!baseDbUrl) {
      throw new Error('DATABASE_URL must be set to run Phase 4 PostgreSQL integration tests.');
    }

    adminPrisma = new PrismaClient();
    await adminPrisma.$connect();
    await runControlledSeed(adminPrisma);

    const india = await adminPrisma.country.findUniqueOrThrow({ where: { code: 'IN' } });
    countryInId = india.id;

    inRootLocationId = (
      await adminPrisma.location.findUniqueOrThrow({
        where: {
          countryId_level_code: {
            countryId: countryInId,
            level: LocationLevel.COUNTRY,
            code: 'IN',
          },
        },
      })
    ).id;

    const countryZz = await adminPrisma.country.upsert({
      where: { code: 'QZ' },
      update: { status: CountryStatus.ACTIVE },
      create: {
        code: 'QZ',
        name: `Test Republic ${runTag}`,
        currencyCode: 'USD',
        timezone: 'UTC',
        supportedLanguages: ['en'],
        status: CountryStatus.ACTIVE,
      },
    });
    countryZzId = countryZz.id;

    const zzRoot = await adminPrisma.location.upsert({
      where: {
        countryId_level_code: { countryId: countryZzId, level: LocationLevel.COUNTRY, code: 'QZ' },
      },
      update: { isActive: true },
      create: {
        countryId: countryZzId,
        level: LocationLevel.COUNTRY,
        code: 'QZ',
        name: 'Test Republic Root',
        isActive: true,
      },
    });

    const zzState = await adminPrisma.location.upsert({
      where: {
        countryId_level_code: { countryId: countryZzId, level: LocationLevel.STATE, code: 'QZ-S1' },
      },
      update: { isActive: true },
      create: {
        countryId: countryZzId,
        parentId: zzRoot.id,
        level: LocationLevel.STATE,
        code: 'QZ-S1',
        name: 'QZ State 1',
        isActive: true,
      },
    });
    zzStateLocationId = zzState.id;

    const stateBlr = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: inRootLocationId,
        level: LocationLevel.STATE,
        code: `KA-${runTag}`,
        name: `Karnataka ${runTag}`,
        isActive: true,
      },
    });
    inStateBlrId = stateBlr.id;

    const districtBlr = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: stateBlr.id,
        level: LocationLevel.DISTRICT,
        code: `BLR-${runTag}`,
        name: `Bengaluru ${runTag}`,
        isActive: true,
      },
    });
    inDistrictBlrId = districtBlr.id;

    const wardBlr = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: districtBlr.id,
        level: LocationLevel.WARD,
        code: `BLRW1-${runTag}`,
        name: `Ward 1 ${runTag}`,
        isActive: true,
      },
    });
    inWardBlrId = wardBlr.id;

    const districtMys = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: stateBlr.id,
        level: LocationLevel.DISTRICT,
        code: `MYS-${runTag}`,
        name: `Mysuru ${runTag}`,
        isActive: true,
      },
    });
    inDistrictMysId = districtMys.id;

    globalAdminPersonId = await createPersonWithRole({
      name: `Global Admin ${runTag}`,
      role: SystemRoleCode.GLOBAL_ADMIN,
      countryId: null,
    });
    indiaAdminPersonId = await createPersonWithRole({
      name: `India Admin ${runTag}`,
      role: SystemRoleCode.COUNTRY_ADMIN,
      countryId: countryInId,
      grantorId: globalAdminPersonId,
    });
    localCoordPersonId = await createPersonWithRole({
      name: `Bengaluru Coord ${runTag}`,
      role: SystemRoleCode.LOCAL_COORDINATOR,
      countryId: countryInId,
      grantorId: globalAdminPersonId,
    });
    candidateCoordPersonId = await createPersonWithRole({
      name: `Candidate Coord ${runTag}`,
      role: SystemRoleCode.LOCAL_COORDINATOR,
      countryId: countryInId,
      grantorId: globalAdminPersonId,
    });
    regularMemberPersonId = await createPersonWithRole({
      name: `Plain Member ${runTag}`,
      role: SystemRoleCode.MEMBER,
      countryId: countryInId,
      grantorId: globalAdminPersonId,
    });

    const blrCh = await adminPrisma.chapter.create({
      data: {
        countryId: countryInId,
        code: `CH-BLR-${runTag}`,
        name: `Bengaluru Chapter ${runTag}`,
        status: 'ACTIVE',
      },
    });
    inBlrChapterId = blrCh.id;

    const mysCh = await adminPrisma.chapter.create({
      data: {
        countryId: countryInId,
        code: `CH-MYS-${runTag}`,
        name: `Mysuru Chapter ${runTag}`,
        status: 'ACTIVE',
      },
    });
    inMysChapterId = mysCh.id;

    await adminPrisma.chapterScope.createMany({
      data: [
        { countryId: countryInId, chapterId: inBlrChapterId, locationId: inDistrictBlrId },
        { countryId: countryInId, chapterId: inMysChapterId, locationId: inDistrictMysId },
      ],
    });

    await adminPrisma.coordinatorAssignment.create({
      data: {
        countryId: countryInId,
        personId: localCoordPersonId,
        locationId: inDistrictBlrId,
        chapterId: inBlrChapterId,
        assignedByPersonId: globalAdminPersonId,
        reason: 'Seeded Bengaluru coordinator scope',
        startDate: new Date(),
      },
    });

    // Switch runtime AppModule to gitpronet_app (LOGIN NOSUPERUSER NOBYPASSRLS)
    let runtimeUrl = baseDbUrl;
    const roleCheck = await adminPrisma.$queryRaw<
      Array<{ rolsuper: boolean; rolbypassrls: boolean }>
    >`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;

    if (roleCheck[0]?.rolsuper || roleCheck[0]?.rolbypassrls) {
      const appPw = `AppP4_${runTag}_Sec!`;
      await adminPrisma.$executeRawUnsafe(
        `ALTER ROLE "gitpronet_app" WITH LOGIN PASSWORD '${appPw}' NOSUPERUSER NOBYPASSRLS`,
      );
      const parsed = new URL(baseDbUrl);
      parsed.username = 'gitpronet_app';
      parsed.password = appPw;
      runtimeUrl = parsed.toString();
    }

    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = runtimeUrl;
    process.env.SESSION_SECRET = 'phase4-integration-session-secret-32chars';
    process.env.CORS_ORIGIN = 'http://127.0.0.1:3000';
    process.env.FRONTEND_URL = 'http://127.0.0.1:3000';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';
    resetApiEnvCache();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApiApp(app, {
      corsOrigin: process.env.CORS_ORIGIN,
      enableSwagger: false,
    });
    await app.init();

    runtimePrisma = moduleRef.get(PrismaService);
    sessionService = moduleRef.get(SessionService);
    auditService = moduleRef.get(AuditService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (adminPrisma) await adminPrisma.$disconnect();
    resetApiEnvCache();
  });

  it('enforces unauthenticated and unauthorized default-deny on Phase 4 endpoints', async () => {
    await request(app.getHttpServer()).get('/api/v1/countries').expect(401);
    await request(app.getHttpServer()).get('/api/v1/locations').expect(401);
    await request(app.getHttpServer()).get('/api/v1/chapters').expect(401);
    await request(app.getHttpServer()).get('/api/v1/coordinator-assignments').expect(401);

    const memberSession = await issueSession(regularMemberPersonId, countryInId);
    await request(app.getHttpServer())
      .get('/api/v1/countries')
      .set('Cookie', memberSession.cookie)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/locations')
      .set('Cookie', memberSession.cookie)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/chapters')
      .set('Cookie', memberSession.cookie)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/coordinator-assignments')
      .set('Cookie', memberSession.cookie)
      .expect(403);
  });

  it('GLOBAL_ADMIN creates country, publishes versioned config & policy, enforces dependency checks on deactivation, and writes critical audit logs', async () => {
    const gaSession = await issueSession(globalAdminPersonId, null);

    // Create a clean country
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/countries')
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .send({
        code: 'KE',
        name: 'Kenya',
        currencyCode: 'KES',
        timezone: 'Africa/Nairobi',
        supportedLanguages: ['en', 'sw'],
        status: 'PLANNED',
        primaryHostname: 'kenya.gitpronet.org',
      })
      .expect(201);

    const kenyaId = (createRes.body as { id: string }).id;
    expect(createRes.body).toMatchObject({ code: 'KE', name: 'Kenya', status: 'PLANNED' });

    // Activate country
    const actRes = await request(app.getHttpServer())
      .post(`/api/v1/countries/${kenyaId}/activate`)
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .expect(200);
    expect((actRes.body as { status: string }).status).toBe('ACTIVE');

    // Update configuration -> should bump versionNumber from 1 to 2 preserving v1 history
    const cfgRes = await request(app.getHttpServer())
      .patch(`/api/v1/countries/${kenyaId}/configuration`)
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .send({
        membershipConfig: { requiresIdCheck: true },
        campaignConfig: { targetMembers: 10000 },
        domains: [{ hostname: 'kenya.gitpronet.org', isPrimary: true, isActive: true }],
      })
      .expect(200);

    expect(
      (cfgRes.body as { currentConfiguration: { versionNumber: number } }).currentConfiguration
        .versionNumber,
    ).toBe(2);
    expect((cfgRes.body as { configurationHistory: unknown[] }).configurationHistory.length).toBe(
      2,
    );

    // Publish policy version
    const polRes = await request(app.getHttpServer())
      .post(`/api/v1/countries/${kenyaId}/policies`)
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .send({
        code: 'KE_CHARTER',
        title: 'Kenya Governance Charter',
        contentHash: 'a'.repeat(64),
        status: 'ACTIVE',
      })
      .expect(201);
    expect((polRes.body as { versionNumber: number }).versionNumber).toBe(1);

    // Create an active location in Kenya -> deactivation must now fail with 409 Conflict
    const keLocCreateRes = await request(app.getHttpServer())
      .post('/api/v1/locations')
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .send({
        countryId: kenyaId,
        level: 'COUNTRY',
        code: 'KE',
        name: 'Kenya',
        isActive: true,
      })
      .expect(201);
    const rootLocId = (keLocCreateRes.body as { id: string }).id;

    // Deactivation must fail because Kenya has an active location dependency
    await request(app.getHttpServer())
      .post(`/api/v1/countries/${kenyaId}/deactivate`)
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .expect(409);

    // Verify India deactivation also fails due to seeded dependencies
    await request(app.getHttpServer())
      .post(`/api/v1/countries/${countryInId}/deactivate`)
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .expect(409);

    // Deactivate Kenya's single location -> now deactivation must succeed!
    await request(app.getHttpServer())
      .patch(`/api/v1/locations/${rootLocId}`)
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .send({ isActive: false })
      .expect(200);

    const deactRes = await request(app.getHttpServer())
      .post(`/api/v1/countries/${kenyaId}/deactivate`)
      .set('Cookie', gaSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', gaSession.csrf)
      .expect(200);
    expect((deactRes.body as { status: string }).status).toBe('INACTIVE');

    const auditRows = await adminPrisma.auditEvent.findMany({
      where: { countryId: kenyaId },
      select: { action: true },
    });
    const actions = auditRows.map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['COUNTRY_CREATED', 'COUNTRY_ACTIVATED', 'COUNTRY_DEACTIVATED']),
    );
  });

  it('COUNTRY_ADMIN can manage only assigned country and cannot create or cross into other countries', async () => {
    const inAdminSession = await issueSession(indiaAdminPersonId, countryInId);

    // Cannot create country
    await request(app.getHttpServer())
      .post('/api/v1/countries')
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({
        code: 'UG',
        name: 'Uganda',
        currencyCode: 'UGX',
        timezone: 'Africa/Kampala',
        supportedLanguages: ['en'],
      })
      .expect(403);

    // Cannot view or modify another country
    await request(app.getHttpServer())
      .get(`/api/v1/countries/${countryZzId}`)
      .set('Cookie', inAdminSession.cookie)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/countries/${countryZzId}/configuration`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ membershipConfig: {}, campaignConfig: {} })
      .expect(403);

    // Can view & update India
    const inList = await request(app.getHttpServer())
      .get('/api/v1/countries')
      .set('Cookie', inAdminSession.cookie)
      .expect(200);
    expect((inList.body as { items: Array<{ id: string }> }).items.map((c) => c.id)).toEqual([
      countryInId,
    ]);
  });

  it('enforces location hierarchy cycle prevention, cross-country denial, subtree closure sync, and concurrent moves', async () => {
    const inAdminSession = await issueSession(indiaAdminPersonId, countryInId);

    // Reject self-parent move
    await request(app.getHttpServer())
      .post(`/api/v1/locations/${inStateBlrId}/move`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ newParentId: inStateBlrId })
      .expect(400);

    // Reject moving State under its grandchild Ward (cycle prevention)
    await request(app.getHttpServer())
      .post(`/api/v1/locations/${inStateBlrId}/move`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ newParentId: inWardBlrId })
      .expect(400);

    // Reject creating a location in India under a QZ parent
    await request(app.getHttpServer())
      .post('/api/v1/locations')
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({
        countryId: countryInId,
        parentId: zzStateLocationId,
        level: 'DISTRICT',
        code: `X-${runTag}`,
        name: 'Cross Country Attempt',
      })
      .expect(403);

    // Create sibling state MH and move Mysuru district there -> verify LocationClosure updates cleanly
    const mhRes = await request(app.getHttpServer())
      .post('/api/v1/locations')
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({
        countryId: countryInId,
        parentId: inRootLocationId,
        level: 'STATE',
        code: `MH-${runTag}`,
        name: `Maharashtra ${runTag}`,
      })
      .expect(201);
    const mhStateId = (mhRes.body as { id: string }).id;

    // Create two child subtrees under MH and KA and move concurrently to verify row-lock safety
    const subARes = await request(app.getHttpServer())
      .post('/api/v1/locations')
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({
        countryId: countryInId,
        parentId: inStateBlrId,
        level: 'DISTRICT',
        code: `SUBA-${runTag}`,
        name: `Subtree A ${runTag}`,
      })
      .expect(201);
    const subAId = (subARes.body as { id: string }).id;

    const subBRes = await request(app.getHttpServer())
      .post('/api/v1/locations')
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({
        countryId: countryInId,
        parentId: mhStateId,
        level: 'DISTRICT',
        code: `SUBB-${runTag}`,
        name: `Subtree B ${runTag}`,
      })
      .expect(201);
    const subBId = (subBRes.body as { id: string }).id;

    const [moveA, moveB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/locations/${subAId}/move`)
        .set('Cookie', inAdminSession.cookie)
        .set('Origin', 'http://127.0.0.1:3000')
        .set('x-csrf-token', inAdminSession.csrf)
        .send({ newParentId: mhStateId }),
      request(app.getHttpServer())
        .post(`/api/v1/locations/${subBId}/move`)
        .set('Cookie', inAdminSession.cookie)
        .set('Origin', 'http://127.0.0.1:3000')
        .set('x-csrf-token', inAdminSession.csrf)
        .send({ newParentId: inStateBlrId }),
    ]);

    expect(moveA.status).toBe(200);
    expect(moveB.status).toBe(200);

    const mhDescendants = await adminPrisma.locationClosure.findMany({
      where: { ancestorId: mhStateId, depth: { gt: 0 } },
      select: { descendantId: true },
    });
    expect(mhDescendants.map((d) => d.descendantId)).toContain(subAId);
    expect(mhDescendants.map((d) => d.descendantId)).not.toContain(subBId);
  });

  it('enforces LOCAL_COORDINATOR locality boundaries on locations and chapters', async () => {
    const coordSession = await issueSession(localCoordPersonId, countryInId);

    // Allowed within Bengaluru district & descendant ward
    await request(app.getHttpServer())
      .get(`/api/v1/locations/${inDistrictBlrId}`)
      .set('Cookie', coordSession.cookie)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/locations/${inWardBlrId}`)
      .set('Cookie', coordSession.cookie)
      .expect(200);

    // Denied outside locality (Mysuru district)
    await request(app.getHttpServer())
      .get(`/api/v1/locations/${inDistrictMysId}`)
      .set('Cookie', coordSession.cookie)
      .expect(403);

    // Allowed chapter read for Bengaluru, denied for Mysuru
    await request(app.getHttpServer())
      .get(`/api/v1/chapters/${inBlrChapterId}`)
      .set('Cookie', coordSession.cookie)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/chapters/${inMysChapterId}`)
      .set('Cookie', coordSession.cookie)
      .expect(403);
  });

  it('manages chapters, chapter scopes under gitpronet_app, and rejects duplicate/cross-country scopes', async () => {
    const inAdminSession = await issueSession(indiaAdminPersonId, countryInId);

    const createdChap = await request(app.getHttpServer())
      .post('/api/v1/chapters')
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({
        countryId: countryInId,
        code: `CH-NEW-${runTag}`,
        name: `New Chapter ${runTag}`,
        locationIds: [inDistrictBlrId],
      })
      .expect(201);
    const chapterId = (createdChap.body as { id: string }).id;

    // Duplicate scope rejection
    await request(app.getHttpServer())
      .put(`/api/v1/chapters/${chapterId}/scopes`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ locationIds: [inDistrictBlrId, inDistrictBlrId] })
      .expect(400);

    // Cross-country scope rejection
    await request(app.getHttpServer())
      .put(`/api/v1/chapters/${chapterId}/scopes`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ locationIds: [zzStateLocationId] })
      .expect(403);

    // Valid scope replacement (triggers DELETE on chapter_scopes via gitpronet_app)
    const replacedScopes = await request(app.getHttpServer())
      .put(`/api/v1/chapters/${chapterId}/scopes`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ locationIds: [inDistrictMysId, inWardBlrId] })
      .expect(200);
    expect((replacedScopes.body as unknown[]).length).toBe(2);
  });

  it('creates, updates, revokes coordinator assignments and blocks self-assignment', async () => {
    const inAdminSession = await issueSession(indiaAdminPersonId, countryInId);

    // Block self-assignment
    await request(app.getHttpServer())
      .post('/api/v1/coordinator-assignments')
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({
        countryId: countryInId,
        personId: indiaAdminPersonId,
        locationId: inDistrictMysId,
        reason: 'Self-assignment attempt',
      })
      .expect(403);

    // Create assignment for candidate person
    const createdAssign = await request(app.getHttpServer())
      .post('/api/v1/coordinator-assignments')
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({
        countryId: countryInId,
        personId: candidateCoordPersonId,
        locationId: inDistrictMysId,
        chapterId: inMysChapterId,
        reason: 'Initial Mysuru assignment',
      })
      .expect(201);
    const assignId = (createdAssign.body as { id: string }).id;

    // Filter by personId
    const filtered = await request(app.getHttpServer())
      .get(`/api/v1/coordinator-assignments?personId=${candidateCoordPersonId}`)
      .set('Cookie', inAdminSession.cookie)
      .expect(200);
    expect((filtered.body as { total: number }).total).toBe(1);

    // Revoke assignment
    const revoked = await request(app.getHttpServer())
      .post(`/api/v1/coordinator-assignments/${assignId}/revoke`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ status: 'ENDED', reason: 'Term completed cleanly' })
      .expect(200);
    expect((revoked.body as { status: string }).status).toBe('ENDED');

    // Verify PostgreSQL RLS rejects wrong-country queries on RLS-protected audit_events via runtimePrisma
    const isolatedAuditEvents = await runtimePrisma.runInContext(
      {
        countryId: countryZzId,
        personId: indiaAdminPersonId,
        role: 'COUNTRY_ADMIN',
        allowSensitiveInclusion: false,
      },
      (tx) => tx.auditEvent.findMany({ where: { countryId: countryInId } }),
    );
    expect(isolatedAuditEvents).toHaveLength(0);

    // Verify application-level cross-country denial on locations for India COUNTRY_ADMIN
    await request(app.getHttpServer())
      .get(`/api/v1/locations?countryId=${countryZzId}`)
      .set('Cookie', inAdminSession.cookie)
      .expect(403);
  });

  it('blocks direct SQL DELETE/corruption on location_closures and enforces chapter_scopes RLS under gitpronet_app NOBYPASSRLS', async () => {
    // 1. Direct SQL DELETE/INSERT/UPDATE on location_closures MUST fail with 42501 permission denied
    // even inside a valid COUNTRY_ADMIN context because gitpronet_app holds SELECT-only privileges.
    await expect(
      runtimePrisma.runInContext(
        {
          countryId: countryInId,
          personId: indiaAdminPersonId,
          role: 'COUNTRY_ADMIN',
          allowSensitiveInclusion: false,
        },
        (tx) =>
          tx.$executeRaw`DELETE FROM "location_closures" WHERE "country_id" = ${countryInId}::uuid`,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      runtimePrisma.runInContext(
        {
          countryId: countryInId,
          personId: indiaAdminPersonId,
          role: 'COUNTRY_ADMIN',
          allowSensitiveInclusion: false,
        },
        (tx) =>
          tx.$executeRaw`INSERT INTO "location_closures" ("country_id", "ancestor_id", "descendant_id", "depth") VALUES (${countryInId}::uuid, ${inWardBlrId}::uuid, ${inStateBlrId}::uuid, 1)`,
      ),
    ).rejects.toThrow(/permission denied/i);

    // 2. Missing authorization context on location_closures & chapter_scopes fails closed
    await expect(
      runtimePrisma.$transaction((tx) => tx.locationClosure.findMany()),
    ).resolves.toHaveLength(0);

    await expect(
      runtimePrisma.$transaction((tx) => tx.chapterScope.findMany()),
    ).resolves.toHaveLength(0);

    await expect(
      runtimePrisma.$transaction((tx) => tx.chapterScope.deleteMany()),
    ).resolves.toMatchObject({ count: 0 });

    // 3. Invalid country context on chapter_scopes fails closed
    await expect(
      runtimePrisma.runInContext(
        {
          countryId: '00000000-0000-4000-8000-000000000000',
          personId: indiaAdminPersonId,
          role: 'COUNTRY_ADMIN',
          allowSensitiveInclusion: false,
        },
        (tx) => tx.chapterScope.deleteMany({ where: { chapterId: inBlrChapterId } }),
      ),
    ).resolves.toMatchObject({ count: 0 });

    // 4. Valid country context but unauthorized role/location (LOCAL_COORDINATOR) cannot delete/insert chapter_scopes
    await expect(
      runtimePrisma.runInContext(
        {
          countryId: countryInId,
          personId: localCoordPersonId,
          role: 'LOCAL_COORDINATOR',
          allowSensitiveInclusion: false,
        },
        (tx) => tx.chapterScope.deleteMany({ where: { chapterId: inBlrChapterId } }),
      ),
    ).resolves.toMatchObject({ count: 0 });

    await expect(
      runtimePrisma.runInContext(
        {
          countryId: countryInId,
          personId: localCoordPersonId,
          role: 'LOCAL_COORDINATOR',
          allowSensitiveInclusion: false,
        },
        (tx) =>
          tx.chapterScope.create({
            data: {
              countryId: countryInId,
              chapterId: inMysChapterId,
              locationId: inWardBlrId,
            },
          }),
      ),
    ).rejects.toThrow(/row-level security policy/i);

    // 5. Cross-country COUNTRY_ADMIN cannot delete another country's chapter_scopes (unauthorized chapter)
    const zzChapter = await adminPrisma.chapter.create({
      data: {
        countryId: countryZzId,
        code: `CH-QZ-${runTag}`,
        name: `QZ Chapter ${runTag}`,
        status: 'ACTIVE',
      },
    });
    await adminPrisma.chapterScope.create({
      data: {
        countryId: countryZzId,
        chapterId: zzChapter.id,
        locationId: zzStateLocationId,
      },
    });

    await expect(
      runtimePrisma.runInContext(
        {
          countryId: countryInId,
          personId: indiaAdminPersonId,
          role: 'COUNTRY_ADMIN',
          allowSensitiveInclusion: false,
        },
        (tx) => tx.chapterScope.deleteMany({ where: { chapterId: zzChapter.id } }),
      ),
    ).resolves.toMatchObject({ count: 0 });

    const intactZzScopes = await adminPrisma.chapterScope.count({
      where: { chapterId: zzChapter.id },
    });
    expect(intactZzScopes).toBe(1);
  });

  it('rolls back location moves and chapter scope changes atomically when critical audit insertion fails', async () => {
    const inAdminSession = await issueSession(indiaAdminPersonId, countryInId);

    const beforeDistrict = await adminPrisma.location.findUniqueOrThrow({
      where: { id: inDistrictBlrId },
    });
    const beforeScopes = await adminPrisma.chapterScope.findMany({
      where: { chapterId: inBlrChapterId },
      select: { locationId: true },
    });

    const spyMove = jest
      .spyOn(auditService, 'recordEvent')
      .mockRejectedValueOnce(new Error('Simulated audit failure on move'));

    await request(app.getHttpServer())
      .post(`/api/v1/locations/${inDistrictBlrId}/move`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ newParentId: inRootLocationId })
      .expect(500);

    spyMove.mockRestore();

    const afterFailedMove = await adminPrisma.location.findUniqueOrThrow({
      where: { id: inDistrictBlrId },
    });
    expect(afterFailedMove.parentId).toBe(beforeDistrict.parentId);

    const closureToParent = await adminPrisma.locationClosure.findUnique({
      where: {
        ancestorId_descendantId: {
          ancestorId: inStateBlrId,
          descendantId: inDistrictBlrId,
        },
      },
    });
    expect(closureToParent).not.toBeNull();

    const spyScopes = jest
      .spyOn(auditService, 'recordEvent')
      .mockRejectedValueOnce(new Error('Simulated audit failure on chapter scope update'));

    await request(app.getHttpServer())
      .put(`/api/v1/chapters/${inBlrChapterId}/scopes`)
      .set('Cookie', inAdminSession.cookie)
      .set('Origin', 'http://127.0.0.1:3000')
      .set('x-csrf-token', inAdminSession.csrf)
      .send({ locationIds: [inDistrictMysId] })
      .expect(500);

    spyScopes.mockRestore();

    const afterFailedScopes = await adminPrisma.chapterScope.findMany({
      where: { chapterId: inBlrChapterId },
      select: { locationId: true },
    });
    expect(afterFailedScopes.map((s) => s.locationId)).toEqual(
      beforeScopes.map((s) => s.locationId),
    );
  });
});
