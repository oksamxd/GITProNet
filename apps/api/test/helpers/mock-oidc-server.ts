import * as http from 'http';
import { type AddressInfo } from 'net';

type JoseModule = typeof import('jose');

export interface MockOidcNextTokenOverrides {
  iss?: string;
  aud?: string;
  sub?: string;
  nonce?: string;
  expSecondsOffset?: number;
  omitIat?: boolean;
  email?: string;
  emailVerified?: boolean;
  signWithUntrustedKey?: boolean;
  rejectCodeExchange?: boolean;
}

export class MockOidcTestServer {
  private server: http.Server | null = null;
  private baseUrl = '';
  private currentKid = 'key-1';
  private activeKeyPair!: { publicKey: CryptoKey; privateKey: CryptoKey };
  private allPublicJwks: Array<Record<string, unknown>> = [];
  private authCodes = new Map<string, { nonce?: string; codeChallenge?: string; sub: string }>();
  private nextOverrides: MockOidcNextTokenOverrides = {};
  private josePromise: Promise<JoseModule> | null = null;

  private loadJose(): Promise<JoseModule> {
    if (!this.josePromise) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.josePromise = Promise.resolve(require('jose') as JoseModule);
    }
    return this.josePromise;
  }

  async start(): Promise<string> {
    const jose = await this.loadJose();
    await this.generateAndActivateKey('key-1', jose);

    this.server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });

    await new Promise<void>((resolve) => {
      this.server!.listen(0, '127.0.0.1', () => resolve());
    });

    const address = this.server.address() as AddressInfo;
    this.baseUrl = `http://127.0.0.1:${address.port}`;
    return this.baseUrl;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve, reject) => {
      this.server!.close((err) => (err ? reject(err) : resolve()));
    });
    this.server = null;
  }

  setNextTokenOverrides(overrides: MockOidcNextTokenOverrides): void {
    this.nextOverrides = overrides;
  }

  async rotateSigningKey(newKid = 'key-2'): Promise<void> {
    const jose = await this.loadJose();
    await this.generateAndActivateKey(newKid, jose);
  }

  issueAuthCode(params: {
    code: string;
    nonce?: string;
    codeChallenge?: string;
    sub?: string;
  }): void {
    this.authCodes.set(params.code, {
      nonce: params.nonce,
      codeChallenge: params.codeChallenge,
      sub: params.sub ?? 'oidc-user-1',
    });
  }

  private async generateAndActivateKey(kid: string, jose: JoseModule): Promise<void> {
    const pair = await jose.generateKeyPair('RS256');
    const jwk = await jose.exportJWK(pair.publicKey);
    jwk.kid = kid;
    jwk.alg = 'RS256';
    jwk.use = 'sig';
    this.currentKid = kid;
    this.activeKeyPair = pair as unknown as { publicKey: CryptoKey; privateKey: CryptoKey };
    this.allPublicJwks.push(jwk as Record<string, unknown>);
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const reqUrl = new URL(req.url ?? '/', this.baseUrl);

    if (reqUrl.pathname === '/.well-known/openid-configuration') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          issuer: this.baseUrl,
          authorization_endpoint: `${this.baseUrl}/authorize`,
          token_endpoint: `${this.baseUrl}/token`,
          jwks_uri: `${this.baseUrl}/jwks`,
          end_session_endpoint: `${this.baseUrl}/logout`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          code_challenge_methods_supported: ['S256'],
        }),
      );
      return;
    }

    if (reqUrl.pathname === '/jwks') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: this.allPublicJwks }));
      return;
    }

    if (reqUrl.pathname === '/token' && req.method === 'POST') {
      const bodyText = await new Promise<string>((resolve) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      });

      const form = new URLSearchParams(bodyText);
      const code = form.get('code') ?? '';
      const codeVerifier = form.get('code_verifier') ?? '';
      const clientId = form.get('client_id') ?? 'test-client';

      const overrides = this.nextOverrides;
      this.nextOverrides = {};

      if (overrides.rejectCodeExchange || !this.authCodes.has(code)) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid code' }));
        return;
      }

      const codeRecord = this.authCodes.get(code)!;
      this.authCodes.delete(code);

      // Verify PKCE S256 if stored
      if (codeRecord.codeChallenge) {
        const { createHash } = await import('crypto');
        const computed = createHash('sha256').update(codeVerifier).digest('base64url');
        if (computed !== codeRecord.codeChallenge) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'PKCE mismatch' }));
          return;
        }
      }

      const jose = await this.loadJose();
      let signingKey = this.activeKeyPair.privateKey;
      let kid = this.currentKid;
      if (overrides.signWithUntrustedKey) {
        const rogue = await jose.generateKeyPair('RS256');
        signingKey = rogue.privateKey as unknown as CryptoKey;
        kid = 'rogue-kid';
      }

      const now = Math.floor(Date.now() / 1000);
      const jwtBuilder = new jose.SignJWT({
        nonce: overrides.nonce ?? codeRecord.nonce,
        email: overrides.email ?? 'member@gitpronet.local',
        email_verified: overrides.emailVerified ?? true,
        name: 'Mock OIDC User',
      })
        .setProtectedHeader({ alg: 'RS256', kid })
        .setIssuer(overrides.iss ?? this.baseUrl)
        .setSubject(overrides.sub ?? codeRecord.sub)
        .setAudience(overrides.aud ?? clientId)
        .setExpirationTime(now + (overrides.expSecondsOffset ?? 300));

      if (!overrides.omitIat) {
        jwtBuilder.setIssuedAt(now);
      }

      const idToken = await jwtBuilder.sign(signingKey);

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          access_token: 'mock-access-token',
          token_type: 'Bearer',
          expires_in: 300,
          id_token: idToken,
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end();
  }
}
