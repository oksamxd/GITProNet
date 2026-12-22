import { ForbiddenException, Injectable } from '@nestjs/common';
import { ChapterStatus, CoordinatorAssignmentStatus, RoleAssignmentStatus } from '@prisma/client';
import { UserRole } from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { PrismaService } from '../prisma/prisma.service';

export interface EffectiveLocationScope {
  isCountryWide: boolean;
  locationIds: string[];
}

@Injectable()
export class LocationScopeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async resolveEffectiveLocationScope(
    personId: string,
    countryId: string | null,
    roleCodes: readonly UserRole[],
  ): Promise<EffectiveLocationScope> {
    if (!countryId) {
      return {
        isCountryWide: roleCodes.includes(UserRole.GLOBAL_ADMIN),
        locationIds: [],
      };
    }

    if (roleCodes.includes(UserRole.GLOBAL_ADMIN) || roleCodes.includes(UserRole.COUNTRY_ADMIN)) {
      return {
        isCountryWide: true,
        locationIds: [],
      };
    }

    const now = new Date();
    const effectiveRole = roleCodes[0] ?? UserRole.LOCAL_COORDINATOR;
    const { coordinatorAssignments, roleAssignments, rootLocationIds, closures } =
      await this.prisma.runInContext(
        {
          countryId,
          personId,
          role: effectiveRole,
          allowSensitiveInclusion: false,
        },
        async (tx) => {
          const [caRows, raRows] = await Promise.all([
            tx.coordinatorAssignment.findMany({
              where: {
                personId,
                countryId,
                status: CoordinatorAssignmentStatus.ACTIVE,
                startDate: { lte: now },
                OR: [{ endDate: null }, { endDate: { gt: now } }],
              },
              include: {
                chapter: {
                  include: { scopes: true },
                },
              },
            }),
            tx.roleAssignment.findMany({
              where: {
                personId,
                countryId,
                status: RoleAssignmentStatus.ACTIVE,
                startDate: { lte: now },
                OR: [{ endDate: null }, { endDate: { gt: now } }],
              },
              include: {
                chapter: {
                  include: { scopes: true },
                },
              },
            }),
          ]);

          const roots = new Set<string>();
          for (const ca of caRows) {
            if (ca.locationId) {
              roots.add(ca.locationId);
            }
            if (ca.chapter && ca.chapter.status === ChapterStatus.ACTIVE) {
              for (const scope of ca.chapter.scopes) {
                roots.add(scope.locationId);
              }
            }
          }

          for (const ra of raRows) {
            if (ra.locationId) {
              roots.add(ra.locationId);
            }
            if (ra.chapter && ra.chapter.status === ChapterStatus.ACTIVE) {
              for (const scope of ra.chapter.scopes) {
                roots.add(scope.locationId);
              }
            }
          }

          if (roots.size === 0) {
            return {
              coordinatorAssignments: caRows,
              roleAssignments: raRows,
              rootLocationIds: roots,
              closures: [] as Array<{ descendantId: string }>,
            };
          }

          const closureRows = await tx.locationClosure.findMany({
            where: {
              countryId,
              ancestorId: { in: Array.from(roots) },
            },
            select: { descendantId: true },
          });

          return {
            coordinatorAssignments: caRows,
            roleAssignments: raRows,
            rootLocationIds: roots,
            closures: closureRows,
          };
        },
      );

    void coordinatorAssignments;
    void roleAssignments;

    if (rootLocationIds.size === 0) {
      return { isCountryWide: false, locationIds: [] };
    }

    const authorizedLocationIds = Array.from(
      new Set([...rootLocationIds, ...closures.map((c) => c.descendantId)]),
    ).sort();

    return {
      isCountryWide: false,
      locationIds: authorizedLocationIds,
    };
  }

  async assertLocationAuthorized(
    ctx: RequestSecurityContext,
    locationId: string,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<void> {
    if (ctx.roleCodes.includes(UserRole.GLOBAL_ADMIN)) {
      return;
    }

    if (!ctx.countryId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: 'Active country context is required for locality access',
      });
    }

    const location = await this.prisma.location.findUnique({
      where: { id: locationId },
      select: { id: true, countryId: true },
    });

    if (!location || location.countryId !== ctx.countryId) {
      await this.auditService.recordEvent({
        actorPersonId: ctx.personId,
        actorRole: ctx.roleCodes[0] ?? 'AUTHENTICATED_USER',
        action: 'LOCALITY_CROSS_COUNTRY_DENIED',
        countryId: ctx.countryId,
        objectType: 'Location',
        objectId: locationId,
        reason: 'Location does not belong to active country context',
        requestId: meta?.requestId,
        ipHash: meta?.ipHash,
      });
      throw new ForbiddenException({
        errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
        message: 'Location is outside the active country boundary',
      });
    }

    const isCountryWide =
      ctx.roleCodes.includes(UserRole.GLOBAL_ADMIN) ||
      ctx.roleCodes.includes(UserRole.COUNTRY_ADMIN);

    if (isCountryWide) {
      return;
    }

    if (!ctx.localityScopeIds.includes(locationId)) {
      await this.auditService.recordEvent({
        actorPersonId: ctx.personId,
        actorRole: ctx.roleCodes[0] ?? 'AUTHENTICATED_USER',
        action: 'LOCALITY_SCOPE_DENIED',
        countryId: ctx.countryId,
        objectType: 'Location',
        objectId: locationId,
        reason: 'Requested location is outside assigned locality/chapter scope',
        requestId: meta?.requestId,
        ipHash: meta?.ipHash,
      });
      throw new ForbiddenException({
        errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
        message: 'You are not authorized for this locality',
      });
    }
  }
}
