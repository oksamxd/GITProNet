import { randomUUID } from 'crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { OidcClientService } from '../src/auth/oidc-client.service';
import { resetApiEnvCache } from '../src/config/env.loader';
import { PrismaService } from '../src/prisma/prisma.service';
import { MockOidcTestServer } from './helpers/mock-oidc-server';

describe('Phase 3 OIDC Authorization Code Flow & Security (Group A)', () => {
  let app: INestApplication;
  let oidcServer: MockOidcTestServer;
  let oidcBaseUrl: string;
  let oidcClientService: OidcClientService;

  const txStore = new Map<string, Record<string, unknown>>();
  const sessionStore = new Map<string, Record<string, unknown>>();
  const personStore = new Map<string, Record<string, unknown>>();
  const identityStore = new Map<string, Record<string, unknown>>();

  const mockPrisma = {
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: jest.fn().mockResolvedValue(undefined),
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    $executeRaw: jest.fn().mockResolvedValue(1),
    $executeRawUnsafe: jest.fn().mockResolvedValue(1),
    $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(mockPrisma)),
    runInContext: jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
      cb(mockPrisma),
    ),
    runForPersonCountryDiscovery: jest.fn(
      async (_personId: string, cb: (tx: unknown) => Promise<unknown>) => cb(mockPrisma),
    ),
    oidcAuthTransaction: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const record = { id: randomUUID(), consumedAt: null, ...data };
        txStore.set(String(data.stateHash), record);
        return record;
      }),
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: {
            stateHash: string;
            browserBindingHash: string;
            consumedAt: null;
            expiresAt: { gt: Date };
          };
          data: { consumedAt: Date };
        }) => {
          const rec = txStore.get(where.stateHash);
          if (
            !rec ||
            rec.browserBindingHash !== where.browserBindingHash ||
            rec.consumedAt !== null ||
            (rec.expiresAt as Date) <= where.expiresAt.gt
          ) {
            return { count: 0 };
          }
          rec.consumedAt = data.consumedAt;
          return { count: 1 };
        },
      ),
      findUniqueOrThrow: jest.fn(async ({ where }: { where: { stateHash: string } }) => {
        const rec = txStore.get(where.stateHash);
        if (!rec) throw new Error('Not found');
        return rec;
      }),
    },
    authIdentity: {
      findUnique: jest.fn(
        async ({ where }: { where: { issuer_subject: { issuer: string; subject: string } } }) => {
          const key = `${where.issuer_subject.issuer}|${where.issuer_subject.subject}`;
          const idRec = identityStore.get(key);
          if (!idRec) return null;
          return { ...idRec, person: personStore.get(String(idRec.personId)) };
        },
      ),
      update: jest.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          for (const rec of identityStore.values()) {
            if (rec.id === where.id) {
              Object.assign(rec, data);
              return rec;
            }
          }
          throw new Error('Not found');
        },
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const rec = { id, revokedAt: null, ...data };
        identityStore.set(`${data.issuer}|${data.subject}`, rec);
        return rec;
      }),
    },
    person: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const rec = { id, status: 'ACTIVE', ...data };
        personStore.set(id, rec);
        return rec;
      }),
    },
    contact: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: randomUUID(),
        ...data,
      })),
    },
    contactOwnershipHistory: {
      create: jest.fn().mockResolvedValue({}),
    },
    roleAssignment: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    rolePermission: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    membership: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    sponsorProfile: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    coordinatorAssignment: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    authSession: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const rec = { id, revokedAt: null, revocationReason: null, ...data };
        sessionStore.set(String(data.tokenHash), rec);
        return rec;
      }),
      findUnique: jest.fn(async ({ where }: { where: { tokenHash?: string; id?: string } }) => {
        let rec: Record<string, unknown> | undefined;
        if (where.tokenHash) {
          rec = sessionStore.get(where.tokenHash);
        } else if (where.id) {
          rec = Array.from(sessionStore.values()).find((s) => s.id === where.id);
        }
        if (!rec) return null;
        const person = personStore.get(String(rec.personId));
        const authIdentity = Array.from(identityStore.values()).find(
          (i) => i.id === rec!.authIdentityId,
        );
        return { ...rec, person, authIdentity };
      }),
      update: jest.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          for (const rec of sessionStore.values()) {
            if (rec.id === where.id) {
              Object.assign(rec, data);
              return rec;
            }
          }
          throw new Error('Session not found');
        },
      ),
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id?: string; revokedAt?: null };
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const rec of sessionStore.values()) {
            if (where.id && rec.id !== where.id) continue;
            if (where.revokedAt === null && rec.revokedAt !== null) continue;
            Object.assign(rec, data);
            count += 1;
          }
          return { count };
        },
      ),
    },
    auditEvent: {
      create: jest.fn().mockResolvedValue({ id: randomUUID() }),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };

  beforeAll(async () => {
    oidcServer = new MockOidcTestServer();
    oidcBaseUrl = await oidcServer.start();

    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://gitpronet_app:test@127.0.0.1:5432/gitpronet_test';
    process.env.OIDC_ISSUER_URL = oidcBaseUrl;
    process.env.OIDC_CLIENT_ID = 'test-client';
    process.env.OIDC_CLIENT_SECRET = 'test-client-secret';
    process.env.OIDC_REDIRECT_URI = 'http://127.0.0.1:4000/api/v1/auth/callback';
    process.env.OIDC_ALLOW_INSECURE_HTTP = 'true';
    process.env.SESSION_SECRET = 'test-session-secret-with-at-least-32-characters';
    process.env.FRONTEND_URL = 'http://127.0.0.1:3000';
    process.env.CORS_ORIGIN = 'http://127.0.0.1:3000';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';
    resetApiEnvCache();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    app = moduleRef.createNestApplication();
    configureApiApp(app, {
      corsOrigin: process.env.CORS_ORIGIN,
      enableSwagger: false,
    });
    await app.init();

    oidcClientService = moduleRef.get(OidcClientService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (oidcServer) await oidcServer.stop();
    resetApiEnvCache();
  });

  async function initiateLogin(returnTo = '/member') {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/auth/login?returnTo=${encodeURIComponent(returnTo)}`)
      .expect(302);

    const location = res.headers.location as string;
    const authUrl = new URL(location);
    const setCookies = res.headers['set-cookie'] as unknown as string[];
    const txCookie = setCookies.find((c) => c.startsWith('gitpronet_oidc_tx='))!.split(';')[0]!;
    return {
      state: authUrl.searchParams.get('state')!,
      nonce: authUrl.searchParams.get('nonce')!,
      codeChallenge: authUrl.searchParams.get('code_challenge')!,
      codeChallengeMethod: authUrl.searchParams.get('code_challenge_method')!,
      txCookie,
    };
  }

  it('completes OIDC PKCE login, sets HTTP-only session cookie, serves /auth/me, and rejects replay', async () => {
    const login = await initiateLogin('/member');
    expect(login.codeChallengeMethod).toBe('S256');
    expect(login.state).toBeTruthy();
    expect(login.nonce).toBeTruthy();

    const code = `code-${randomUUID()}`;
    oidcServer.issueAuthCode({
      code,
      nonce: login.nonce,
      codeChallenge: login.codeChallenge,
      sub: 'sub-happy-1',
    });

    const cbRes = await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(302);

    expect(cbRes.headers.location).toBe('http://127.0.0.1:3000/member');
    const cookies = cbRes.headers['set-cookie'] as unknown as string[];
    const sessionCookie = cookies.find((c) => c.startsWith('gitpronet_session='))!;
    expect(sessionCookie).toContain('HttpOnly');

    const sessionPair = sessionCookie.split(';')[0]!;
    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', [sessionPair])
      .expect(200);

    expect(meRes.body).toMatchObject({
      authenticated: true,
      issuer: oidcBaseUrl,
      onboardingPending: true,
    });

    // Replay attempt with the same state/code must fail 401
    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(401);
  });

  it('rejects invalid state, missing browser binding cookie, and open-redirect returnTo', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/auth/login?returnTo=https://evil.example.com')
      .expect(400);

    const login = await initiateLogin();
    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=abc&state=wrong-state`)
      .set('Cookie', [login.txCookie])
      .expect(401);

    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=abc&state=${login.state}`)
      .expect(401);
  });

  it('rejects invalid nonce, untrusted signature, wrong issuer, wrong audience, expired token, and bad code', async () => {
    // Invalid nonce
    let login = await initiateLogin();
    let code = `code-${randomUUID()}`;
    oidcServer.issueAuthCode({ code, nonce: login.nonce, codeChallenge: login.codeChallenge });
    oidcServer.setNextTokenOverrides({ nonce: 'wrong-nonce' });
    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(401);

    // Untrusted signing key
    login = await initiateLogin();
    code = `code-${randomUUID()}`;
    oidcServer.issueAuthCode({ code, nonce: login.nonce, codeChallenge: login.codeChallenge });
    oidcServer.setNextTokenOverrides({ signWithUntrustedKey: true });
    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(401);

    // Wrong issuer
    login = await initiateLogin();
    code = `code-${randomUUID()}`;
    oidcServer.issueAuthCode({ code, nonce: login.nonce, codeChallenge: login.codeChallenge });
    oidcServer.setNextTokenOverrides({ iss: 'https://rogue-issuer.example.com' });
    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(401);

    // Wrong audience
    login = await initiateLogin();
    code = `code-${randomUUID()}`;
    oidcServer.issueAuthCode({ code, nonce: login.nonce, codeChallenge: login.codeChallenge });
    oidcServer.setNextTokenOverrides({ aud: 'different-client-id' });
    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(401);

    // Expired token
    login = await initiateLogin();
    code = `code-${randomUUID()}`;
    oidcServer.issueAuthCode({ code, nonce: login.nonce, codeChallenge: login.codeChallenge });
    oidcServer.setNextTokenOverrides({ expSecondsOffset: -120 });
    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(401);

    // Invalid authorization code
    login = await initiateLogin();
    oidcServer.setNextTokenOverrides({ rejectCodeExchange: true });
    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=nonexistent&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(401);
  });

  it('supports JWKS signing-key rotation cleanly', async () => {
    await oidcServer.rotateSigningKey('key-rotated-2');
    oidcClientService.resetDiscoveryCache();

    const login = await initiateLogin();
    const code = `code-${randomUUID()}`;
    oidcServer.issueAuthCode({
      code,
      nonce: login.nonce,
      codeChallenge: login.codeChallenge,
      sub: 'sub-rotated-key',
    });

    await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(302);
  });

  it('rejects hardened returnTo edge cases (SEC-08) and enforces CSRF origin + cookie topology (SEC-05)', async () => {
    // Reject backslash and encoded double-slash returnTo bypass attempts
    await request(app.getHttpServer())
      .get('/api/v1/auth/login?returnTo=%2F%5Cevil.example.com')
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/auth/login?returnTo=%2F%252f%2Fevil.example.com')
      .expect(400);

    // Subdomain cookie topology + CSRF origin allowlist enforcement
    const login = await initiateLogin();
    const code = `code-${randomUUID()}`;
    oidcServer.issueAuthCode({
      code,
      nonce: login.nonce,
      codeChallenge: login.codeChallenge,
      sub: 'sub-csrf-origin-check',
    });

    const cbRes = await request(app.getHttpServer())
      .get(`/api/v1/auth/callback?code=${code}&state=${login.state}`)
      .set('Cookie', [login.txCookie])
      .expect(302);

    const setCookies = cbRes.headers['set-cookie'] as unknown as string[];
    const sessionCookieHeader = setCookies.find((c) => c.startsWith('gitpronet_session='));
    const csrfCookieHeader = setCookies.find((c) => c.startsWith('gitpronet_csrf='));
    expect(sessionCookieHeader).toContain('HttpOnly');
    expect(sessionCookieHeader).toContain('SameSite=Lax');
    expect(csrfCookieHeader).not.toContain('HttpOnly');

    const csrfValue = csrfCookieHeader!.split(';')[0]!.split('=')[1]!;
    const sessionPair = sessionCookieHeader!.split(';')[0]!;

    // Unrelated origin must be rejected even with valid CSRF token
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil-unrelated.example.net')
      .set('Cookie', [sessionPair])
      .set('x-csrf-token', csrfValue)
      .expect(403);

    // Allowed origin succeeds
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', 'http://127.0.0.1:3000')
      .set('Cookie', [sessionPair])
      .set('x-csrf-token', csrfValue)
      .expect(200);
  });
});
