import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type ChapterStatus,
  type CoordinatorAssignment,
  CoordinatorAssignmentStatus,
  type LocationLevel,
  Prisma,
} from '@prisma/client';
import {
  type ChapterLifecycleStatus,
  type CoordinatorAssignmentItem,
  type CoordinatorAssignmentLifecycleStatus,
  type CoordinatorPersonSummary,
  type LocationHierarchyLevel,
  type PaginatedResult,
  UserRole,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import {
  assertEntityCountryAccess,
  buildPaginationMeta,
  isGlobalAdmin,
  resolveAuthoritativeCountryId,
} from '../common/utils/country-scope.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  type CreateCoordinatorAssignmentDto,
  type ListCoordinatorAssignmentsQueryDto,
  type RevokeCoordinatorAssignmentDto,
  type UpdateCoordinatorAssignmentDto,
} from './coordinator-assignments.dto';

type AssignmentWithRelations = CoordinatorAssignment & {
  person: { id: string; legalName: string | null; preferredName: string | null; status: string };
  location: { id: string; code: string; name: string; level: LocationLevel } | null;
  chapter: { id: string; code: string; name: string; status: ChapterStatus } | null;
};

@Injectable()
export class CoordinatorAssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private isCoordinatorRestricted(ctx: RequestSecurityContext): boolean {
    return (
      !isGlobalAdmin(ctx) &&
      !ctx.roleCodes.includes(UserRole.COUNTRY_ADMIN) &&
      ctx.roleCodes.includes(UserRole.LOCAL_COORDINATOR)
    );
  }

  private toAssignmentItem(a: AssignmentWithRelations): CoordinatorAssignmentItem {
    return {
      id: a.id,
      countryId: a.countryId,
      personId: a.personId,
      chapterId: a.chapterId,
      locationId: a.locationId,
      assignedByPersonId: a.assignedByPersonId,
      handoverToAssignmentId: a.handoverToAssignmentId,
      status: a.status as CoordinatorAssignmentLifecycleStatus,
      reason: a.reason,
      startDate: a.startDate.toISOString(),
      endDate: a.endDate ? a.endDate.toISOString() : null,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
      person: a.person,
      location: a.location
        ? {
            id: a.location.id,
            code: a.location.code,
            name: a.location.name,
            level: a.location.level as unknown as LocationHierarchyLevel,
          }
        : null,
      chapter: a.chapter
        ? {
            id: a.chapter.id,
            code: a.chapter.code,
            name: a.chapter.name,
            status: a.chapter.status as ChapterLifecycleStatus,
          }
        : null,
    };
  }

  private async validateScopeTargets(
    tx: Prisma.TransactionClient,
    countryId: string,
    locationId: string | null | undefined,
    chapterId: string | null | undefined,
  ): Promise<void> {
    if (!locationId && !chapterId) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Coordinator assignment must reference at least a locationId or chapterId',
      });
    }

    if (locationId) {
      const location = await tx.location.findUnique({ where: { id: locationId } });
      if (!location) {
        throw new BadRequestException({
          errorCode: ErrorCode.BAD_REQUEST,
          message: 'Target location does not exist',
        });
      }
      if (location.countryId !== countryId) {
        throw new ForbiddenException({
          errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
          message: 'Coordinator location must belong to the target country',
        });
      }
    }

    if (chapterId) {
      const chapter = await tx.chapter.findUnique({ where: { id: chapterId } });
      if (!chapter) {
        throw new BadRequestException({
          errorCode: ErrorCode.BAD_REQUEST,
          message: 'Target chapter does not exist',
        });
      }
      if (chapter.countryId !== countryId) {
        throw new ForbiddenException({
          errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
          message: 'Coordinator chapter must belong to the target country',
        });
      }
    }
  }

  private async loadAndVerifyAssignmentAccess(
    ctx: RequestSecurityContext,
    assignmentId: string,
  ): Promise<AssignmentWithRelations> {
    const existing = await this.prisma.coordinatorAssignment.findUnique({
      where: { id: assignmentId },
      include: {
        person: { select: { id: true, legalName: true, preferredName: true, status: true } },
        location: { select: { id: true, code: true, name: true, level: true } },
        chapter: { select: { id: true, code: true, name: true, status: true } },
      },
    });

    if (!existing) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Coordinator assignment was not found',
      });
    }

    assertEntityCountryAccess(ctx, existing.countryId);

    if (this.isCoordinatorRestricted(ctx)) {
      const isSelf = existing.personId === ctx.personId;
      const inLocality = existing.locationId
        ? ctx.localityScopeIds.includes(existing.locationId)
        : false;
      if (!isSelf && !inLocality) {
        throw new ForbiddenException({
          errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
          message: 'You are not authorized to access this coordinator assignment',
        });
      }
    }

    return existing;
  }

  async findCandidatePersons(search?: string): Promise<CoordinatorPersonSummary[]> {
    const trimmed = search?.trim();
    const persons = await this.prisma.person.findMany({
      where: {
        status: 'ACTIVE',
        ...(trimmed
          ? {
              OR: [
                { legalName: { contains: trimmed, mode: 'insensitive' } },
                { preferredName: { contains: trimmed, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        legalName: true,
        preferredName: true,
        status: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
    return persons;
  }

  async listAssignments(
    ctx: RequestSecurityContext,
    query: ListCoordinatorAssignmentsQueryDto,
  ): Promise<PaginatedResult<CoordinatorAssignmentItem>> {
    const targetCountryId = resolveAuthoritativeCountryId(ctx, query.countryId);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';

    const where: Prisma.CoordinatorAssignmentWhereInput = {
      countryId: targetCountryId,
      ...(query.personId ? { personId: query.personId } : {}),
      ...(query.locationId ? { locationId: query.locationId } : {}),
      ...(query.chapterId ? { chapterId: query.chapterId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { person: { legalName: { contains: query.search, mode: 'insensitive' } } },
              { person: { preferredName: { contains: query.search, mode: 'insensitive' } } },
              { location: { name: { contains: query.search, mode: 'insensitive' } } },
              { location: { code: { contains: query.search, mode: 'insensitive' } } },
              { chapter: { name: { contains: query.search, mode: 'insensitive' } } },
              { reason: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    if (this.isCoordinatorRestricted(ctx)) {
      where.AND = [
        {
          OR: [{ personId: ctx.personId }, { locationId: { in: ctx.localityScopeIds } }],
        },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.coordinatorAssignment.count({ where }),
      this.prisma.coordinatorAssignment.findMany({
        where,
        include: {
          person: { select: { id: true, legalName: true, preferredName: true, status: true } },
          location: { select: { id: true, code: true, name: true, level: true } },
          chapter: { select: { id: true, code: true, name: true, status: true } },
        },
        orderBy: [{ createdAt: sortOrder }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items: items.map((a) => this.toAssignmentItem(a)),
      ...buildPaginationMeta(total, page, limit),
    };
  }

  async getAssignmentById(
    ctx: RequestSecurityContext,
    assignmentId: string,
  ): Promise<CoordinatorAssignmentItem> {
    const existing = await this.loadAndVerifyAssignmentAccess(ctx, assignmentId);
    return this.toAssignmentItem(existing);
  }

  async createAssignment(
    ctx: RequestSecurityContext,
    dto: CreateCoordinatorAssignmentDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CoordinatorAssignmentItem> {
    const targetCountryId = resolveAuthoritativeCountryId(ctx, dto.countryId);

    if (dto.personId === ctx.personId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Self-assignment of coordinator authority is prohibited',
      });
    }

    const startDate = dto.startDate ? new Date(dto.startDate) : new Date();
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (endDate && endDate <= startDate) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Assignment endDate must be after startDate',
      });
    }

    return this.prisma.runInContext(
      {
        countryId: targetCountryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const country = await tx.country.findUnique({ where: { id: targetCountryId } });
        if (!country) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Country was not found',
          });
        }

        const person = await tx.person.findUnique({ where: { id: dto.personId } });
        if (!person) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Target person was not found',
          });
        }
        if (person.status !== 'ACTIVE') {
          throw new BadRequestException({
            errorCode: ErrorCode.BAD_REQUEST,
            message: 'Cannot assign coordinator responsibilities to an inactive person',
          });
        }

        await this.validateScopeTargets(tx, targetCountryId, dto.locationId, dto.chapterId);

        const created = await tx.coordinatorAssignment.create({
          data: {
            countryId: targetCountryId,
            personId: dto.personId,
            chapterId: dto.chapterId ?? null,
            locationId: dto.locationId ?? null,
            assignedByPersonId: ctx.personId,
            status: CoordinatorAssignmentStatus.ACTIVE,
            reason: dto.reason.trim(),
            startDate,
            endDate,
          },
          include: {
            person: { select: { id: true, legalName: true, preferredName: true, status: true } },
            location: { select: { id: true, code: true, name: true, level: true } },
            chapter: { select: { id: true, code: true, name: true, status: true } },
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
            action: 'COORDINATOR_ASSIGNMENT_CREATED',
            countryId: targetCountryId,
            objectType: 'CoordinatorAssignment',
            objectId: created.id,
            reason: created.reason,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            afterState: {
              personId: created.personId,
              locationId: created.locationId,
              chapterId: created.chapterId,
              status: created.status,
              startDate: created.startDate.toISOString(),
              endDate: created.endDate ? created.endDate.toISOString() : null,
            },
            critical: true,
          },
          tx,
        );

        return this.toAssignmentItem(created);
      },
    );
  }

  async updateAssignment(
    ctx: RequestSecurityContext,
    assignmentId: string,
    dto: UpdateCoordinatorAssignmentDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CoordinatorAssignmentItem> {
    const existing = await this.loadAndVerifyAssignmentAccess(ctx, assignmentId);

    const nextLocationId = dto.locationId !== undefined ? dto.locationId : existing.locationId;
    const nextChapterId = dto.chapterId !== undefined ? dto.chapterId : existing.chapterId;
    const nextEndDate =
      dto.endDate !== undefined ? (dto.endDate ? new Date(dto.endDate) : null) : existing.endDate;

    if (nextEndDate && nextEndDate <= existing.startDate) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Assignment endDate must be after startDate',
      });
    }

    if (dto.handoverToAssignmentId === existing.id) {
      throw new BadRequestException({
        errorCode: ErrorCode.BAD_REQUEST,
        message: 'Assignment cannot hand over to itself',
      });
    }

    return this.prisma.runInContext(
      {
        countryId: existing.countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await this.validateScopeTargets(tx, existing.countryId, nextLocationId, nextChapterId);

        if (dto.handoverToAssignmentId) {
          const handoverTarget = await tx.coordinatorAssignment.findUnique({
            where: { id: dto.handoverToAssignmentId },
          });
          if (!handoverTarget || handoverTarget.countryId !== existing.countryId) {
            throw new BadRequestException({
              errorCode: ErrorCode.BAD_REQUEST,
              message: 'Handover target assignment must exist in the same country',
            });
          }
        }

        const updated = await tx.coordinatorAssignment.update({
          where: { id: existing.id },
          data: {
            ...(dto.chapterId !== undefined ? { chapterId: dto.chapterId } : {}),
            ...(dto.locationId !== undefined ? { locationId: dto.locationId } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.reason !== undefined ? { reason: dto.reason.trim() } : {}),
            ...(dto.endDate !== undefined ? { endDate: nextEndDate } : {}),
            ...(dto.handoverToAssignmentId !== undefined
              ? { handoverToAssignmentId: dto.handoverToAssignmentId }
              : {}),
          },
          include: {
            person: { select: { id: true, legalName: true, preferredName: true, status: true } },
            location: { select: { id: true, code: true, name: true, level: true } },
            chapter: { select: { id: true, code: true, name: true, status: true } },
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
            action: 'COORDINATOR_ASSIGNMENT_UPDATED',
            countryId: existing.countryId,
            objectType: 'CoordinatorAssignment',
            objectId: updated.id,
            reason: updated.reason,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: {
              locationId: existing.locationId,
              chapterId: existing.chapterId,
              status: existing.status,
              endDate: existing.endDate ? existing.endDate.toISOString() : null,
            },
            afterState: {
              locationId: updated.locationId,
              chapterId: updated.chapterId,
              status: updated.status,
              endDate: updated.endDate ? updated.endDate.toISOString() : null,
            },
            critical: true,
          },
          tx,
        );

        return this.toAssignmentItem(updated);
      },
    );
  }

  async revokeAssignment(
    ctx: RequestSecurityContext,
    assignmentId: string,
    dto: RevokeCoordinatorAssignmentDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<CoordinatorAssignmentItem> {
    const existing = await this.loadAndVerifyAssignmentAccess(ctx, assignmentId);

    if (
      existing.status === CoordinatorAssignmentStatus.ENDED ||
      existing.status === CoordinatorAssignmentStatus.TRANSFERRED
    ) {
      throw new ConflictException({
        errorCode: ErrorCode.CONFLICT,
        message: `Coordinator assignment is already ${existing.status}`,
      });
    }

    if (dto.handoverToAssignmentId === existing.id) {
      throw new BadRequestException({
        errorCode: ErrorCode.BAD_REQUEST,
        message: 'Assignment cannot hand over to itself',
      });
    }

    return this.prisma.runInContext(
      {
        countryId: existing.countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        if (dto.handoverToAssignmentId) {
          const handoverTarget = await tx.coordinatorAssignment.findUnique({
            where: { id: dto.handoverToAssignmentId },
          });
          if (!handoverTarget || handoverTarget.countryId !== existing.countryId) {
            throw new BadRequestException({
              errorCode: ErrorCode.BAD_REQUEST,
              message: 'Handover target assignment must exist in the same country',
            });
          }
        }

        const nextStatus = dto.status ?? 'ENDED';
        const now = new Date();
        const updated = await tx.coordinatorAssignment.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            reason: dto.reason.trim(),
            handoverToAssignmentId: dto.handoverToAssignmentId ?? existing.handoverToAssignmentId,
            ...((nextStatus === 'ENDED' || nextStatus === 'TRANSFERRED') &&
            (!existing.endDate || existing.endDate > now)
              ? { endDate: now }
              : {}),
          },
          include: {
            person: { select: { id: true, legalName: true, preferredName: true, status: true } },
            location: { select: { id: true, code: true, name: true, level: true } },
            chapter: { select: { id: true, code: true, name: true, status: true } },
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
            action: 'COORDINATOR_ASSIGNMENT_REVOKED',
            countryId: existing.countryId,
            objectType: 'CoordinatorAssignment',
            objectId: updated.id,
            reason: dto.reason.trim(),
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: { status: existing.status },
            afterState: {
              status: updated.status,
              handoverToAssignmentId: updated.handoverToAssignmentId,
            },
            critical: true,
          },
          tx,
        );

        return this.toAssignmentItem(updated);
      },
    );
  }
}
