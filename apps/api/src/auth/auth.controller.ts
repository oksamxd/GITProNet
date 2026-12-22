import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiPropertyOptional,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import { type Response } from 'express';
import {
  type AuthenticatedUserResponse,
  type LogoutResponse,
  type SwitchCountryResponse,
} from '@gitpronet/types';
import { ErrorCode, safeErrorMessage } from '@gitpronet/shared';
import {
  oidcLoginQuerySchema,
  sanitizeInternalReturnPath,
  switchCountrySchema,
} from '@gitpronet/validation';
import { AuditService } from '../audit/audit.service';
import { CountryContextService } from '../authorization/country-context.service';
import { AuthenticatedSelfService, Public } from '../authorization/decorators/auth.decorators';
import { loadApiEnv } from '../config/env.loader';
import { IdentityResolutionService } from '../identity/identity-resolution.service';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoTokenService } from './crypto-token.service';
import { type SessionRequest } from './guards/auth-session.guard';
import { OidcClientService } from './oidc-client.service';
import { SessionService } from './session.service';

const OIDC_TX_COOKIE_NAME = 'gitpronet_oidc_tx';
const CSRF_COOKIE_NAME = 'gitpronet_csrf';
const OIDC_TX_TTL_MS = 5 * 60 * 1000;

export class SwitchCountryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  countryId?: string;

  @ApiPropertyOptional({ example: 'IN' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  countryCode?: string;
}

@ApiTags('Authentication')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly oidcClientService: OidcClientService,
    private readonly cryptoTokenService: CryptoTokenService,
    private readonly identityResolutionService: IdentityResolutionService,
    private readonly countryContextService: CountryContextService,
    private readonly sessionService: SessionService,
    private readonly auditService: AuditService,
  ) {}

  @Get('login')
  @Public()
  @Throttle({ auth: { ttl: 60_000, limit: 20 } })
  @ApiOperation({ summary: 'Initiate OIDC Authorization Code Flow with PKCE' })
  @ApiResponse({ status: 302, description: 'Redirects to configured OIDC identity provider' })
  async login(
    @Query('returnTo') rawReturnTo: string | undefined,
    @Req() req: SessionRequest,
    @Res() res: Response,
  ): Promise<void> {
    const queryParse = oidcLoginQuerySchema.safeParse({
      returnTo: rawReturnTo,
    });
    if (!queryParse.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid returnTo query parameter',
      });
    }

    const env = loadApiEnv();
    const authRequest = await this.oidcClientService.createAuthorizationRequest();
    const browserBindingToken = this.cryptoTokenService.generateOpaqueToken(32);

    await this.prisma.oidcAuthTransaction.create({
      data: {
        stateHash: this.cryptoTokenService.hashToken(authRequest.state),
        nonceHash: this.cryptoTokenService.hashToken(authRequest.nonce),
        codeVerifierEncrypted: this.cryptoTokenService.encryptSecret(
          JSON.stringify({
            codeVerifier: authRequest.codeVerifier,
            nonce: authRequest.nonce,
          }),
        ),
        browserBindingHash: this.cryptoTokenService.hashToken(browserBindingToken),
        issuer: authRequest.issuer,
        redirectUri: authRequest.redirectUri,
        returnTo: queryParse.data.returnTo ?? '/',
        expiresAt: new Date(Date.now() + OIDC_TX_TTL_MS),
      },
    });

    res.cookie(OIDC_TX_COOKIE_NAME, browserBindingToken, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: OIDC_TX_TTL_MS,
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });

    await this.auditService.recordEvent({
      action: 'AUTH_OIDC_LOGIN_INITIATED',
      objectType: 'OidcAuthTransaction',
      objectId: this.cryptoTokenService.hashToken(authRequest.state).slice(0, 32),
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip),
    });

    res.redirect(HttpStatus.FOUND, authRequest.authorizationUrl);
  }

  @Get('callback')
  @Public()
  @Throttle({ auth: { ttl: 60_000, limit: 20 } })
  @ApiOperation({ summary: 'Handle OIDC callback, verify tokens, and issue session cookie' })
  @ApiResponse({ status: 302, description: 'Redirects authenticated user to frontend application' })
  @ApiResponse({ status: 401, description: 'Invalid OIDC state, token, or revoked identity' })
  async callback(@Req() req: SessionRequest, @Res() res: Response): Promise<void> {
    const env = loadApiEnv();
    const ipHash = this.cryptoTokenService.hashTelemetry(req.ip);
    const clearTxCookie = () => {
      res.clearCookie(OIDC_TX_COOKIE_NAME, {
        path: '/api/v1/auth',
        ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
      });
    };

    const providerError = typeof req.query?.error === 'string' ? req.query.error : undefined;
    if (providerError) {
      clearTxCookie();
      await this.auditService.recordEvent({
        action: 'AUTH_OIDC_PROVIDER_ERROR',
        objectType: 'OidcAuthTransaction',
        objectId: 'callback',
        reason: providerError,
        requestId: req.requestId,
        ipHash,
      });
      res.redirect(
        HttpStatus.FOUND,
        `${env.FRONTEND_URL}/login?error=${encodeURIComponent(providerError)}`,
      );
      return;
    }

    const stateParam = typeof req.query?.state === 'string' ? req.query.state : '';
    const codeParam = typeof req.query?.code === 'string' ? req.query.code : '';
    const bindingCookie =
      typeof req.cookies?.[OIDC_TX_COOKIE_NAME] === 'string'
        ? req.cookies[OIDC_TX_COOKIE_NAME]
        : '';

    if (!stateParam || !codeParam || !bindingCookie) {
      clearTxCookie();
      await this.auditService.recordEvent({
        action: 'AUTH_LOGIN_FAILED',
        objectType: 'OidcAuthTransaction',
        objectId: 'missing-params',
        reason: 'Missing state, code, or OIDC transaction binding cookie',
        requestId: req.requestId,
        ipHash,
      });
      throw new UnauthorizedException({
        errorCode: ErrorCode.INVALID_OIDC_STATE,
        message: 'Invalid or missing OIDC callback parameters',
      });
    }

    const stateHash = this.cryptoTokenService.hashToken(stateParam);
    const bindingHash = this.cryptoTokenService.hashToken(bindingCookie);
    const now = new Date();

    // Atomic single-use transaction consumption prevents replay or race attacks
    const claimed = await this.prisma.oidcAuthTransaction.updateMany({
      where: {
        stateHash,
        browserBindingHash: bindingHash,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        consumedAt: now,
      },
    });

    if (claimed.count !== 1) {
      clearTxCookie();
      await this.auditService.recordEvent({
        action: 'AUTH_LOGIN_FAILED',
        objectType: 'OidcAuthTransaction',
        objectId: stateHash.slice(0, 32),
        reason: 'OIDC transaction missing, expired, mismatched, or already consumed (replay)',
        requestId: req.requestId,
        ipHash,
      });
      throw new UnauthorizedException({
        errorCode: ErrorCode.INVALID_OIDC_STATE,
        message: 'OIDC state is invalid, expired, or already used',
      });
    }

    const txRecord = await this.prisma.oidcAuthTransaction.findUniqueOrThrow({
      where: { stateHash },
    });

    // Reconstruct expected nonce and PKCE verifier cleanly
    // Note: nonceHash is stored for auditability; openid-client v6 verifies expectedNonce if passed,
    // wait: since nonce is verified inside ID token claims against expectedNonce, store nonce or
    // recover it? Let's encrypt nonce too or store nonce encrypted! Look below - wait!
    // Check: txRecord currently has nonceHash, NOT raw nonce!
    // Let's fix that cleanly: encrypt nonce alongside codeVerifier inside codeVerifierEncrypted JSON!
    let codeVerifier: string;
    let expectedNonce: string;
    try {
      const decrypted = this.cryptoTokenService.decryptSecret(txRecord.codeVerifierEncrypted);
      const parsed = JSON.parse(decrypted) as { codeVerifier: string; nonce: string };
      codeVerifier = parsed.codeVerifier;
      expectedNonce = parsed.nonce;
    } catch (error) {
      clearTxCookie();
      throw new UnauthorizedException({
        errorCode: ErrorCode.INVALID_OIDC_STATE,
        message: `Invalid OIDC transaction payload: ${safeErrorMessage(error)}`,
      });
    }

    const callbackUrl = new URL(txRecord.redirectUri);
    const queryIdx = req.originalUrl.indexOf('?');
    if (queryIdx !== -1) {
      callbackUrl.search = req.originalUrl.slice(queryIdx);
    }

    let verifiedClaims;
    try {
      verifiedClaims = await this.oidcClientService.exchangeCodeAndVerify({
        callbackUrl,
        expectedState: stateParam,
        expectedNonce,
        pkceCodeVerifier: codeVerifier,
      });
    } catch (error) {
      clearTxCookie();
      await this.auditService.recordEvent({
        action: 'AUTH_LOGIN_FAILED',
        objectType: 'OidcAuthTransaction',
        objectId: txRecord.id,
        reason: safeErrorMessage(error),
        requestId: req.requestId,
        ipHash,
      });
      throw error;
    }

    const identity = await this.identityResolutionService.resolveFromOidcClaims(verifiedClaims, {
      requestId: req.requestId,
      ipHash: ipHash ?? undefined,
    });

    const authorizedCountries = await this.countryContextService.getAuthorizedCountries(
      identity.person.id,
    );
    const defaultCountryId = authorizedCountries.length === 1 ? authorizedCountries[0]!.id : null;

    const sessionTokens = await this.sessionService.createSession({
      personId: identity.person.id,
      authIdentityId: identity.authIdentity.id,
      activeCountryId: defaultCountryId,
      userAgent: req.header('user-agent'),
      ipAddress: req.ip,
      requestId: req.requestId,
      auditAction: 'AUTH_LOGIN_SUCCESS',
      auditReason: 'Authenticated via OIDC Authorization Code + PKCE',
      auditAfterState: {
        issuer: verifiedClaims.issuer,
        isNewPerson: identity.isNewPerson,
        linkedViaVerifiedContact: identity.linkedViaVerifiedContact,
      },
    });

    clearTxCookie();
    this.setSessionCookies(res, sessionTokens.rawSessionToken, sessionTokens.rawCsrfToken);

    const targetPath = sanitizeInternalReturnPath(txRecord.returnTo, '/');
    res.redirect(HttpStatus.FOUND, `${env.FRONTEND_URL}${targetPath}`);
  }

  @Get('me')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Get authenticated user security context' })
  @ApiResponse({ status: 200, description: 'Returns trusted server-derived security context' })
  getMe(@Req() req: SessionRequest): AuthenticatedUserResponse {
    const ctx = req.securityContext!;
    return {
      authenticated: true,
      personId: ctx.personId,
      authIdentityId: ctx.authIdentityId,
      issuer: ctx.issuer,
      legalName: ctx.legalName,
      preferredName: ctx.preferredName,
      onboardingPending: ctx.onboardingPending,
      activeCountry: ctx.activeCountry,
      authorizedCountries: ctx.authorizedCountries,
      effectiveRoles: ctx.effectiveRoles,
      permissions: ctx.permissions,
      localityScopeIds: ctx.localityScopeIds,
      allowSensitiveInclusion: ctx.allowSensitiveInclusion,
      sessionExpiresAt: ctx.sessionExpiresAt.toISOString(),
    };
  }

  @Post('switch-country')
  @HttpCode(HttpStatus.OK)
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Switch active country context for current session' })
  async switchCountry(
    @Body() dto: SwitchCountryDto,
    @Req() req: SessionRequest,
  ): Promise<SwitchCountryResponse> {
    const parsed = switchCountrySchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Either countryId or countryCode is required',
      });
    }

    return this.countryContextService.switchCountry(req.securityContext!, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Post('rotate-session')
  @HttpCode(HttpStatus.OK)
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Rotate the active opaque session and CSRF tokens' })
  async rotateSession(
    @Req() req: SessionRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ rotated: boolean; sessionExpiresAt: string }> {
    const ctx = req.securityContext!;
    const rotated = await this.sessionService.rotateSession(ctx.authSessionId, {
      userAgent: req.header('user-agent'),
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    this.setSessionCookies(res, rotated.rawSessionToken, rotated.rawCsrfToken);
    return {
      rotated: true,
      sessionExpiresAt: rotated.expiresAt.toISOString(),
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Revoke server-side session and clear authentication cookies' })
  async logout(
    @Req() req: SessionRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LogoutResponse> {
    const env = loadApiEnv();
    const ctx = req.securityContext!;
    const ipHash = this.cryptoTokenService.hashTelemetry(req.ip);

    await this.sessionService.revokeSession(ctx.authSessionId, 'USER_LOGOUT', {
      requestId: req.requestId,
      ipHash: ipHash ?? undefined,
      auditAction: 'AUTH_LOGOUT',
      actorRole: ctx.roleCodes[0] ?? 'AUTHENTICATED_USER',
    });

    res.clearCookie(env.COOKIE_NAME, {
      path: env.COOKIE_PATH,
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
    res.clearCookie(CSRF_COOKIE_NAME, {
      path: env.COOKIE_PATH,
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });

    const endSessionUrl = await this.oidcClientService.getEndSessionUrl(
      `${env.FRONTEND_URL}/login`,
    );

    return {
      loggedOut: true,
      endSessionUrl,
    };
  }

  private setSessionCookies(res: Response, rawSessionToken: string, rawCsrfToken: string): void {
    const env = loadApiEnv();
    const maxAge = env.SESSION_TTL_SECONDS * 1000;

    res.cookie(env.COOKIE_NAME, rawSessionToken, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      path: env.COOKIE_PATH,
      maxAge,
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });

    res.cookie(CSRF_COOKIE_NAME, rawCsrfToken, {
      httpOnly: false,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      path: env.COOKIE_PATH,
      maxAge,
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
  }
}
