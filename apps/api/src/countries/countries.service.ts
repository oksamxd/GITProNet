import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CoordinatorAssignmentStatus,
  type Country,
  type CountryConfiguration,
  type CountryDomain,
  CountryStatus,
  PolicyStatus,
  Prisma,
  RegistrationStatus,
  SupportCaseStatus,
} from '@prisma/client';
import {
  type CountryConfigurationItem,
  type CountryConfigurationResponse,
  type CountryDomainItem,
  type CountryLifecycleStatus,
  type CountryPolicyVersionItem,
  type CountrySummaryItem,
  type PaginatedResult,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import {
  assertEntityCountryAccess,
  buildPaginationMeta,
  isGlobalAdmin,
} from '../common/utils/country-scope.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  type CreateCountryDto,
  type CreatePolicyVersionDto,
  type ListCountriesQueryDto,
  type UpdateCountryConfigurationDto,
  type UpdateCountryDto,
} from './countries.dto';

@Injectable()
export class CountriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private toDomainItem(d: CountryDomain): CountryDomainItem {
    return {
      id: d.id,
      countryId: d.countryId,
      hostname: d.hostname,
      isPrimary: d.isPrimary,
      isActive: d.isActive,
      createdAt: d.createdAt.toISOString(),
    };
  }

  private toCountrySummary(c: Country & { domains?: CountryDomain[] }): CountrySummaryItem {
    return {
      id: c.id,
      code: c.code,
      name: c.name,
      currencyCode: c.currencyCode,
      timezone: c.timezone,
      supportedLanguages: c.supportedLanguages,
      status: c.status as CountryLifecycleStatus,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      ...(c.domains ? { domains: c.domains.map((d) => this.toDomainItem(d)) } : {}),
    };
  }

  private toConfigItem(cfg: CountryConfiguration): CountryConfigurationItem {
    return {
      id: cfg.id,
      countryId: cfg.countryId,
      versionNumber: cfg.versionNumber,
      isCurrent: cfg.isCurrent,
      membershipConfig: cfg.membershipConfig as Record<string, unknown>,
      campaignConfig: cfg.campaignConfig as Record<string, unknown>,
      effectiveFrom: cfg.effectiveFrom.toISOString(),
      effectiveTo: cfg.effectiveTo ? cfg.effectiveTo.toISOString() : null,
      approvedByPersonId: cfg.approvedByPersonId,
      approvedAt: cfg.approvedAt ? cfg.approvedAt.toISOString() : null,
      createdAt: cfg.createdAt.toISOString(),
    };
  }

  async listCountries(
    ctx: RequestSecurityContext,
    query: ListCountriesQueryDto,
  ): Promise<PaginatedResult<CountrySummaryItem>> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const sortOrder = query.sortOrder === 'desc' ? 'desc' : 'asc';
    const global = isGlobalAdmin(ctx);

    const authorizedIds = ctx.authorizedCountries.map((c) => c.id);
    if (!global && authorizedIds.length === 0) {
      return { items: [], ...buildPaginationMeta(0, page, limit) };
    }

    const where: Prisma.CountryWhereInput = {
      ...(!global ? { id: { in: authorizedIds } } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { code: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.country.count({ where }),
      this.prisma.country.findMany({
        where,
        include: { domains: { orderBy: [{ isPrimary: 'desc' }, { hostname: 'asc' }] } },
        orderBy: [{ code: sortOrder }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items: items.map((c) => this.toCountrySummary(c)),
      ...buildPaginationMeta(total, page, limit),
    };
  }

  async getCountryById(
    ctx: RequestSecurityContext,
    countryId: string,
  ): Promise<CountrySummaryItem> {
    assertEntityCountryAccess(ctx, countryId);

    const country = await this.prisma.country.findUnique({
      where: { id: countryId },
      include: { domains: { orderBy: [{ isPrimary: 'desc' }, { hostname: 'asc' }] } },
    });

    if (!country) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Country was not found',
      });
    }

    return this.toCountrySummary(country);
  }

  async createCountry(
    ctx: RequestSecurityContext,
    dto: CreateCountryDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CountrySummaryItem> {
    if (!isGlobalAdmin(ctx)) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Only GLOBAL_ADMIN can create countries',
      });
    }

    const code = dto.code.trim().toUpperCase();
    const currencyCode = dto.currencyCode.trim().toUpperCase();
    const languages = Array.from(
      new Set(dto.supportedLanguages.map((l) => l.trim().toLowerCase())),
    );

    return this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'GLOBAL_ADMIN',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        try {
          const created = await tx.country.create({
            data: {
              code,
              name: dto.name.trim(),
              currencyCode,
              timezone: dto.timezone.trim(),
              supportedLanguages: languages,
              status: dto.status ?? CountryStatus.PLANNED,
            },
          });

          if (dto.primaryHostname) {
            await tx.countryDomain.create({
              data: {
                countryId: created.id,
                hostname: dto.primaryHostname.trim().toLowerCase(),
                isPrimary: true,
                isActive: true,
              },
            });
          }

          // Initialize baseline v1 configuration (no hardcoded membership pricing)
          await tx.countryConfiguration.create({
            data: {
              countryId: created.id,
              versionNumber: 1,
              isCurrent: true,
              effectiveFrom: new Date(),
              approvedByPersonId: ctx.personId,
              approvedAt: new Date(),
              membershipConfig: {
                supportedCategories: ['PROFESSIONAL', 'STUDENT'],
                pricingConfiguredViaFeeSchedule: true,
              },
              campaignConfig: {
                supportedSponsorshipBlockSizes: [100, 200, 500, 1000],
              },
            },
          });

          await this.auditService.recordEvent(
            {
              actorPersonId: ctx.personId,
              actorRole: 'GLOBAL_ADMIN',
              action: 'COUNTRY_CREATED',
              countryId: created.id,
              objectType: 'Country',
              objectId: created.id,
              reason: `Created country ${created.code}`,
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              afterState: {
                code: created.code,
                name: created.name,
                currencyCode: created.currencyCode,
                status: created.status,
              },
              critical: true,
            },
            tx,
          );

          const full = await tx.country.findUniqueOrThrow({
            where: { id: created.id },
            include: { domains: true },
          });
          return this.toCountrySummary(full);
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message: `Country code '${code}' or hostname '${dto.primaryHostname ?? ''}' already exists`,
            });
          }
          throw error;
        }
      },
    );
  }

  async updateCountry(
    ctx: RequestSecurityContext,
    countryId: string,
    dto: UpdateCountryDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CountrySummaryItem> {
    assertEntityCountryAccess(ctx, countryId);

    return this.prisma.runInContext(
      {
        countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const current = await tx.country.findUnique({ where: { id: countryId } });
        if (!current) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Country was not found',
          });
        }

        const updated = await tx.country.update({
          where: { id: countryId },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.currencyCode !== undefined
              ? { currencyCode: dto.currencyCode.trim().toUpperCase() }
              : {}),
            ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() } : {}),
            ...(dto.supportedLanguages !== undefined
              ? {
                  supportedLanguages: Array.from(
                    new Set(dto.supportedLanguages.map((l) => l.trim().toLowerCase())),
                  ),
                }
              : {}),
          },
          include: { domains: { orderBy: [{ isPrimary: 'desc' }, { hostname: 'asc' }] } },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
            action: 'COUNTRY_UPDATED',
            countryId,
            objectType: 'Country',
            objectId: countryId,
            reason: `Updated country metadata for ${updated.code}`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: {
              name: current.name,
              currencyCode: current.currencyCode,
              timezone: current.timezone,
              supportedLanguages: current.supportedLanguages,
            },
            afterState: {
              name: updated.name,
              currencyCode: updated.currencyCode,
              timezone: updated.timezone,
              supportedLanguages: updated.supportedLanguages,
            },
            critical: true,
          },
          tx,
        );

        return this.toCountrySummary(updated);
      },
    );
  }

  async activateCountry(
    ctx: RequestSecurityContext,
    countryId: string,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CountrySummaryItem> {
    if (!isGlobalAdmin(ctx)) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Only GLOBAL_ADMIN can activate countries',
      });
    }

    return this.prisma.runInContext(
      {
        countryId,
        personId: ctx.personId,
        role: 'GLOBAL_ADMIN',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const current = await tx.country.findUnique({ where: { id: countryId } });
        if (!current) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Country was not found',
          });
        }
        if (current.status === CountryStatus.ACTIVE) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Country ${current.code} is already ACTIVE`,
          });
        }

        const updated = await tx.country.update({
          where: { id: countryId },
          data: { status: CountryStatus.ACTIVE },
          include: { domains: true },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'GLOBAL_ADMIN',
            action: 'COUNTRY_ACTIVATED',
            countryId,
            objectType: 'Country',
            objectId: countryId,
            reason: `Activated country ${updated.code}`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: { status: current.status },
            afterState: { status: updated.status },
            critical: true,
          },
          tx,
        );

        return this.toCountrySummary(updated);
      },
    );
  }

  async deactivateCountry(
    ctx: RequestSecurityContext,
    countryId: string,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CountrySummaryItem> {
    if (!isGlobalAdmin(ctx)) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Only GLOBAL_ADMIN can deactivate countries',
      });
    }

    return this.prisma.runInContext(
      {
        countryId,
        personId: ctx.personId,
        role: 'GLOBAL_ADMIN',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const current = await tx.country.findUnique({ where: { id: countryId } });
        if (!current) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Country was not found',
          });
        }
        if (current.status === CountryStatus.INACTIVE) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Country ${current.code} is already INACTIVE`,
          });
        }

        // Check active dependencies before deactivation
        const [
          activeMemberships,
          activeLocations,
          activeChapters,
          activeCoordinators,
          openSupportCases,
        ] = await Promise.all([
          tx.membership.count({
            where: {
              countryId,
              registrationStatus: { not: RegistrationStatus.CLOSED },
            },
          }),
          tx.location.count({
            where: { countryId, isActive: true },
          }),
          tx.chapter.count({
            where: { countryId, status: 'ACTIVE' },
          }),
          tx.coordinatorAssignment.count({
            where: { countryId, status: CoordinatorAssignmentStatus.ACTIVE },
          }),
          tx.supportCase.count({
            where: { countryId, status: { not: SupportCaseStatus.CLOSED } },
          }),
        ]);

        const totalBlocking =
          activeMemberships +
          activeLocations +
          activeChapters +
          activeCoordinators +
          openSupportCases;

        if (totalBlocking > 0) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Cannot deactivate country ${current.code} while active dependent records exist`,
            details: {
              activeMemberships,
              activeLocations,
              activeChapters,
              activeCoordinators,
              openSupportCases,
            },
          });
        }

        const updated = await tx.country.update({
          where: { id: countryId },
          data: { status: CountryStatus.INACTIVE },
          include: { domains: true },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'GLOBAL_ADMIN',
            action: 'COUNTRY_DEACTIVATED',
            countryId,
            objectType: 'Country',
            objectId: countryId,
            reason: `Deactivated country ${updated.code}`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: { status: current.status },
            afterState: { status: updated.status },
            critical: true,
          },
          tx,
        );

        return this.toCountrySummary(updated);
      },
    );
  }

  async getConfiguration(
    ctx: RequestSecurityContext,
    countryId: string,
  ): Promise<CountryConfigurationResponse> {
    assertEntityCountryAccess(ctx, countryId);

    const country = await this.prisma.country.findUnique({
      where: { id: countryId },
      include: {
        domains: { orderBy: [{ isPrimary: 'desc' }, { hostname: 'asc' }] },
        configurations: { orderBy: { versionNumber: 'desc' } },
      },
    });

    if (!country) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Country was not found',
      });
    }

    const history = country.configurations.map((cfg) => this.toConfigItem(cfg));
    const currentConfiguration = history.find((cfg) => cfg.isCurrent) ?? null;

    return {
      country: this.toCountrySummary(country),
      currentConfiguration,
      configurationHistory: history,
      domains: country.domains.map((d) => this.toDomainItem(d)),
    };
  }

  async updateConfiguration(
    ctx: RequestSecurityContext,
    countryId: string,
    dto: UpdateCountryConfigurationDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CountryConfigurationResponse> {
    assertEntityCountryAccess(ctx, countryId);

    return this.prisma.runInContext(
      {
        countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const country = await tx.country.findUnique({ where: { id: countryId } });
        if (!country) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Country was not found',
          });
        }

        const now = dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date();
        const priorCurrent = await tx.countryConfiguration.findFirst({
          where: { countryId, isCurrent: true },
        });
        const maxVersion = await tx.countryConfiguration.aggregate({
          where: { countryId },
          _max: { versionNumber: true },
        });
        const nextVersionNumber = (maxVersion._max.versionNumber ?? 0) + 1;

        if (priorCurrent) {
          await tx.countryConfiguration.update({
            where: { id: priorCurrent.id },
            data: { isCurrent: false, effectiveTo: now },
          });
        }

        const createdConfig = await tx.countryConfiguration.create({
          data: {
            countryId,
            versionNumber: nextVersionNumber,
            isCurrent: true,
            membershipConfig: dto.membershipConfig as Prisma.InputJsonValue,
            campaignConfig: dto.campaignConfig as Prisma.InputJsonValue,
            effectiveFrom: now,
            approvedByPersonId: ctx.personId,
            approvedAt: new Date(),
          },
        });

        if (dto.domains) {
          const primaryCount = dto.domains.filter((d) => d.isPrimary && d.isActive).length;
          if (primaryCount > 1) {
            throw new BadRequestException({
              errorCode: ErrorCode.VALIDATION_FAILED,
              message: 'At most one active primary domain may be specified for a country',
            });
          }

          for (const d of dto.domains) {
            const hostname = d.hostname.trim().toLowerCase();
            const existingDomain = await tx.countryDomain.findUnique({ where: { hostname } });
            if (existingDomain && existingDomain.countryId !== countryId) {
              throw new ConflictException({
                errorCode: ErrorCode.CONFLICT,
                message: `Domain '${hostname}' is already bound to another country`,
              });
            }
            if (existingDomain) {
              await tx.countryDomain.update({
                where: { id: existingDomain.id },
                data: { isPrimary: d.isPrimary, isActive: d.isActive },
              });
            } else {
              await tx.countryDomain.create({
                data: {
                  countryId,
                  hostname,
                  isPrimary: d.isPrimary,
                  isActive: d.isActive,
                },
              });
            }
          }
        }

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
            action: 'COUNTRY_CONFIGURATION_UPDATED',
            countryId,
            objectType: 'CountryConfiguration',
            objectId: createdConfig.id,
            reason: `Published configuration v${nextVersionNumber} for ${country.code}`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: priorCurrent
              ? {
                  versionNumber: priorCurrent.versionNumber,
                  membershipConfig: priorCurrent.membershipConfig,
                  campaignConfig: priorCurrent.campaignConfig,
                }
              : null,
            afterState: {
              versionNumber: createdConfig.versionNumber,
              membershipConfig: createdConfig.membershipConfig,
              campaignConfig: createdConfig.campaignConfig,
            },
            critical: true,
          },
          tx,
        );

        const refreshed = await tx.country.findUniqueOrThrow({
          where: { id: countryId },
          include: {
            domains: { orderBy: [{ isPrimary: 'desc' }, { hostname: 'asc' }] },
            configurations: { orderBy: { versionNumber: 'desc' } },
          },
        });
        const history = refreshed.configurations.map((cfg) => this.toConfigItem(cfg));

        return {
          country: this.toCountrySummary(refreshed),
          currentConfiguration: history.find((cfg) => cfg.isCurrent) ?? null,
          configurationHistory: history,
          domains: refreshed.domains.map((d) => this.toDomainItem(d)),
        };
      },
    );
  }

  async listPolicies(
    ctx: RequestSecurityContext,
    countryId: string,
  ): Promise<CountryPolicyVersionItem[]> {
    assertEntityCountryAccess(ctx, countryId);

    const country = await this.prisma.country.findUnique({ where: { id: countryId } });
    if (!country) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Country was not found',
      });
    }

    const policies = await this.prisma.policyVersion.findMany({
      where: { countryId },
      include: {
        countryPolicyVersions: {
          where: { countryId },
        },
      },
      orderBy: [{ code: 'asc' }, { versionNumber: 'desc' }],
    });

    return policies.map((p) => ({
      id: p.id,
      countryId: p.countryId,
      code: p.code,
      versionNumber: p.versionNumber,
      title: p.title,
      contentHash: p.contentHash,
      status: p.status,
      effectiveFrom: p.effectiveFrom.toISOString(),
      effectiveTo: p.effectiveTo ? p.effectiveTo.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
      isLinkedActive: p.countryPolicyVersions.some((cpv) => cpv.isActive),
    }));
  }

  async createPolicyVersion(
    ctx: RequestSecurityContext,
    countryId: string,
    dto: CreatePolicyVersionDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CountryPolicyVersionItem> {
    assertEntityCountryAccess(ctx, countryId);

    const normalizedCode = dto.code.trim().toUpperCase();
    const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date();
    const effectiveTo = dto.effectiveTo ? new Date(dto.effectiveTo) : null;
    if (effectiveTo && effectiveTo <= effectiveFrom) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'effectiveTo must be after effectiveFrom',
      });
    }

    return this.prisma.runInContext(
      {
        countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const country = await tx.country.findUnique({ where: { id: countryId } });
        if (!country) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Country was not found',
          });
        }

        const maxVer = await tx.policyVersion.aggregate({
          where: { countryId, code: normalizedCode },
          _max: { versionNumber: true },
        });
        const nextVersion = (maxVer._max.versionNumber ?? 0) + 1;
        const targetStatus = dto.status ?? PolicyStatus.ACTIVE;

        if (targetStatus === PolicyStatus.ACTIVE) {
          await tx.policyVersion.updateMany({
            where: { countryId, code: normalizedCode, status: PolicyStatus.ACTIVE },
            data: { status: PolicyStatus.SUPERSEDED, effectiveTo: effectiveFrom },
          });
          await tx.countryPolicyVersion.updateMany({
            where: {
              countryId,
              isActive: true,
              policyVersion: { code: normalizedCode },
            },
            data: { isActive: false, deactivatedAt: effectiveFrom },
          });
        }

        const policy = await tx.policyVersion.create({
          data: {
            countryId,
            code: normalizedCode,
            versionNumber: nextVersion,
            title: dto.title.trim(),
            contentHash: dto.contentHash.trim().toLowerCase(),
            status: targetStatus,
            effectiveFrom,
            effectiveTo,
          },
        });

        const link = await tx.countryPolicyVersion.create({
          data: {
            countryId,
            policyVersionId: policy.id,
            isActive: targetStatus === PolicyStatus.ACTIVE,
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
            action: 'COUNTRY_POLICY_VERSION_CREATED',
            countryId,
            objectType: 'PolicyVersion',
            objectId: policy.id,
            reason: `Created policy ${policy.code} v${policy.versionNumber} (${policy.status})`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            afterState: {
              code: policy.code,
              versionNumber: policy.versionNumber,
              title: policy.title,
              status: policy.status,
            },
            critical: true,
          },
          tx,
        );

        return {
          id: policy.id,
          countryId: policy.countryId,
          code: policy.code,
          versionNumber: policy.versionNumber,
          title: policy.title,
          contentHash: policy.contentHash,
          status: policy.status,
          effectiveFrom: policy.effectiveFrom.toISOString(),
          effectiveTo: policy.effectiveTo ? policy.effectiveTo.toISOString() : null,
          createdAt: policy.createdAt.toISOString(),
          isLinkedActive: link.isActive,
        };
      },
    );
  }
}
