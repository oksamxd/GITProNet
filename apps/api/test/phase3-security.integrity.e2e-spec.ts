import { randomUUID } from 'crypto';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { Controller, Get, type INestApplication, Param } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ChapterStatus,
  ContactType,
  CoordinatorAssignmentStatus,
  CountryStatus,
  LocationLevel,
  MembershipType,
  PrismaClient,
  RegistrationStatus,
  RoleAssignmentStatus,
  SystemRoleCode,
} from '@prisma/client';
import request from 'supertest';
import { UserRole } from '@gitpronet/types';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { AuditService } from '../src/audit/audit.service';
import { SessionService } from '../src/auth/session.service';
import { AuthorizationService } from '../src/authorization/authorization.service';
import { CountryContextService } from '../src/authorization/country-context.service';
import {
  RequireCountry,
  RequireLocality,
  RequirePermissions,
  RequireSensitiveInclusion,
  Roles,
} from '../src/authorization/decorators/auth.decorators';
import { resetApiEnvCache } from '../src/config/env.loader';
import { IdentityResolutionService } from '../src/identity/identity-resolution.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { runControlledSeed } from '../prisma/seed';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

// Intentionally omits @UseGuards(...) to prove global APP_GUARD pipeline enforces security
@Controller('test-authz')
class TestAuthzController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('member-only')
  @Roles(UserRole.MEMBER)
  @RequirePermissions('membership:self:read')
  memberOnly() {
    return { ok: true, scope: 'member' };
  }

  @Get('student-only')
  @Roles(UserRole.STUDENT)
  @RequirePermissions('membership:self:read')
  studentOnly() {
    return { ok: true, scope: 'student' };
  }

  @Get('sponsor-only')
  @Roles(UserRole.SPONSOR)
  @RequirePermissions('sponsor:self:manage')
  sponsorOnly() {
    return { ok: true, scope: 'sponsor' };
  }

  @Get('coordinator-preview')
  @Roles(UserRole.LOCAL_COORDINATOR)
  @RequirePermissions('sponsorship:allocate:preview')
  coordinatorPreview() {
    return { ok: true, scope: 'coordinator' };
  }

  @Get('country-admin/:countryId')
  @Roles(UserRole.COUNTRY_ADMIN)
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('membership:country:verify')
  countryAdmin(@Param('countryId') countryId: string) {
    return { ok: true, countryId };
  }

  @Get('finance-officer')
  @Roles(UserRole.FINANCE_OFFICER)
  @RequirePermissions('finance:refund:request')
  financeOfficer() {
    return { ok: true, scope: 'finance-officer' };
  }

  @Get('finance-approver')
  @Roles(UserRole.FINANCE_APPROVER)
  @RequirePermissions('finance:refund:approve')
  financeApprover() {
    return { ok: true, scope: 'finance-approver' };
  }

  @Get('global-admin')
  @Roles(UserRole.GLOBAL_ADMIN)
  @RequirePermissions('global:platform:administer')
  globalAdmin() {
    return { ok: true, scope: 'global-admin' };
  }

  @Get('locality/:locationId')
  @RequireCountry()
  @RequireLocality('locationId')
  @RequirePermissions('membership:locality:read')
  localityScoped(@Param('locationId') locationId: string) {
    return { ok: true, locationId };
  }

  @Get('inclusion-restricted')
  @RequireCountry()
  @RequireSensitiveInclusion()
  async inclusionRestricted() {
    const rows = await this.prisma.runForCurrentRequest((tx) =>
      tx.inclusionDeclaration.findMany({ select: { id: true, countryId: true } }),
    );
    return { count: rows.length };
  }

  @Get('rls-memberships')
  @Roles(UserRole.COUNTRY_ADMIN)
  @RequireCountry()
  async rlsMemberships() {
    const rows = await this.prisma.runForCurrentRequest((tx) =>
      tx.membership.findMany({ select: { id: true, countryId: true } }),
    );
    return { count: rows.length, countryIds: Array.from(new Set(rows.map((r) => r.countryId))) };
  }

  // Intentionally omits @Public(), @AuthenticatedSelfService(), @Roles(), and @RequirePermissions()
  // to verify default-deny RBAC enforcement.
  @Get('missing-metadata')
  missingMetadata() {
    return { ok: true };
  }
}

