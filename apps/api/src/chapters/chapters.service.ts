import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Chapter, type ChapterScope, type Location, Prisma } from '@prisma/client';
import {
  type ChapterItem,
  type ChapterLifecycleStatus,
  type ChapterScopeItem,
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
  type CreateChapterDto,
  type ListChaptersQueryDto,
  type UpdateChapterDto,
} from './chapters.dto';

type ChapterWithScopes = Chapter & {
  scopes?: Array<ChapterScope & { location: Location }>;
  _count?: { scopes: number };
};

@Injectable()
export class ChaptersService {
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

  private toScopeItem(scope: ChapterScope & { location: Location }): ChapterScopeItem {
    return {
      id: scope.id,
      countryId: scope.countryId,
      chapterId: scope.chapterId,
      locationId: scope.locationId,
      locationCode: scope.location.code,
      locationName: scope.location.name,
      locationLevel: scope.location.level as unknown as LocationHierarchyLevel,
      locationIsActive: scope.location.isActive,
      createdAt: scope.createdAt.toISOString(),
    };
  }

  private toChapterItem(ch: ChapterWithScopes): ChapterItem {
    return {
      id: ch.id,
      countryId: ch.countryId,
      code: ch.code,
      name: ch.name,
      status: ch.status as ChapterLifecycleStatus,
      createdAt: ch.createdAt.toISOString(),
      updatedAt: ch.updatedAt.toISOString(),
      ...(ch._count ? { scopeCount: ch._count.scopes } : {}),
      ...(ch.scopes ? { scopes: ch.scopes.map((s) => this.toScopeItem(s)) } : {}),
    };
  }

  private async loadAndVerifyChapterAccess(
    ctx: RequestSecurityContext,
    chapterId: string,
  ): Promise<Chapter & { scopes: Array<ChapterScope & { location: Location }> }> {
    const chapter = await this.prisma.runInContext(
      {
        countryId: ctx.countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'LOCAL_COORDINATOR'),
        allowSensitiveInclusion: false,
      },
      (tx) =>
        tx.chapter.findUnique({
          where: { id: chapterId },
          include: {
            scopes: {
              include: { location: true },
              orderBy: { createdAt: 'asc' },
            },
            coordinatorAssignments: {
              where: { personId: ctx.personId, status: 'ACTIVE' },
              select: { id: true },
            },
          },
        }),
    );

