import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CountryStatus,
  RegistrationStatus,
  RoleAssignmentStatus,
  SystemRoleCode,
} from '@prisma/client';
import {
  type CountryContextSummary,
  type SwitchCountryResponse,
  type UserRole,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizationService } from './authorization.service';
import { LocationScopeService } from './location-scope.service';

@Injectable()
export class CountryContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorizationService: AuthorizationService,
    private readonly locationScopeService: LocationScopeService,
    private readonly auditService: AuditService,
  ) {}

  async getAuthorizedCountries(personId: string): Promise<CountryContextSummary[]> {
    const now = new Date();

    const [roleAssignments, memberships, sponsorProfiles] = await Promise.all([
      this.prisma.roleAssignment.findMany({
        where: {
          personId,
          status: RoleAssignmentStatus.ACTIVE,
          startDate: { lte: now },
          OR: [{ endDate: null }, { endDate: { gt: now } }],
        },
        include: { country: true },
      }),
      // Query RLS-protected `memberships` strictly under person-scoped discovery context
      // (`rls_memberships_self_person_select`), never outside runInContext.
      this.prisma.runForPersonCountryDiscovery(personId, (tx) =>
        tx.membership.findMany({
          where: {
            personId,
            registrationStatus: {
              notIn: [RegistrationStatus.CLOSED, RegistrationStatus.SUSPENDED],
            },
          },
          include: { country: true },
        }),
      ),
      this.prisma.sponsorProfile.findMany({
        where: {
          personId,
          status: 'ACTIVE',
        },
        include: { country: true },
      }),
    ]);

    const hasGlobalAdmin = roleAssignments.some(
      (ra) => ra.roleCode === SystemRoleCode.GLOBAL_ADMIN && ra.countryId === null,
    );

    const countryMap = new Map<string, CountryContextSummary>();

    const ensureCountry = (country: {
      id: string;
      code: string;
      name: string;
      currencyCode: string;
    }) => {
      let entry = countryMap.get(country.id);
      if (!entry) {
        entry = {
          id: country.id,
          code: country.code,
          name: country.name,
          currencyCode: country.currencyCode,
          roles: [],
        };
        countryMap.set(country.id, entry);
      }
      return entry;
    };

    if (hasGlobalAdmin) {
      const activeCountries = await this.prisma.country.findMany({
        where: { status: CountryStatus.ACTIVE },
        orderBy: { code: 'asc' },
      });
      for (const country of activeCountries) {
        const entry = ensureCountry(country);
        entry.roles.push('GLOBAL_ADMIN' as UserRole);
      }
    }

    for (const ra of roleAssignments) {
      if (ra.country && ra.country.status === CountryStatus.ACTIVE) {
        const entry = ensureCountry(ra.country);
        const role = ra.roleCode as unknown as UserRole;
        if (!entry.roles.includes(role)) {
          entry.roles.push(role);
        }
      }
    }

    for (const m of memberships) {
      if (m.country.status === CountryStatus.ACTIVE) {
        ensureCountry(m.country);
      }
    }

    for (const sp of sponsorProfiles) {
      if (sp.country.status === CountryStatus.ACTIVE) {
        ensureCountry(sp.country);
      }
    }

    return Array.from(countryMap.values()).sort((a, b) => a.code.localeCompare(b.code));
  }

  async resolveCountryByInput(input: { countryId?: string; countryCode?: string }): Promise<{
    id: string;
    code: string;
    name: string;
    currencyCode: string;
    status: CountryStatus;
  }> {
    const country = await this.prisma.country.findFirst({
      where: input.countryId ? { id: input.countryId } : { code: input.countryCode?.toUpperCase() },
    });

    if (!country || country.status !== CountryStatus.ACTIVE) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Target country was not found or is not active',
      });
    }

    return country;
  }

  async switchCountry(
    ctx: RequestSecurityContext,
    input: { countryId?: string; countryCode?: string },
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<SwitchCountryResponse> {
    const targetCountry = await this.resolveCountryByInput(input);
    const authorizedCountries = await this.getAuthorizedCountries(ctx.personId);
    const match = authorizedCountries.find((c) => c.id === targetCountry.id);

    if (!match) {
      await this.auditService.recordEvent({
        actorPersonId: ctx.personId,
        actorRole: ctx.roleCodes[0] ?? 'AUTHENTICATED_USER',
        action: 'AUTH_COUNTRY_SWITCH_DENIED',
        countryId: ctx.countryId,
        objectType: 'Country',
        objectId: targetCountry.id,
        reason: `Unauthorized attempt to switch into country ${targetCountry.code}`,
        requestId: meta?.requestId,
        ipHash: meta?.ipHash,
      });

      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: `You are not authorized to access country ${targetCountry.code}`,
      });
    }

    const authz = await this.authorizationService.evaluatePersonAuthorization(
      ctx.personId,
      targetCountry.id,
    );
    const localityScope = await this.locationScopeService.resolveEffectiveLocationScope(
      ctx.personId,
      targetCountry.id,
      authz.roleCodes,
    );

    await this.prisma.runInContext(
      {
        countryId: targetCountry.id,
        personId: ctx.personId,
        role: authz.roleCodes[0] ?? 'AUTHENTICATED_USER',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.authSession.update({
          where: { id: ctx.authSessionId },
          data: {
            activeCountryId: targetCountry.id,
            lastActiveAt: new Date(),
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: authz.roleCodes[0] ?? 'AUTHENTICATED_USER',
            action: 'AUTH_COUNTRY_SWITCHED',
            countryId: targetCountry.id,
            objectType: 'AuthSession',
            objectId: ctx.authSessionId,
            reason: `Switched active country context to ${targetCountry.code}`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: { previousCountryId: ctx.countryId },
            afterState: { newCountryId: targetCountry.id, countryCode: targetCountry.code },
            critical: true,
          },
          tx,
        );
      },
    );

    return {
      activeCountry: match,
      effectiveRoles: authz.effectiveRoles,
      permissions: authz.permissions,
      localityScopeIds: localityScope.locationIds,
    };
  }
}