describe('Phase 3 Identity, Session, RBAC, Country, Locality & Real PostgreSQL RLS (Groups B-G)', () => {
  const runTag = randomUUID().slice(0, 8);
  let adminPrisma: PrismaClient;
  let app: INestApplication;
  let runtimePrisma: PrismaService;
  let identityService: IdentityResolutionService;
  let sessionService: SessionService;
  let authzService: AuthorizationService;
  let countryContextService: CountryContextService;
  let auditService: AuditService;

  let countryInId: string;
  let countryZzId: string;
  let districtBlrId: string;
  let wardBlrId: string;
  let districtMysId: string;
  let chapterBlrId: string;
  let chapterLocationChId: string;
  let adminActorId: string;

  beforeAll(async () => {
    const baseDbUrl = process.env.DATABASE_URL;
    if (!baseDbUrl) {
      throw new Error('DATABASE_URL must be set to execute Phase 3 PostgreSQL integration tests.');
    }

    adminPrisma = new PrismaClient();
    await adminPrisma.$connect();
    await runControlledSeed(adminPrisma);

    const india = await adminPrisma.country.findUniqueOrThrow({ where: { code: 'IN' } });
    countryInId = india.id;

    const countryZz = await adminPrisma.country.upsert({
      where: { code: 'ZZ' },
      update: { status: CountryStatus.ACTIVE },
      create: {
        code: 'ZZ',
        name: 'Test Federation',
        currencyCode: 'USD',
        timezone: 'UTC',
        supportedLanguages: ['en'],
        status: CountryStatus.ACTIVE,
      },
    });
    countryZzId = countryZz.id;

    const indiaRoot = await adminPrisma.location.findUniqueOrThrow({
      where: {
        countryId_level_code: { countryId: countryInId, level: LocationLevel.COUNTRY, code: 'IN' },
      },
    });
    const stateKa = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: indiaRoot.id,
        level: LocationLevel.STATE,
        code: `KA-${runTag}`,
        name: 'Karnataka',
      },
    });

    const districtBlr = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: stateKa.id,
        level: LocationLevel.DISTRICT,
        code: `BLR-${runTag}`,
        name: 'Bengaluru Urban',
      },
    });
    districtBlrId = districtBlr.id;

    const wardBlr = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: districtBlr.id,
        level: LocationLevel.WARD,
        code: `W1-${runTag}`,
        name: 'Bengaluru Ward 1',
      },
    });
    wardBlrId = wardBlr.id;

    const districtMys = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: stateKa.id,
        level: LocationLevel.DISTRICT,
        code: `MYS-${runTag}`,
        name: 'Mysuru',
      },
    });
    districtMysId = districtMys.id;

    const chapterLocation = await adminPrisma.location.create({
      data: {
        countryId: countryInId,
        parentId: stateKa.id,
        level: LocationLevel.TALUK,
        code: `CHLOC-${runTag}`,
        name: 'Chapter Taluk',
      },
    });
    chapterLocationChId = chapterLocation.id;

    const chapter = await adminPrisma.chapter.create({
      data: {
        countryId: countryInId,
        code: `BLR-CH-${runTag}`,
        name: 'Bengaluru Chapter',
        status: ChapterStatus.ACTIVE,
      },
    });
    chapterBlrId = chapter.id;

    await adminPrisma.chapterScope.create({
      data: {
        countryId: countryInId,
        chapterId: chapter.id,
        locationId: chapterLocation.id,
      },
    });

    const grantor = await adminPrisma.person.create({
      data: { legalName: `Admin Grantor ${runTag}` },
    });
    adminActorId = grantor.id;

    // Configure dedicated LOGIN NOSUPERUSER NOBYPASSRLS runtime DB connection
    let runtimeUrl = baseDbUrl;
    const roleCheck = await adminPrisma.$queryRaw<
      Array<{ rolsuper: boolean; rolbypassrls: boolean }>
    >`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;

    if (roleCheck[0]?.rolsuper || roleCheck[0]?.rolbypassrls) {
      const appPw = `AppRuntime_${runTag}_Sec!`;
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
    process.env.SESSION_SECRET = 'phase3-integration-session-secret-32chars';
    process.env.CORS_ORIGIN = 'http://127.0.0.1:3000';
    process.env.FRONTEND_URL = 'http://127.0.0.1:3000';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';
    resetApiEnvCache();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestAuthzController],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApiApp(app, {
      corsOrigin: process.env.CORS_ORIGIN,
      enableSwagger: false,
    });
    await app.init();

    runtimePrisma = moduleRef.get(PrismaService);
    identityService = moduleRef.get(IdentityResolutionService);
    sessionService = moduleRef.get(SessionService);
    authzService = moduleRef.get(AuthorizationService);
    countryContextService = moduleRef.get(CountryContextService);
    auditService = moduleRef.get(AuditService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (adminPrisma) await adminPrisma.$disconnect();
    resetApiEnvCache();
  });

  async function createSessionCookieForPerson(personId: string, countryId: string | null) {
    const identity = await adminPrisma.authIdentity.findFirstOrThrow({ where: { personId } });
    const issued = await sessionService.createSession({
      personId,
      authIdentityId: identity.id,
      activeCountryId: countryId,
    });
    return {
      sessionId: issued.sessionId,
      cookieHeader: `gitpronet_session=${issued.rawSessionToken}`,
      csrfToken: issued.rawCsrfToken,
    };
  }

  // --------------------------------------------------------------------------
  // B. Identity Resolution Tests
  // --------------------------------------------------------------------------
  describe('B. Global Person Identity Resolution', () => {
    it('creates new Person atomically without creating Membership, resolves existing Person, and rejects revoked identity', async () => {
      const issuer = `https://idp.example.org/${runTag}`;
      const subject = `sub-new-${runTag}`;

      const first = await identityService.resolveFromOidcClaims({
        issuer,
        subject,
        name: 'First Time User',
        email: `first-${runTag}@example.org`,
        emailVerified: true,
      });
      expect(first.isNewPerson).toBe(true);

      const memberships = await adminPrisma.membership.findMany({
        where: { personId: first.person.id },
      });
      expect(memberships).toHaveLength(0);

      const second = await identityService.resolveFromOidcClaims({ issuer, subject });
      expect(second.isNewPerson).toBe(false);
      expect(second.person.id).toBe(first.person.id);

      await adminPrisma.authIdentity.update({
        where: { id: first.authIdentity.id },
        data: { revokedAt: new Date() },
      });

      await expect(identityService.resolveFromOidcClaims({ issuer, subject })).rejects.toThrow(
        /revoked/i,
      );
    });

    it('never auto-links on unverified email, links safely on verified contact, and handles concurrent first-time logins', async () => {
      const existingPerson = await adminPrisma.person.create({
        data: { legalName: `Verified Contact Owner ${runTag}` },
      });
      const sharedEmail = `verified-${runTag}@example.org`;
      await adminPrisma.contact.create({
        data: {
          personId: existingPerson.id,
          contactType: ContactType.EMAIL,
          valueNormalized: sharedEmail,
          verifiedAt: new Date(),
        },
      });

      // Unverified email claim MUST create a separate Person, NOT link to existingPerson
      const unverifiedRes = await identityService.resolveFromOidcClaims({
        issuer: `https://idp2.example.org/${runTag}`,
        subject: `sub-unverified-${runTag}`,
        email: sharedEmail,
        emailVerified: false,
      });
      expect(unverifiedRes.person.id).not.toBe(existingPerson.id);

      // Verified email claim links safely to existingPerson and logs ContactOwnershipHistory
      const verifiedLinkRes = await identityService.resolveFromOidcClaims({
        issuer: `https://idp2.example.org/${runTag}`,
        subject: `sub-verified-link-${runTag}`,
        email: sharedEmail,
        emailVerified: true,
      });
      expect(verifiedLinkRes.person.id).toBe(existingPerson.id);
      expect(verifiedLinkRes.linkedViaVerifiedContact).toBe(true);

      // Concurrent first-time logins for identical (issuer, subject) resolve to single Person
      const concurrentIssuer = `https://idp-race.example.org/${runTag}`;
      const concurrentSubject = `sub-race-${runTag}`;
      const [r1, r2] = await Promise.all([
        identityService.resolveFromOidcClaims({
          issuer: concurrentIssuer,
          subject: concurrentSubject,
          name: 'Race User',
        }),
        identityService.resolveFromOidcClaims({
          issuer: concurrentIssuer,
          subject: concurrentSubject,
          name: 'Race User',
        }),
      ]);
      expect(r1.person.id).toBe(r2.person.id);
    });
  });

  // --------------------------------------------------------------------------
  // C. Session Lifecycle & CSRF Tests
  // --------------------------------------------------------------------------
  describe('C. Session Lifecycle & Security', () => {
    it('validates active session, rotates tokens, enforces CSRF, and rejects expired/revoked/logout sessions', async () => {
      const resolved = await identityService.resolveFromOidcClaims({
        issuer: `https://idp.example.org/${runTag}`,
        subject: `sub-session-${runTag}`,
        name: 'Session User',
      });

      const { sessionId, cookieHeader, csrfToken } = await createSessionCookieForPerson(
        resolved.person.id,
        null,
      );

      // Raw token must never be stored in DB
      const dbSession = await adminPrisma.authSession.findUniqueOrThrow({
        where: { id: sessionId },
      });
      expect(dbSession.tokenHash).not.toBe(cookieHeader.replace('gitpronet_session=', ''));
      expect(dbSession.tokenHash).toHaveLength(64);

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', [cookieHeader])
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', ['gitpronet_session=invalid-token'])
        .expect(401);

      // Missing CSRF token rejected
      await request(app.getHttpServer())
        .post('/api/v1/auth/rotate-session')
        .set('Cookie', [cookieHeader])
        .expect(403);

      // Valid rotation invalidates old token and issues new working token
      const rotRes = await request(app.getHttpServer())
        .post('/api/v1/auth/rotate-session')
        .set('Cookie', [cookieHeader])
        .set('x-csrf-token', csrfToken)
        .expect(200);

      const newCookies = rotRes.headers['set-cookie'] as unknown as string[];
      const newSessionCookie = newCookies
        .find((c) => c.startsWith('gitpronet_session='))!
        .split(';')[0]!;
      const newCsrf = newCookies
        .find((c) => c.startsWith('gitpronet_csrf='))!
        .split(';')[0]!
        .split('=')[1]!;

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', [cookieHeader])
        .expect(401);
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', [newSessionCookie])
        .expect(200);

      // Logout invalidates rotated session
      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Cookie', [newSessionCookie])
        .set('x-csrf-token', newCsrf)
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', [newSessionCookie])
        .expect(401);

      // Expired session rejected
      const expired = await sessionService.createSession({
        personId: resolved.person.id,
        authIdentityId: resolved.authIdentity.id,
        activeCountryId: null,
      });
      await adminPrisma.authSession.update({
        where: { id: expired.sessionId },
        data: {
          createdAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() - 1000),
        },
      });
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', [`gitpronet_session=${expired.rawSessionToken}`])
        .expect(401);
    });
  });

  // --------------------------------------------------------------------------
  // D & E. RBAC (All 8 Roles) & Country Authorization Tests
  // --------------------------------------------------------------------------
  describe('D & E. RBAC Matrix (All 8 Roles) & Country Switching', () => {
    const roleEndpoints: Array<{ role: SystemRoleCode; path: string; countryScoped: boolean }> = [
      { role: SystemRoleCode.MEMBER, path: '/api/v1/test-authz/member-only', countryScoped: true },
      {
        role: SystemRoleCode.STUDENT,
        path: '/api/v1/test-authz/student-only',
        countryScoped: true,
      },
      {
        role: SystemRoleCode.SPONSOR,
        path: '/api/v1/test-authz/sponsor-only',
        countryScoped: true,
      },
      {
        role: SystemRoleCode.LOCAL_COORDINATOR,
        path: '/api/v1/test-authz/coordinator-preview',
        countryScoped: true,
      },
      {
        role: SystemRoleCode.COUNTRY_ADMIN,
        path: '',
        countryScoped: true,
      },
      {
        role: SystemRoleCode.FINANCE_OFFICER,
        path: '/api/v1/test-authz/finance-officer',
        countryScoped: true,
      },
      {
        role: SystemRoleCode.FINANCE_APPROVER,
        path: '/api/v1/test-authz/finance-approver',
        countryScoped: true,
      },
      {
        role: SystemRoleCode.GLOBAL_ADMIN,
        path: '/api/v1/test-authz/global-admin',
        countryScoped: false,
      },
    ];

    it('enforces all 8 roles, rejects expired/revoked roles, blocks escalation, and rejects unauthorized country switching', async () => {
      for (const spec of roleEndpoints) {
        const res = await identityService.resolveFromOidcClaims({
          issuer: `https://idp-rbac.example.org/${runTag}`,
          subject: `sub-${spec.role}-${runTag}`,
        });

        await adminPrisma.roleAssignment.create({
          data: {
            personId: res.person.id,
            roleCode: spec.role,
            countryId: spec.countryScoped ? countryInId : null,
            grantedByPersonId: adminActorId,
            reason: 'RBAC test grant',
            startDate: new Date(Date.now() - 60_000),
          },
        });

        const { cookieHeader } = await createSessionCookieForPerson(
          res.person.id,
          spec.countryScoped ? countryInId : null,
        );

        const targetUrl =
          spec.role === SystemRoleCode.COUNTRY_ADMIN
            ? `/api/v1/test-authz/country-admin/${countryInId}`
            : spec.path;

        await request(app.getHttpServer()).get(targetUrl).set('Cookie', [cookieHeader]).expect(200);

        // Non-GLOBAL_ADMIN denied global admin route; ordinary roles denied inclusion-restricted route
        if (spec.role !== SystemRoleCode.GLOBAL_ADMIN) {
          await request(app.getHttpServer())
            .get('/api/v1/test-authz/global-admin')
            .set('Cookie', [cookieHeader])
            .expect(403);
        }
        await request(app.getHttpServer())
          .get('/api/v1/test-authz/inclusion-restricted')
          .set('Cookie', [cookieHeader])
          .expect(403);
      }

      // Expired and revoked roles are denied
      const expUser = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-rbac.example.org/${runTag}`,
        subject: `sub-expired-${runTag}`,
      });
      const expiredAssignment = await adminPrisma.roleAssignment.create({
        data: {
          personId: expUser.person.id,
          roleCode: SystemRoleCode.MEMBER,
          countryId: countryInId,
          grantedByPersonId: adminActorId,
          reason: 'Expired grant',
          startDate: new Date(Date.now() - 120_000),
          endDate: new Date(Date.now() - 60_000),
        },
      });
      const revokedAssignment = await adminPrisma.roleAssignment.create({
        data: {
          personId: expUser.person.id,
          roleCode: SystemRoleCode.SPONSOR,
          countryId: countryInId,
          grantedByPersonId: adminActorId,
          reason: 'Revoked grant',
          status: RoleAssignmentStatus.REVOKED,
          startDate: new Date(Date.now() - 120_000),
        },
      });
      expect(expiredAssignment.id).toBeTruthy();
      expect(revokedAssignment.id).toBeTruthy();

      const expCookie = await createSessionCookieForPerson(expUser.person.id, countryInId);
      await request(app.getHttpServer())
        .get('/api/v1/test-authz/member-only')
        .set('Cookie', [expCookie.cookieHeader])
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/test-authz/sponsor-only')
        .set('Cookie', [expCookie.cookieHeader])
        .expect(403);

      // Multi-country switching, cross-country IDOR, forged header rejection, and escalation check
      const multiUser = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-rbac.example.org/${runTag}`,
        subject: `sub-country-${runTag}`,
      });
      await adminPrisma.roleAssignment.create({
        data: {
          personId: multiUser.person.id,
          roleCode: SystemRoleCode.COUNTRY_ADMIN,
          countryId: countryInId,
          grantedByPersonId: adminActorId,
          reason: 'India Admin',
          startDate: new Date(Date.now() - 60_000),
        },
      });

      const multiSession = await createSessionCookieForPerson(multiUser.person.id, countryInId);

      // Forged x-country-id header does not override session country; param mismatch returns 403
      await request(app.getHttpServer())
        .get(`/api/v1/test-authz/country-admin/${countryZzId}`)
        .set('Cookie', [multiSession.cookieHeader])
        .set('x-country-id', countryZzId)
        .expect(403);

      // Unauthorized country switch rejected 403
      await request(app.getHttpServer())
        .post('/api/v1/auth/switch-country')
        .set('Cookie', [multiSession.cookieHeader])
        .set('x-csrf-token', multiSession.csrfToken)
        .send({ countryId: countryZzId })
        .expect(403);

      // Grant access in countryZzId -> country switch succeeds
      await adminPrisma.roleAssignment.create({
        data: {
          personId: multiUser.person.id,
          roleCode: SystemRoleCode.MEMBER,
          countryId: countryZzId,
          grantedByPersonId: adminActorId,
          reason: 'ZZ Member',
          startDate: new Date(Date.now() - 60_000),
        },
      });

      const switchRes = await request(app.getHttpServer())
        .post('/api/v1/auth/switch-country')
        .set('Cookie', [multiSession.cookieHeader])
        .set('x-csrf-token', multiSession.csrfToken)
        .send({ countryId: countryZzId })
        .expect(200);
      expect(switchRes.body.activeCountry.id).toBe(countryZzId);

      // Privilege escalation checks in AuthorizationService
      const validated = await sessionService.validateSessionAndBuildContext(
        multiSession.cookieHeader.replace('gitpronet_session=', ''),
      );
      // After switching to ZZ (where multiUser is only MEMBER), cannot grant roles;
      // switch back to IN (COUNTRY_ADMIN) and test self-elevation + GLOBAL_ADMIN denial
      await adminPrisma.authSession.update({
        where: { id: validated.securityContext.authSessionId },
        data: { activeCountryId: countryInId },
      });
      const inValidated = await sessionService.validateSessionAndBuildContext(
        multiSession.cookieHeader.replace('gitpronet_session=', ''),
      );
      expect(() =>
        authzService.assertRoleGrantAuthorized(
          inValidated.securityContext,
          multiUser.person.id,
          UserRole.COUNTRY_ADMIN,
          countryInId,
        ),
      ).toThrow(/Self-role elevation/i);
      expect(() =>
        authzService.assertRoleGrantAuthorized(
          inValidated.securityContext,
          adminActorId,
          UserRole.GLOBAL_ADMIN,
          null,
        ),
      ).toThrow(/GLOBAL_ADMIN/i);
      expect(() =>
        authzService.assertRoleGrantAuthorized(
          inValidated.securityContext,
          adminActorId,
          UserRole.MEMBER,
          countryZzId,
        ),
      ).toThrow(/active country/i);
    });
  });

  // --------------------------------------------------------------------------
  // F. Locality & Chapter Authorization Tests
  // --------------------------------------------------------------------------
  describe('F. Locality & Chapter Scope Authorization', () => {
    it('allows assigned locality + closure descendants + chapter scopes, denies unrelated, expired, and revoked coordinators', async () => {
      const coord = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-loc.example.org/${runTag}`,
        subject: `sub-coord-${runTag}`,
      });

      await adminPrisma.roleAssignment.create({
        data: {
          personId: coord.person.id,
          roleCode: SystemRoleCode.LOCAL_COORDINATOR,
          countryId: countryInId,
          grantedByPersonId: adminActorId,
          reason: 'Locality coordinator',
          startDate: new Date(Date.now() - 60_000),
        },
      });

      const activeCoord = await adminPrisma.coordinatorAssignment.create({
        data: {
          countryId: countryInId,
          personId: coord.person.id,
          locationId: districtBlrId,
          assignedByPersonId: adminActorId,
          status: CoordinatorAssignmentStatus.ACTIVE,
          reason: 'Assigned Bengaluru Urban',
          startDate: new Date(Date.now() - 60_000),
        },
      });

      // Chapter-based assignment
      await adminPrisma.coordinatorAssignment.create({
        data: {
          countryId: countryInId,
          personId: coord.person.id,
          chapterId: chapterBlrId,
          assignedByPersonId: adminActorId,
          status: CoordinatorAssignmentStatus.ACTIVE,
          reason: 'Assigned Bengaluru Chapter',
          startDate: new Date(Date.now() - 60_000),
        },
      });

      const { cookieHeader } = await createSessionCookieForPerson(coord.person.id, countryInId);

      // Direct assigned district, closure descendant ward, and chapter-scoped taluk succeed
      await request(app.getHttpServer())
        .get(`/api/v1/test-authz/locality/${districtBlrId}`)
        .set('Cookie', [cookieHeader])
        .expect(200);
      await request(app.getHttpServer())
        .get(`/api/v1/test-authz/locality/${wardBlrId}`)
        .set('Cookie', [cookieHeader])
        .expect(200);
      await request(app.getHttpServer())
        .get(`/api/v1/test-authz/locality/${chapterLocationChId}`)
        .set('Cookie', [cookieHeader])
        .expect(200);

      // Unrelated Mysuru district denied 403
      await request(app.getHttpServer())
        .get(`/api/v1/test-authz/locality/${districtMysId}`)
        .set('Cookie', [cookieHeader])
        .expect(403);

      // Revoking/ending coordinator assignment immediately revokes locality access
      await adminPrisma.coordinatorAssignment.update({
        where: { id: activeCoord.id },
        data: { status: CoordinatorAssignmentStatus.TRANSFERRED, endDate: new Date() },
      });

      await request(app.getHttpServer())
        .get(`/api/v1/test-authz/locality/${wardBlrId}`)
        .set('Cookie', [cookieHeader])
        .expect(403);
    });
  });

  // --------------------------------------------------------------------------
  // G. Real PostgreSQL Runtime RLS & Connection-Pool Isolation Tests
  // --------------------------------------------------------------------------
  describe('G. Runtime PostgreSQL RLS & Concurrent Isolation', () => {
    it('proves API runtime uses NOBYPASSRLS role, fails closed without context, protects inclusion & global audits, and isolates concurrent transactions', async () => {
      // 1. Verify runtimePrisma is connected as non-superuser NOBYPASSRLS role
      const roleRows = await runtimePrisma.$queryRaw<
        Array<{ current_user_name: string; rolsuper: boolean; rolbypassrls: boolean }>
      >`SELECT current_user AS current_user_name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user`;
      expect(roleRows[0]).toBeDefined();
      expect(roleRows[0]!.rolsuper).toBe(false);
      expect(roleRows[0]!.rolbypassrls).toBe(false);

      // 2. Seed real memberships + inclusion declarations in Country IN and Country ZZ, plus global audit
      const pIn = await adminPrisma.person.create({ data: { legalName: `IN Member ${runTag}` } });
      const pZz = await adminPrisma.person.create({ data: { legalName: `ZZ Member ${runTag}` } });
      const mIn = await adminPrisma.membership.create({
        data: {
          personId: pIn.id,
          countryId: countryInId,
          membershipType: MembershipType.PROFESSIONAL,
        },
      });
      const mZz = await adminPrisma.membership.create({
        data: {
          personId: pZz.id,
          countryId: countryZzId,
          membershipType: MembershipType.PROFESSIONAL,
        },
      });
      await adminPrisma.inclusionDeclaration.create({
        data: { membershipId: mIn.id, countryId: countryInId },
      });
      await adminPrisma.inclusionDeclaration.create({
        data: { membershipId: mZz.id, countryId: countryZzId },
      });
      await adminPrisma.auditEvent.create({
        data: {
          action: 'GLOBAL_SYSTEM_EVENT',
          countryId: null,
          objectType: 'Platform',
          objectId: runTag,
          reason: 'Global audit visibility check',
        },
      });

      // 3. Missing context fails closed
      await expect(
        runtimePrisma.runInContext(
          { countryId: null, role: '', allowSensitiveInclusion: false },
          async () => 'x',
        ),
      ).rejects.toThrow(/Missing database security context/i);

      // Unauthenticated / no-country query via runtimePrisma directly sees 0 RLS rows
      const bareCount = await runtimePrisma.membership.count();
      expect(bareCount).toBe(0);

      // 4. Country isolation & global audit protection
      const inMembers = await runtimePrisma.runInContext(
        { countryId: countryInId, role: 'COUNTRY_ADMIN', allowSensitiveInclusion: false },
        (tx) => tx.membership.findMany({ select: { id: true, countryId: true } }),
      );
      expect(inMembers.some((m) => m.id === mIn.id)).toBe(true);
      expect(inMembers.some((m) => m.countryId === countryZzId)).toBe(false);

      // Inclusion blocked when allowSensitiveInclusion = false
      const hiddenInclusion = await runtimePrisma.runInContext(
        { countryId: countryInId, role: 'COUNTRY_ADMIN', allowSensitiveInclusion: false },
        (tx) => tx.inclusionDeclaration.findMany(),
      );
      expect(hiddenInclusion).toHaveLength(0);

      // Inclusion visible ONLY for active country when allowSensitiveInclusion = true
      const allowedInclusion = await runtimePrisma.runInContext(
        { countryId: countryInId, role: 'COUNTRY_ADMIN', allowSensitiveInclusion: true },
        (tx) => tx.inclusionDeclaration.findMany({ select: { countryId: true } }),
      );
      expect(allowedInclusion.length).toBeGreaterThanOrEqual(1);
      expect(allowedInclusion.every((d) => d.countryId === countryInId)).toBe(true);

      // Global audit rows (country_id IS NULL) invisible to COUNTRY_ADMIN, visible to GLOBAL_ADMIN
      const countryAdminGlobalAudits = await runtimePrisma.runInContext(
        { countryId: countryInId, role: 'COUNTRY_ADMIN', allowSensitiveInclusion: false },
        (tx) => tx.auditEvent.findMany({ where: { countryId: null } }),
      );
      expect(countryAdminGlobalAudits).toHaveLength(0);

      const globalAdminAudits = await runtimePrisma.runInContext(
        { countryId: null, role: 'GLOBAL_ADMIN', allowSensitiveInclusion: false },
        (tx) => tx.auditEvent.findMany({ where: { objectId: runTag } }),
      );
      expect(globalAdminAudits.length).toBeGreaterThanOrEqual(1);

      // 5. Concurrent transaction isolation across pooled connections
      const results = await Promise.all([
        runtimePrisma.runInContext(
          { countryId: countryInId, role: 'COUNTRY_ADMIN', allowSensitiveInclusion: false },
          async (tx) => ({
            country: 'IN',
            rows: await tx.membership.findMany({ select: { countryId: true } }),
            inclusion: await tx.inclusionDeclaration.count(),
          }),
        ),
        runtimePrisma.runInContext(
          { countryId: countryZzId, role: 'COUNTRY_ADMIN', allowSensitiveInclusion: true },
          async (tx) => ({
            country: 'ZZ',
            rows: await tx.membership.findMany({ select: { countryId: true } }),
            inclusion: await tx.inclusionDeclaration.findMany({ select: { countryId: true } }),
          }),
        ),
        runtimePrisma.runInContext(
          { countryId: countryInId, role: 'MEMBER', allowSensitiveInclusion: false },
          async (tx) => ({
            country: 'IN_MEMBER',
            rows: await tx.membership.findMany({ select: { countryId: true } }),
            inclusion: await tx.inclusionDeclaration.count(),
          }),
        ),
      ]);

      expect(results[0].rows.every((r) => r.countryId === countryInId)).toBe(true);
      expect(results[0].inclusion).toBe(0);
      expect(results[1].rows.every((r) => r.countryId === countryZzId)).toBe(true);
      expect(results[1].inclusion.every((r) => r.countryId === countryZzId)).toBe(true);
      expect(results[2].rows.every((r) => r.countryId === countryInId)).toBe(true);
      expect(results[2].inclusion).toBe(0);

      // 6. End-to-end HTTP request -> AuthSessionGuard -> RbacGuard -> runForCurrentRequest -> RLS
      const inclusionPerm = await adminPrisma.permissionDefinition.findUniqueOrThrow({
        where: { code: 'inclusion:read_restricted' },
      });
      const rlsUser = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-rls.example.org/${runTag}`,
        subject: `sub-rls-http-${runTag}`,
      });
      await adminPrisma.roleAssignment.create({
        data: {
          personId: rlsUser.person.id,
          roleCode: SystemRoleCode.COUNTRY_ADMIN,
          countryId: countryInId,
          grantedByPersonId: adminActorId,
          reason: 'Country admin RLS HTTP test',
          startDate: new Date(Date.now() - 60_000),
        },
      });
      const rlsSession = await createSessionCookieForPerson(rlsUser.person.id, countryInId);

      // HTTP memberships sees only Country IN
      const httpMemberships = await request(app.getHttpServer())
        .get('/api/v1/test-authz/rls-memberships')
        .set('Cookie', [rlsSession.cookieHeader])
        .expect(200);
      expect(httpMemberships.body.countryIds).toEqual([countryInId]);

      // Without explicit inclusion:read_restricted RolePermission, HTTP inclusion route returns 403
      await request(app.getHttpServer())
        .get('/api/v1/test-authz/inclusion-restricted')
        .set('Cookie', [rlsSession.cookieHeader])
        .expect(403);

      // Grant explicit country-scoped inclusion:read_restricted permission to COUNTRY_ADMIN in IN
      await adminPrisma.rolePermission.create({
        data: {
          roleCode: SystemRoleCode.COUNTRY_ADMIN,
          permissionId: inclusionPerm.id,
          countryId: countryInId,
        },
      });
      const httpInclusion = await request(app.getHttpServer())
        .get('/api/v1/test-authz/inclusion-restricted')
        .set('Cookie', [rlsSession.cookieHeader])
        .expect(200);
      expect(httpInclusion.body.count).toBeGreaterThanOrEqual(1);
    });
  });

  // --------------------------------------------------------------------------
  // H. Phase 3.1 Security Remediation Verification (SEC-01..SEC-07)
  // --------------------------------------------------------------------------
  describe('H. Phase 3.1 Remediation Verification (gitpronet_app NOBYPASSRLS)', () => {
    it('SEC-01: resolves membership-only countries securely via self-person RLS without RoleAssignment', async () => {
      // 1. Single-country Membership-only user (NO RoleAssignment)
      const mOne = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-sec01.example.org/${runTag}`,
        subject: `sub-m1-${runTag}`,
      });
      await adminPrisma.membership.create({
        data: {
          personId: mOne.person.id,
          countryId: countryInId,
          membershipType: MembershipType.PROFESSIONAL,
          registrationStatus: RegistrationStatus.VERIFIED,
        },
      });
      const mOneSession = await createSessionCookieForPerson(mOne.person.id, null);
      const mOneMe = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', [mOneSession.cookieHeader])
        .expect(200);
      expect(mOneMe.body.authorizedCountries.map((c: { id: string }) => c.id)).toEqual([
        countryInId,
      ]);
      expect(mOneMe.body.activeCountry.id).toBe(countryInId);

      // Cannot switch into unauthorized country ZZ
      await request(app.getHttpServer())
        .post('/api/v1/auth/switch-country')
        .set('Cookie', [mOneSession.cookieHeader])
        .set('x-csrf-token', mOneSession.csrfToken)
        .send({ countryId: countryZzId })
        .expect(403);

      // 2. Multi-country Membership-only user (NO RoleAssignment)
      const mMulti = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-sec01.example.org/${runTag}`,
        subject: `sub-mmulti-${runTag}`,
      });
      await adminPrisma.membership.createMany({
        data: [
          {
            personId: mMulti.person.id,
            countryId: countryInId,
            membershipType: MembershipType.PROFESSIONAL,
            registrationStatus: RegistrationStatus.SUBMITTED,
          },
          {
            personId: mMulti.person.id,
            countryId: countryZzId,
            membershipType: MembershipType.STUDENT,
            registrationStatus: RegistrationStatus.DRAFT,
          },
        ],
      });
      const mMultiSession = await createSessionCookieForPerson(mMulti.person.id, null);
      const mMultiMe = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', [mMultiSession.cookieHeader])
        .expect(200);
      expect(mMultiMe.body.authorizedCountries.map((c: { id: string }) => c.id).sort()).toEqual(
        [countryInId, countryZzId].sort(),
      );
      expect(mMultiMe.body.activeCountry).toBeNull();

      await request(app.getHttpServer())
        .post('/api/v1/auth/switch-country')
        .set('Cookie', [mMultiSession.cookieHeader])
        .set('x-csrf-token', mMultiSession.csrfToken)
        .send({ countryId: countryZzId })
        .expect(200);

      // 3. Revoked/suspended/closed Membership is excluded from country discovery
      const mSuspended = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-sec01.example.org/${runTag}`,
        subject: `sub-msusp-${runTag}`,
      });
      await adminPrisma.membership.createMany({
        data: [
          {
            personId: mSuspended.person.id,
            countryId: countryInId,
            membershipType: MembershipType.PROFESSIONAL,
            registrationStatus: RegistrationStatus.SUSPENDED,
          },
          {
            personId: mSuspended.person.id,
            countryId: countryZzId,
            membershipType: MembershipType.PROFESSIONAL,
            registrationStatus: RegistrationStatus.CLOSED,
          },
        ],
      });
      const suspCountries = await countryContextService.getAuthorizedCountries(
        mSuspended.person.id,
      );
      expect(suspCountries).toHaveLength(0);

      // 4. Both Membership (IN) and RoleAssignment (ZZ) resolve together
      const mCombined = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-sec01.example.org/${runTag}`,
        subject: `sub-mcomb-${runTag}`,
      });
      await adminPrisma.membership.create({
        data: {
          personId: mCombined.person.id,
          countryId: countryInId,
          membershipType: MembershipType.PROFESSIONAL,
          registrationStatus: RegistrationStatus.VERIFIED,
        },
      });
      await adminPrisma.roleAssignment.create({
        data: {
          personId: mCombined.person.id,
          roleCode: SystemRoleCode.LOCAL_COORDINATOR,
          countryId: countryZzId,
          grantedByPersonId: adminActorId,
          reason: 'Combined test',
          startDate: new Date(Date.now() - 60_000),
        },
      });
      const combinedCountries = await countryContextService.getAuthorizedCountries(
        mCombined.person.id,
      );
      expect(combinedCountries.map((c) => c.id).sort()).toEqual([countryInId, countryZzId].sort());

      // 5. RLS isolation check: even an UNFILTERED tx.membership.findMany() inside
      // runForPersonCountryDiscovery sees ONLY that person's memberships (never other persons')
      const [rowsOne, rowsMulti] = await Promise.all([
        runtimePrisma.runForPersonCountryDiscovery(mOne.person.id, (tx) =>
          tx.membership.findMany({ select: { personId: true, countryId: true } }),
        ),
        runtimePrisma.runForPersonCountryDiscovery(mMulti.person.id, (tx) =>
          tx.membership.findMany({ select: { personId: true, countryId: true } }),
        ),
      ]);
      expect(rowsOne.length).toBe(1);
      expect(rowsOne.every((r) => r.personId === mOne.person.id)).toBe(true);
      expect(rowsMulti.length).toBe(2);
      expect(rowsMulti.every((r) => r.personId === mMulti.person.id)).toBe(true);

      // Writes are denied during SELF_COUNTRY_DISCOVERY (FOR SELECT policy only)
      await expect(
        runtimePrisma.runForPersonCountryDiscovery(mOne.person.id, (tx) =>
          tx.membership.create({
            data: {
              personId: mOne.person.id,
              countryId: countryZzId,
              membershipType: MembershipType.PROFESSIONAL,
            },
          }),
        ),
      ).rejects.toThrow();

      // Missing/invalid personId fails closed
      await expect(
        runtimePrisma.runForPersonCountryDiscovery('not-a-uuid', async () => []),
      ).rejects.toThrow(/Valid authenticated personId is required/);
      await expect(
        runtimePrisma.runInContext(
          {
            countryId: null,
            personId: null,
            role: 'SELF_COUNTRY_DISCOVERY',
            allowSensitiveInclusion: false,
          },
          async () => [],
        ),
      ).rejects.toThrow(/Valid authenticated personId is required/);
    });

    it('SEC-03: enforces global default-deny authentication and authorization without @UseGuards', async () => {
      // Public health endpoint works without session
      await request(app.getHttpServer()).get('/api/v1/health').expect(200);

      // Route missing @UseGuards and missing metadata rejects unauthenticated calls (401)
      await request(app.getHttpServer()).get('/api/v1/test-authz/missing-metadata').expect(401);

      // Authenticated user still gets 403 default-deny when route lacks @Roles/@RequirePermissions/@AuthenticatedSelfService
      const user = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-sec03.example.org/${runTag}`,
        subject: `sub-sec03-${runTag}`,
      });
      await adminPrisma.roleAssignment.create({
        data: {
          personId: user.person.id,
          roleCode: SystemRoleCode.GLOBAL_ADMIN,
          countryId: null,
          grantedByPersonId: adminActorId,
          reason: 'Even GLOBAL_ADMIN cannot bypass missing endpoint metadata',
          startDate: new Date(Date.now() - 60_000),
        },
      });
      const session = await createSessionCookieForPerson(user.person.id, countryInId);
      await request(app.getHttpServer())
        .get('/api/v1/test-authz/missing-metadata')
        .set('Cookie', [session.cookieHeader])
        .expect(403);
    });

    it('SEC-04: rolls back session mutations atomically when critical audit writes fail and preserves SAVEPOINT isolation for non-critical writes', async () => {
      const user = await identityService.resolveFromOidcClaims({
        issuer: `https://idp-sec04.example.org/${runTag}`,
        subject: `sub-sec04-${runTag}`,
      });
      await adminPrisma.roleAssignment.createMany({
        data: [
          {
            personId: user.person.id,
            roleCode: SystemRoleCode.MEMBER,
            countryId: countryInId,
            grantedByPersonId: adminActorId,
            reason: 'Atomicity test IN',
            startDate: new Date(Date.now() - 60_000),
          },
          {
            personId: user.person.id,
            roleCode: SystemRoleCode.MEMBER,
            countryId: countryZzId,
            grantedByPersonId: adminActorId,
            reason: 'Atomicity test ZZ',
            startDate: new Date(Date.now() - 60_000),
          },
        ],
      });

      const identity = await adminPrisma.authIdentity.findFirstOrThrow({
        where: { personId: user.person.id },
      });

      // 1. Critical audit failure on createSession rolls back session insert
      const beforeSessions = await adminPrisma.authSession.count({
        where: { personId: user.person.id },
      });
      const failSpy = jest
        .spyOn(auditService, 'recordEvent')
        .mockRejectedValueOnce(new Error('Simulated audit failure'));
      await expect(
        sessionService.createSession({
          personId: user.person.id,
          authIdentityId: identity.id,
          activeCountryId: countryInId,
        }),
      ).rejects.toThrow(/Simulated audit failure/);
      failSpy.mockRestore();
      const afterCreateFailSessions = await adminPrisma.authSession.count({
        where: { personId: user.person.id },
      });
      expect(afterCreateFailSessions).toBe(beforeSessions);

      // 2. Create real session, then fail audit on rotateSession -> old stays active, new not created
      const issued = await sessionService.createSession({
        personId: user.person.id,
        authIdentityId: identity.id,
        activeCountryId: countryInId,
      });
      const rotSpy = jest
        .spyOn(auditService, 'recordEvent')
        .mockRejectedValueOnce(new Error('Simulated rotate audit failure'));
      await expect(sessionService.rotateSession(issued.sessionId)).rejects.toThrow(
        /Simulated rotate audit failure/,
      );
      rotSpy.mockRestore();

      const oldAfterFailedRot = await adminPrisma.authSession.findUniqueOrThrow({
        where: { id: issued.sessionId },
      });
      expect(oldAfterFailedRot.revokedAt).toBeNull();
      const childSessions = await adminPrisma.authSession.count({
        where: { rotatedFromSessionId: issued.sessionId },
      });
      expect(childSessions).toBe(0);

      // 3. Fail audit on switchCountry -> activeCountryId stays countryInId
      const validated = await sessionService.validateSessionAndBuildContext(issued.rawSessionToken);
      const swSpy = jest
        .spyOn(auditService, 'recordEvent')
        .mockRejectedValueOnce(new Error('Simulated switch audit failure'));
      await expect(
        countryContextService.switchCountry(validated.securityContext, {
          countryId: countryZzId,
        }),
      ).rejects.toThrow(/Simulated switch audit failure/);
      swSpy.mockRestore();

      const afterFailedSwitch = await adminPrisma.authSession.findUniqueOrThrow({
        where: { id: issued.sessionId },
      });
      expect(afterFailedSwitch.activeCountryId).toBe(countryInId);

      // 4. Fail audit on revokeSession -> session stays unrevoked
      const revSpy = jest
        .spyOn(auditService, 'recordEvent')
        .mockRejectedValueOnce(new Error('Simulated revoke audit failure'));
      await expect(
        sessionService.revokeSession(issued.sessionId, 'USER_LOGOUT', {
          auditAction: 'AUTH_LOGOUT',
        }),
      ).rejects.toThrow(/Simulated revoke audit failure/);
      revSpy.mockRestore();

      const afterFailedRevoke = await adminPrisma.authSession.findUniqueOrThrow({
        where: { id: issued.sessionId },
      });
      expect(afterFailedRevoke.revokedAt).toBeNull();

      // 5. Non-critical audit write failure inside txClient (missing allowSystemAuditWrite for global row)
      // uses SAVEPOINT and preserves outer work without poisoning transaction
      const createdId = await runtimePrisma.runInContext(
        {
          countryId: countryInId,
          personId: user.person.id,
          role: 'SYSTEM_AUTH',
          allowSensitiveInclusion: false,
          allowSystemAuditWrite: false,
        },
        async (tx) => {
          const p = await tx.person.create({ data: { legalName: `Savepoint Survivor ${runTag}` } });
          await auditService.recordEvent(
            {
              actorPersonId: user.person.id,
              action: 'NON_CRITICAL_TEST',
              countryId: null,
              objectType: 'Person',
              objectId: p.id,
              critical: false,
            },
            tx,
          );
          return p.id;
        },
      );
      const savedPerson = await adminPrisma.person.findUnique({ where: { id: createdId } });
      expect(savedPerson).not.toBeNull();
    });

    it('SEC-06: blocks automatic verified-contact relinking when prior identity on same issuer was revoked while allowing distinct unrevoked issuer', async () => {
      const issuerA = `https://idp-a-sec06.example.org/${runTag}`;
      const issuerB = `https://idp-b-sec06.example.org/${runTag}`;
      const email1 = `revoked-relink-${runTag}@example.org`;

      const p1 = await identityService.resolveFromOidcClaims({
        issuer: issuerA,
        subject: `sub-1-${runTag}`,
        email: email1,
        emailVerified: true,
      });

      await adminPrisma.authIdentity.update({
        where: { id: p1.authIdentity.id },
        data: { revokedAt: new Date() },
      });

      // Attacker/new subject on same issuerA sharing verified email1 must be rejected
      await expect(
        identityService.resolveFromOidcClaims({
          issuer: issuerA,
          subject: `sub-2-new-${runTag}`,
          email: email1,
          emailVerified: true,
        }),
      ).rejects.toThrow(/automatic relinking is prohibited/);

      // Separate unrevoked person can still link a distinct trusted issuerB via verified contact
      const email2 = `multi-idp-${runTag}@example.org`;
      const p2 = await identityService.resolveFromOidcClaims({
        issuer: issuerA,
        subject: `sub-p2-a-${runTag}`,
        email: email2,
        emailVerified: true,
      });
      const linkedB = await identityService.resolveFromOidcClaims({
        issuer: issuerB,
        subject: `sub-p2-b-${runTag}`,
        email: email2,
        emailVerified: true,
      });
      expect(linkedB.person.id).toBe(p2.person.id);
      expect(linkedB.linkedViaVerifiedContact).toBe(true);
    });

    it('SEC-07: clears transaction-local RLS context cleanly after rollback', async () => {
      await expect(
        runtimePrisma.runInContext(
          {
            countryId: countryZzId,
            role: 'GLOBAL_ADMIN',
            allowSensitiveInclusion: true,
          },
          async (tx) => {
            const duringTx = await tx.membership.findMany();
            expect(duringTx.length).toBeGreaterThanOrEqual(1);
            throw new Error('Force rollback');
          },
        ),
      ).rejects.toThrow(/Force rollback/);

      // Immediately afterward without context, runtimePrisma cannot see memberships
      const leakedRows = await runtimePrisma.membership.findMany();
      expect(leakedRows).toHaveLength(0);
    });
  });
});