    if (!chapter) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Chapter was not found',
      });
    }

    assertEntityCountryAccess(ctx, chapter.countryId);

    if (this.isCoordinatorRestricted(ctx)) {
      const assignedDirectly = chapter.coordinatorAssignments.length > 0;
      const overlapsLocality = chapter.scopes.some((s) =>
        ctx.localityScopeIds.includes(s.locationId),
      );
      if (!assignedDirectly && !overlapsLocality) {
        throw new ForbiddenException({
          errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
          message: 'You are not authorized for this chapter',
        });
      }
    }

    return chapter;
  }

  private async validateScopeLocationsForCountry(
    tx: Prisma.TransactionClient,
    countryId: string,
    locationIds: string[],
  ): Promise<void> {
    if (locationIds.length === 0) {
      return;
    }

    if (new Set(locationIds).size !== locationIds.length) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Duplicate locationIds are not permitted in chapter scope',
      });
    }

    const locations = await tx.location.findMany({
      where: { id: { in: locationIds } },
      select: { id: true, countryId: true },
    });

    if (locations.length !== locationIds.length) {
      throw new BadRequestException({
        errorCode: ErrorCode.BAD_REQUEST,
        message: 'One or more scope locations do not exist',
      });
    }

    const crossCountry = locations.find((l) => l.countryId !== countryId);
    if (crossCountry) {
      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: 'Chapter scopes must belong to the same country as the chapter',
      });
    }
  }

  async listChapters(
    ctx: RequestSecurityContext,
    query: ListChaptersQueryDto,
  ): Promise<PaginatedResult<ChapterItem>> {
    const targetCountryId = resolveAuthoritativeCountryId(ctx, query.countryId);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const sortOrder = query.sortOrder === 'desc' ? 'desc' : 'asc';

    const where: Prisma.ChapterWhereInput = {
      countryId: targetCountryId,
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

    if (this.isCoordinatorRestricted(ctx)) {
      where.AND = [
        {
          OR: [
            { coordinatorAssignments: { some: { personId: ctx.personId, status: 'ACTIVE' } } },
            { scopes: { some: { locationId: { in: ctx.localityScopeIds } } } },
          ],
        },
      ];
    }

    const [total, items] = await this.prisma.runInContext(
      {
        countryId: targetCountryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'LOCAL_COORDINATOR'),
        allowSensitiveInclusion: false,
      },
      (tx) =>
        Promise.all([
          tx.chapter.count({ where }),
          tx.chapter.findMany({
            where,
            include: { _count: { select: { scopes: true } } },
            orderBy: [{ name: sortOrder }],
            skip: (page - 1) * limit,
            take: limit,
          }),
        ]),
    );

    return {
      items: items.map((c) => this.toChapterItem(c)),
      ...buildPaginationMeta(total, page, limit),
    };
  }

  async getChapterById(ctx: RequestSecurityContext, chapterId: string): Promise<ChapterItem> {
    const chapter = await this.loadAndVerifyChapterAccess(ctx, chapterId);
    return this.toChapterItem(chapter);
  }

  async getChapterScopes(
    ctx: RequestSecurityContext,
    chapterId: string,
  ): Promise<ChapterScopeItem[]> {
    const chapter = await this.loadAndVerifyChapterAccess(ctx, chapterId);
    return chapter.scopes.map((s) => this.toScopeItem(s));
  }

  async createChapter(
    ctx: RequestSecurityContext,
    dto: CreateChapterDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<ChapterItem> {
    const targetCountryId = resolveAuthoritativeCountryId(ctx, dto.countryId);
    const normalizedCode = dto.code.trim().toUpperCase();
    const initialLocations = dto.locationIds ?? [];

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

        await this.validateScopeLocationsForCountry(tx, targetCountryId, initialLocations);

        try {
          const created = await tx.chapter.create({
            data: {
              countryId: targetCountryId,
              code: normalizedCode,
              name: dto.name.trim(),
              status: dto.status ?? 'ACTIVE',
            },
          });

          if (initialLocations.length > 0) {
            await tx.chapterScope.createMany({
              data: initialLocations.map((locationId) => ({
                countryId: targetCountryId,
                chapterId: created.id,
                locationId,
              })),
            });
          }

          await this.auditService.recordEvent(
            {
              actorPersonId: ctx.personId,
              actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
              action: 'CHAPTER_CREATED',
              countryId: targetCountryId,
              objectType: 'Chapter',
              objectId: created.id,
              reason: `Created chapter ${created.code}`,
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              afterState: {
                code: created.code,
                name: created.name,
                status: created.status,
                locationIds: initialLocations,
              },
              critical: true,
            },
            tx,
          );

          const full = await tx.chapter.findUniqueOrThrow({
            where: { id: created.id },
            include: { scopes: { include: { location: true } } },
          });
          return this.toChapterItem(full);
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message: `Chapter code '${normalizedCode}' already exists in this country`,
            });
          }
          throw error;
        }
      },
    );
  }

  async updateChapter(
    ctx: RequestSecurityContext,
    chapterId: string,
    dto: UpdateChapterDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<ChapterItem> {
    const existing = await this.loadAndVerifyChapterAccess(ctx, chapterId);
    const nextCode = dto.code ? dto.code.trim().toUpperCase() : existing.code;

    return this.prisma.runInContext(
      {
        countryId: existing.countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        try {
          const updated = await tx.chapter.update({
            where: { id: existing.id },
            data: {
              ...(dto.code !== undefined ? { code: nextCode } : {}),
              ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
              ...(dto.status !== undefined ? { status: dto.status } : {}),
            },
            include: { scopes: { include: { location: true } } },
          });

          await this.auditService.recordEvent(
            {
              actorPersonId: ctx.personId,
              actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
              action: 'CHAPTER_UPDATED',
              countryId: existing.countryId,
              objectType: 'Chapter',
              objectId: updated.id,
              reason: `Updated chapter ${updated.code}`,
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              beforeState: { code: existing.code, name: existing.name, status: existing.status },
              afterState: { code: updated.code, name: updated.name, status: updated.status },
              critical: true,
            },
            tx,
          );

          return this.toChapterItem(updated);
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message: `Chapter code '${nextCode}' already exists in this country`,
            });
          }
          throw error;
        }
      },
    );
  }

  async setChapterScopes(
    ctx: RequestSecurityContext,
    chapterId: string,
    locationIds: string[],
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<ChapterScopeItem[]> {
    const existing = await this.loadAndVerifyChapterAccess(ctx, chapterId);
    const previousLocationIds = existing.scopes.map((s) => s.locationId);

    return this.prisma.runInContext(
      {
        countryId: existing.countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await this.validateScopeLocationsForCountry(tx, existing.countryId, locationIds);

        await tx.chapterScope.deleteMany({
          where: { chapterId: existing.id },
        });

        if (locationIds.length > 0) {
          await tx.chapterScope.createMany({
            data: locationIds.map((locationId) => ({
              countryId: existing.countryId,
              chapterId: existing.id,
              locationId,
            })),
          });
        }

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
            action: 'CHAPTER_SCOPES_UPDATED',
            countryId: existing.countryId,
            objectType: 'Chapter',
            objectId: existing.id,
            reason: `Updated scope assignments for chapter ${existing.code}`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: { locationIds: previousLocationIds },
            afterState: { locationIds },
            critical: true,
          },
          tx,
        );

        const refreshed = await tx.chapterScope.findMany({
          where: { chapterId: existing.id },
          include: { location: true },
          orderBy: { createdAt: 'asc' },
        });
        return refreshed.map((s) => this.toScopeItem(s));
      },
    );
  }
}
