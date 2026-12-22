import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type * as OpenIdClient from 'openid-client';
import { ErrorCode, StructuredLogger, safeErrorMessage } from '@gitpronet/shared';
import { loadApiEnv } from '../config/env.loader';
import { type VerifiedOidcIdentityClaims } from '../identity/identity-resolution.service';

type OpenIdClientModule = typeof OpenIdClient;

const CONFIG_CACHE_TTL_MS = 10 * 60 * 1000;

@Injectable()
export class OidcClientService {
  private readonly logger = new StructuredLogger('gitpronet-api');
  private modulePromise: Promise<OpenIdClientModule> | null = null;
  private cachedConfig: {
    cacheKey: string;
    config: OpenIdClient.Configuration;
    expiresAt: number;
  } | null = null;

  private loadOidcModule(): Promise<OpenIdClientModule> {
    if (!this.modulePromise) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.modulePromise = Promise.resolve(require('openid-client') as OpenIdClientModule);
    }
    return this.modulePromise;
  }

  resetDiscoveryCache(): void {
    this.cachedConfig = null;
  }

  isConfigured(): boolean {
    const env = loadApiEnv();
    return Boolean(env.OIDC_ISSUER_URL && env.OIDC_CLIENT_ID && env.OIDC_REDIRECT_URI);
  }

  async getDiscoveryConfiguration(): Promise<OpenIdClient.Configuration> {
    const env = loadApiEnv();
    if (!env.OIDC_ISSUER_URL || !env.OIDC_CLIENT_ID || !env.OIDC_REDIRECT_URI) {
      throw new ServiceUnavailableException({
        errorCode: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'OIDC identity provider is not configured',
      });
    }

    const issuerUrl = new URL(env.OIDC_ISSUER_URL);
    if (
      issuerUrl.protocol === 'http:' &&
      (!env.OIDC_ALLOW_INSECURE_HTTP || env.NODE_ENV === 'production')
    ) {
      throw new ServiceUnavailableException({
        errorCode: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'Insecure HTTP OIDC issuer is not permitted in this environment',
      });
    }

    const cacheKey = `${env.OIDC_ISSUER_URL}|${env.OIDC_CLIENT_ID}|${env.OIDC_REDIRECT_URI}`;
    if (
      this.cachedConfig &&
      this.cachedConfig.cacheKey === cacheKey &&
      this.cachedConfig.expiresAt > Date.now()
    ) {
      return this.cachedConfig.config;
    }

    const client = await this.loadOidcModule();
    const clientAuth = env.OIDC_CLIENT_SECRET
      ? client.ClientSecretPost(env.OIDC_CLIENT_SECRET)
      : client.None();

    const executeModifiers: Array<(config: OpenIdClient.Configuration) => void> = [
      client.enableNonRepudiationChecks,
    ];
    if (env.OIDC_ALLOW_INSECURE_HTTP && env.NODE_ENV !== 'production') {
      executeModifiers.push(client.allowInsecureRequests);
    }
    const discoveryOptions: OpenIdClient.DiscoveryRequestOptions = {
      execute: executeModifiers,
    };

    let config: OpenIdClient.Configuration;
    try {
      config = await client.discovery(
        issuerUrl,
        env.OIDC_CLIENT_ID,
        {
          redirect_uris: [env.OIDC_REDIRECT_URI],
          response_types: ['code'],
        },
        clientAuth,
        discoveryOptions,
      );
    } catch (error) {
      const cause = (error as { cause?: { code?: string; message?: string } }).cause;
      this.logger.error('OIDC discovery request failed', {
        issuerHost: issuerUrl.host,
        issuerProtocol: issuerUrl.protocol,
        errorMessage: error instanceof Error ? error.message : String(error),
        causeCode: cause?.code,
        causeMessage: cause?.message,
      });
      throw new ServiceUnavailableException({
        errorCode: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'OIDC identity provider discovery failed',
      });
    }

    const discoveredIssuer = config.serverMetadata().issuer;
    const expectedNormalized = env.OIDC_ISSUER_URL.replace(/\/+$/, '');
    const discoveredNormalized = discoveredIssuer.replace(/\/+$/, '');
    if (expectedNormalized !== discoveredNormalized) {
      throw new ServiceUnavailableException({
        errorCode: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'OIDC discovery issuer metadata mismatch',
      });
    }

    this.cachedConfig = {
      cacheKey,
      config,
      expiresAt: Date.now() + CONFIG_CACHE_TTL_MS,
    };

    return config;
  }

  async createAuthorizationRequest(): Promise<{
    authorizationUrl: string;
    state: string;
    nonce: string;
    codeVerifier: string;
    issuer: string;
    redirectUri: string;
  }> {
    const env = loadApiEnv();
    const client = await this.loadOidcModule();
    const config = await this.getDiscoveryConfiguration();

    const state = client.randomState();
    const nonce = client.randomNonce();
    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);

    const params: Record<string, string> = {
      redirect_uri: env.OIDC_REDIRECT_URI!,
      scope: env.OIDC_SCOPES,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      nonce,
    };
    if (env.OIDC_AUDIENCE) {
      params.audience = env.OIDC_AUDIENCE;
    }

    const authorizationUrl = client.buildAuthorizationUrl(config, params);

    return {
      authorizationUrl: authorizationUrl.href,
      state,
      nonce,
      codeVerifier,
      issuer: config.serverMetadata().issuer,
      redirectUri: env.OIDC_REDIRECT_URI!,
    };
  }

  async exchangeCodeAndVerify(params: {
    callbackUrl: URL;
    expectedState: string;
    expectedNonce: string;
    pkceCodeVerifier: string;
  }): Promise<VerifiedOidcIdentityClaims> {
    const env = loadApiEnv();
    const client = await this.loadOidcModule();
    const config = await this.getDiscoveryConfiguration();

    let tokenResponse: Awaited<ReturnType<OpenIdClientModule['authorizationCodeGrant']>>;
    try {
      tokenResponse = await client.authorizationCodeGrant(config, params.callbackUrl, {
        pkceCodeVerifier: params.pkceCodeVerifier,
        expectedNonce: params.expectedNonce,
        expectedState: params.expectedState,
        idTokenExpected: true,
      });
    } catch (error) {
      this.logger.warn(
        'OIDC authorization code grant or ID token validation failed',
        { error: safeErrorMessage(error) },
        'OidcClientService',
      );
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'OIDC authorization code exchange or ID token verification failed',
      });
    }

    const claims = tokenResponse.claims();
    if (!claims) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'OIDC response did not include verified ID token claims',
      });
    }

    const expectedIssuer = config.serverMetadata().issuer;
    if (claims.iss !== expectedIssuer) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'OIDC ID token issuer mismatch',
      });
    }

    // Validate audience strictly if OIDC_AUDIENCE is configured (oauth4webapi already verifies client_id)
    if (env.OIDC_AUDIENCE) {
      const audList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!audList.includes(env.OIDC_AUDIENCE)) {
        throw new UnauthorizedException({
          errorCode: ErrorCode.UNAUTHORIZED,
          message: 'OIDC ID token audience mismatch',
        });
      }
    }

    // Validate iat & exp explicitly
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'OIDC ID token is expired',
      });
    }
    if (typeof claims.iat !== 'number' || claims.iat > nowSec + 60) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'OIDC ID token issued-at (iat) claim is missing or invalid',
      });
    }

    if (typeof claims.sub !== 'string' || claims.sub.trim().length === 0) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'OIDC ID token missing subject (sub) claim',
      });
    }

    return {
      issuer: claims.iss,
      subject: claims.sub,
      email: typeof claims.email === 'string' ? claims.email : undefined,
      emailVerified: typeof claims.email_verified === 'boolean' ? claims.email_verified : false,
      phoneNumber: typeof claims.phone_number === 'string' ? claims.phone_number : undefined,
      phoneNumberVerified:
        typeof claims.phone_number_verified === 'boolean' ? claims.phone_number_verified : false,
      name: typeof claims.name === 'string' ? claims.name : undefined,
      givenName: typeof claims.given_name === 'string' ? claims.given_name : undefined,
      familyName: typeof claims.family_name === 'string' ? claims.family_name : undefined,
    };
  }

  async getEndSessionUrl(postLogoutRedirectUri: string): Promise<string | null> {
    if (!this.isConfigured()) {
      return null;
    }
    try {
      const client = await this.loadOidcModule();
      const config = await this.getDiscoveryConfiguration();
      if (!config.serverMetadata().end_session_endpoint) {
        return null;
      }
      return client.buildEndSessionUrl(config, {
        post_logout_redirect_uri: postLogoutRedirectUri,
      }).href;
    } catch {
      return null;
    }
  }
}
