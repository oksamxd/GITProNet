import { ForbiddenException, Injectable } from '@nestjs/common';
import { RoleAssignmentStatus, SystemRoleCode } from '@prisma/client';
import { type EffectiveRoleSummary, UserRole } from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { type RequestSecurityContext } from '../common/context/security-context';
import { PrismaService } from '../prisma/prisma.service';

export interface EvaluatedAuthorization {
  effectiveRoles: EffectiveRoleSummary[];
  roleCodes: UserRole[];
  permissions: string[];
  allowSensitiveInclusion: boolean;
}

@Injectable()
export class AuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async evaluatePersonAuthorization(
    personId: string,
    activeCountryId: string | null,
  ): Promise<EvaluatedAuthorization> {
    const now = new Date();

    const assignments = await this.prisma.roleAssignment.findMany({
      where: {
        personId,
        status: RoleAssignmentStatus.ACTIVE,
        startDate: { lte: now },
        AND: [
          {
            OR: [{ endDate: null }, { endDate: { gt: now } }],
          },
          {
            OR: [
              ...(activeCountryId ? [{ countryId: activeCountryId }] : []),
              { roleCode: SystemRoleCode.GLOBAL_ADMIN, countryId: null },
            ],
          },
        ],
      },
      orderBy: { createdAt: 'asc' },
    });

    const roleCodesSet = new Set<UserRole>();
    const effectiveRoles: EffectiveRoleSummary[] = assignments.map((assignment) => {
      const roleCode = assignment.roleCode as unknown as UserRole;
      roleCodesSet.add(roleCode);
      return {
        id: assignment.id,
        roleCode,
        countryId: assignment.countryId,
        locationId: assignment.locationId,
        chapterId: assignment.chapterId,
        startDate: assignment.startDate.toISOString(),
        endDate: assignment.endDate ? assignment.endDate.toISOString() : null,
      };
    });

    const roleCodes = Array.from(roleCodesSet);
    if (roleCodes.length === 0) {
      return {
        effectiveRoles,
        roleCodes: [],
        permissions: [],
        allowSensitiveInclusion: false,
      };
    }

    const rolePermissions = await this.prisma.rolePermission.findMany({
      where: {
        roleCode: { in: roleCodes as unknown as SystemRoleCode[] },
        OR: [{ countryId: null }, ...(activeCountryId ? [{ countryId: activeCountryId }] : [])],
      },
      include: {
        permission: true,
      },
    });

    const permissionCodes = Array.from(
      new Set(rolePermissions.map((rp) => rp.permission.code)),
    ).sort();

    // Sensitive inclusion access requires explicit 'inclusion:read_restricted' permission
    const allowSensitiveInclusion = permissionCodes.includes('inclusion:read_restricted');

    return {
      effectiveRoles,
      roleCodes,
      permissions: permissionCodes,
      allowSensitiveInclusion,
    };
  }

  assertRoleGrantAuthorized(
    actor: RequestSecurityContext,
    targetPersonId: string,
    targetRoleCode: UserRole,
    targetCountryId: string | null,
  ): void {
    if (actor.personId === targetPersonId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Self-role elevation is prohibited',
      });
    }

    const isGlobalAdmin = actor.roleCodes.includes(UserRole.GLOBAL_ADMIN);
    const isCountryAdmin = actor.roleCodes.includes(UserRole.COUNTRY_ADMIN);

    if (!isGlobalAdmin && !isCountryAdmin) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Insufficient administrative privileges to grant roles',
      });
    }

    if (targetRoleCode === UserRole.GLOBAL_ADMIN && !isGlobalAdmin) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Only a GLOBAL_ADMIN can grant GLOBAL_ADMIN privileges',
      });
    }

    if (!isGlobalAdmin) {
      if (!targetCountryId || targetCountryId !== actor.countryId) {
        throw new ForbiddenException({
          errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
          message: 'Country administrators can only manage roles within their active country',
        });
      }
    }
  }
}
