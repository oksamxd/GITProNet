import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../authorization/authorization.service';
import { CountryContextService } from '../authorization/country-context.service';
import { LocationScopeService } from '../authorization/location-scope.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { loadApiEnv } from '../config/env.loader';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoTokenService } from './crypto-token.service';

export interface IssuedSessionTokens {
  sessionId: string;
  rawSessionToken: string;
  rawCsrfToken: string;
  expiresAt: Date;
}

export interface ValidatedSessionResult {
  securityContext: RequestSecurityContext;
  csrfTokenHash: string;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoTokenService: CryptoTokenService,
    private readonly authorizationService: AuthorizationService,
    private readonly countryContextService: CountryContextService,
    private readonly locationScopeService: LocationScopeService,
    private readonly auditService: AuditService,
  ) {}

  async createSession(params: {
    personId: string;
    authIdentityId: string;
    activeCountryId: string | null;
    rotatedFromSessionId?: string;
    userAgent?: string;
    ipAddress?: string;
    requestId?: string;
    auditAction?: 'AUTH_SESSION_CREATED' | 'AUTH_SESSION_ROTATED' | 'AUTH_LOGIN_SUCCESS';
    auditReason?: string;
    auditAfterState?: Record<string, unknown>;
  }): Promise<IssuedSessionTokens> {
    const env = loadApiEnv();
    const rawSessionToken = this.cryptoTokenService.generateOpaqueToken(32);
    const rawCsrfToken = this.cryptoTokenService.generateOpaqueToken(24);
    const tokenHash = this.cryptoTokenService.hashToken(rawSessionToken);
    const csrfTokenHash = this.cryptoTokenService.hashToken(rawCsrfToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_SECONDS * 1000);
    const ipHash = this.cryptoTokenService.hashTelemetry(params.ipAddress);

    const session = await this.prisma.runInContext(
      {
        countryId: params.activeCountryId,
        personId: params.personId,
        role: 'SYSTEM_AUTH',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const created = await tx.authSession.create({
          data: {
            personId: params.personId,
            authIdentityId: params.authIdentityId,
            tokenHash,
            csrfTokenHash,
            activeCountryId: params.activeCountryId,
            rotatedFromSessionId: params.rotatedFromSessionId ?? null,
            userAgentHash: this.cryptoTokenService.hashTelemetry(params.userAgent),
            ipHash,
            expiresAt,
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: params.personId,
            action:
              params.auditAction ??
              (params.rotatedFromSessionId ? 'AUTH_SESSION_ROTATED' : 'AUTH_SESSION_CREATED'),
            countryId: params.activeCountryId,
            objectType: 'AuthSession',
            objectId: created.id,
            reason:
              params.auditReason ??
              (params.rotatedFromSessionId
                ? 'Rotated active session token'
                : 'Created session after OIDC authentication'),
            requestId: params.requestId,
            ipHash,
            afterState: params.auditAfterState,
            critical: true,
          },
          tx,
        );

        return created;
      },
    );

    return {
      sessionId: session.id,
      rawSessionToken,
      rawCsrfToken,
      expiresAt,
    };
  }

  async validateSessionAndBuildContext(
    rawSessionToken: string,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<ValidatedSessionResult> {
    if (!rawSessionToken || rawSessionToken.trim().length === 0) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'Authentication session cookie is required',
      });
    }

    const tokenHash = this.cryptoTokenService.hashToken(rawSessionToken);
    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash },
      include: {
        person: true,
        authIdentity: true,
      },
    });

    if (!session) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'Invalid authentication session',
      });
    }

    if (session.revokedAt !== null) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.SESSION_EXPIRED,
        message: 'Session has been revoked',
      });
    }

    if (session.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.SESSION_EXPIRED,
        message: 'Session has expired',
      });
    }

    if (session.authIdentity.revokedAt !== null) {
      await this.revokeSession(session.id, 'IDENTITY_REVOKED', meta);
      throw new UnauthorizedException({
        errorCode: ErrorCode.IDENTITY_REVOKED,
        message: 'Associated identity has been revoked',
      });
    }

    const authorizedCountries = await this.countryContextService.getAuthorizedCountries(
      session.personId,
    );

    // Ensure session's activeCountryId is still authorized (prompt revocation consistency)
    let activeCountry = session.activeCountryId
      ? (authorizedCountries.find((c) => c.id === session.activeCountryId) ?? null)
      : null;

    if (session.activeCountryId && !activeCountry) {
      await this.prisma.authSession.update({
        where: { id: session.id },
        data: { activeCountryId: null },
      });
    } else if (!session.activeCountryId && authorizedCountries.length === 1) {
      activeCountry = authorizedCountries[0]!;
      await this.prisma.authSession.update({
        where: { id: session.id },
        data: { activeCountryId: activeCountry.id },
      });
    }

    const activeCountryId = activeCountry?.id ?? null;

    const authz = await this.authorizationService.evaluatePersonAuthorization(
      session.personId,
      activeCountryId,
    );
    const locationScope = await this.locationScopeService.resolveEffectiveLocationScope(
      session.personId,
      activeCountryId,
      authz.roleCodes,
    );

    await this.prisma.authSession.update({
      where: { id: session.id },
      data: { lastActiveAt: new Date() },
    });

    const onboardingPending = authorizedCountries.length === 0 && authz.roleCodes.length === 0;

    return {
      csrfTokenHash: session.csrfTokenHash,
      securityContext: {
        personId: session.personId,
        authIdentityId: session.authIdentityId,
        issuer: session.authIdentity.issuer,
        authSessionId: session.id,
        legalName: session.person.legalName,
        preferredName: session.person.preferredName,
        onboardingPending,
        countryId: activeCountryId,
        activeCountry,
        authorizedCountries,
        effectiveRoles: authz.effectiveRoles,
        roleCodes: authz.roleCodes,
        permissions: authz.permissions,
        localityScopeIds: locationScope.locationIds,
        allowSensitiveInclusion: authz.allowSensitiveInclusion,
        sessionExpiresAt: session.expiresAt,
      },
    };
  }

  async rotateSession(
    currentSessionId: string,
    meta?: { userAgent?: string; ipAddress?: string; requestId?: string },
  ): Promise<IssuedSessionTokens> {
    const env = loadApiEnv();
    const rawSessionToken = this.cryptoTokenService.generateOpaqueToken(32);
    const rawCsrfToken = this.cryptoTokenService.generateOpaqueToken(24);
    const tokenHash = this.cryptoTokenService.hashToken(rawSessionToken);
    const csrfTokenHash = this.cryptoTokenService.hashToken(rawCsrfToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_SECONDS * 1000);
    const ipHash = this.cryptoTokenService.hashTelemetry(meta?.ipAddress);

    const current = await this.prisma.authSession.findUniqueOrThrow({
      where: { id: currentSessionId },
    });

    if (current.revokedAt !== null || current.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.SESSION_EXPIRED,
        message: 'Cannot rotate an expired or revoked session',
      });
    }

    const rotated = await this.prisma.runInContext(
      {
        countryId: current.activeCountryId,
        personId: current.personId,
        role: 'SYSTEM_AUTH',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const revoked = await tx.authSession.updateMany({
          where: { id: current.id, revokedAt: null },
          data: {
            revokedAt: new Date(),
            revocationReason: 'ROTATED',
          },
        });
        if (revoked.count !== 1) {
          throw new UnauthorizedException({
            errorCode: ErrorCode.SESSION_EXPIRED,
            message: 'Cannot rotate an already revoked session',
          });
        }

        const created = await tx.authSession.create({
          data: {
            personId: current.personId,
            authIdentityId: current.authIdentityId,
            tokenHash,
            csrfTokenHash,
            activeCountryId: current.activeCountryId,
            rotatedFromSessionId: current.id,
            userAgentHash: this.cryptoTokenService.hashTelemetry(meta?.userAgent),
            ipHash,
            expiresAt,
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: current.personId,
            action: 'AUTH_SESSION_ROTATED',
            countryId: current.activeCountryId,
            objectType: 'AuthSession',
            objectId: created.id,
            reason: 'Rotated active session token',
            requestId: meta?.requestId,
            ipHash,
            beforeState: { revokedSessionId: current.id },
            critical: true,
          },
          tx,
        );

        return created;
      },
    );

    return {
      sessionId: rotated.id,
      rawSessionToken,
      rawCsrfToken,
      expiresAt,
    };
  }

  async revokeSession(
    sessionId: string,
    reason: string,
    meta?: {
      requestId?: string;
      ipHash?: string;
      auditAction?: 'AUTH_SESSION_REVOKED' | 'AUTH_LOGOUT';
      actorRole?: string;
    },
  ): Promise<void> {
    const target = await this.prisma.authSession.findUnique({
      where: { id: sessionId },
      select: { personId: true, activeCountryId: true, revokedAt: true },
    });
    if (!target || target.revokedAt !== null) {
      return;
    }

    await this.prisma.runInContext(
      {
        countryId: target.activeCountryId,
        personId: target.personId,
        role: 'SYSTEM_AUTH',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const updated = await tx.authSession.updateMany({
          where: { id: sessionId, revokedAt: null },
          data: {
            revokedAt: new Date(),
            revocationReason: reason,
          },
        });

        if (updated.count > 0) {
          await this.auditService.recordEvent(
            {
              actorPersonId: target.personId,
              actorRole: meta?.actorRole ?? null,
              action: meta?.auditAction ?? 'AUTH_SESSION_REVOKED',
              countryId: target.activeCountryId,
              objectType: 'AuthSession',
              objectId: sessionId,
              reason,
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              critical: true,
            },
            tx,
          );
        }
      },
    );
  }

  async revokeAllPersonSessions(personId: string, reason: string): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { personId, revokedAt: null },
      data: {
        revokedAt: new Date(),
        revocationReason: reason,
      },
    });
  }
}
