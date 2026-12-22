import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Location, Prisma } from '@prisma/client';
import {
  type LocationHierarchyLevel,
  type LocationItem,
  type LocationTreeNode,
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
  type CreateLocationDto,
  type ListLocationsQueryDto,
  type UpdateLocationDto,
} from './locations.dto';

@Injectable()
export class LocationsService {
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

  private toLocationItem(loc: Location & { parent?: { name: string } | null }): LocationItem {
    return {
      id: loc.id,
      countryId: loc.countryId,
      parentId: loc.parentId,
      level: loc.level as unknown as LocationHierarchyLevel,
      code: loc.code,
      name: loc.name,
      isActive: loc.isActive,
      createdAt: loc.createdAt.toISOString(),
      updatedAt: loc.updatedAt.toISOString(),
      ...(loc.parent !== undefined ? { parentName: loc.parent?.name ?? null } : {}),
    };
  }

  private async loadAndVerifyLocationAccess(
    ctx: RequestSecurityContext,
    locationId: string,
  ): Promise<Location & { parent?: { name: string } | null }> {
    const existing = await this.prisma.location.findUnique({
      where: { id: locationId },
      include: { parent: { select: { name: true } } },
    });

    if (!existing) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Location was not found',
      });
    }

    assertEntityCountryAccess(ctx, existing.countryId);

    if (this.isCoordinatorRestricted(ctx) && !ctx.localityScopeIds.includes(existing.id)) {
      throw new ForbiddenException({
        errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
        message: 'You are not authorized for this locality',
      });
    }

    return existing;
  }

  async listLocations(
    ctx: RequestSecurityContext,
    query: ListLocationsQueryDto,
  ): Promise<PaginatedResult<LocationItem>> {
    const targetCountryId = resolveAuthoritativeCountryId(ctx, query.countryId);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const sortOrder = query.sortOrder === 'desc' ? 'desc' : 'asc';

    const where: Prisma.LocationWhereInput = {
      countryId: targetCountryId,
      ...(query.parentId ? { parentId: query.parentId } : {}),
      ...(query.level ? { level: query.level } : {}),
      ...(typeof query.isActive === 'boolean' ? { isActive: query.isActive } : {}),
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
      where.id = { in: ctx.localityScopeIds };
    }

    return this.prisma.runInContext(
      {
        countryId: targetCountryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'AUTHENTICATED_USER'),
        allowSensitiveInclusion: false,
      },
      async (tx) => {
        const [total, items] = await Promise.all([
          tx.location.count({ where }),
          tx.location.findMany({
            where,
            include: { parent: { select: { name: true } } },
            orderBy: [{ level: 'asc' }, { name: sortOrder }],
            skip: (page - 1) * limit,
            take: limit,
          }),
        ]);

        return {
          items: items.map((item) => this.toLocationItem(item)),
          ...buildPaginationMeta(total, page, limit),
        };
      },
    );
  }

  async getLocationById(ctx: RequestSecurityContext, locationId: string): Promise<LocationItem> {
    const existing = await this.loadAndVerifyLocationAccess(ctx, locationId);
    return this.toLocationItem(existing);
  }

  async getChildren(ctx: RequestSecurityContext, locationId: string): Promise<LocationItem[]> {
    const parent = await this.loadAndVerifyLocationAccess(ctx, locationId);

    const where: Prisma.LocationWhereInput = {
      countryId: parent.countryId,
      parentId: parent.id,
    };

    if (this.isCoordinatorRestricted(ctx)) {
      where.id = { in: ctx.localityScopeIds };
    }

    const children = await this.prisma.location.findMany({
      where,
      include: { parent: { select: { name: true } } },
      orderBy: [{ level: 'asc' }, { name: 'asc' }],
    });

    return children.map((c) => this.toLocationItem(c));
  }

  async getDescendants(ctx: RequestSecurityContext, locationId: string): Promise<LocationItem[]> {
    const root = await this.loadAndVerifyLocationAccess(ctx, locationId);

    const closures = await this.prisma.runInContext(
      {
        countryId: root.countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'LOCAL_COORDINATOR'),
        allowSensitiveInclusion: false,
      },
      (tx) =>
        tx.locationClosure.findMany({
          where: {
            countryId: root.countryId,
            ancestorId: root.id,
            depth: { gt: 0 },
          },
          include: {
            descendant: {
              include: { parent: { select: { name: true } } },
            },
          },
          orderBy: [{ depth: 'asc' }],
        }),
    );

    const filtered = this.isCoordinatorRestricted(ctx)
      ? closures.filter((c) => ctx.localityScopeIds.includes(c.descendantId))
      : closures;

    return filtered.map((c) => this.toLocationItem(c.descendant));
  }

  async getLocationTree(
    ctx: RequestSecurityContext,
    countryId: string,
  ): Promise<LocationTreeNode[]> {
    assertEntityCountryAccess(ctx, countryId);

    const country = await this.prisma.country.findUnique({ where: { id: countryId } });
    if (!country) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Country was not found',
      });
    }

    const where: Prisma.LocationWhereInput = { countryId };
    if (this.isCoordinatorRestricted(ctx)) {
      where.id = { in: ctx.localityScopeIds };
    }

    const locations = await this.prisma.location.findMany({
      where,
      orderBy: [{ level: 'asc' }, { name: 'asc' }],
    });

    const nodeMap = new Map<string, LocationTreeNode>();
    for (const loc of locations) {
      nodeMap.set(loc.id, {
        ...this.toLocationItem(loc),
        children: [],
      });
    }

    const roots: LocationTreeNode[] = [];
    for (const loc of locations) {
      const node = nodeMap.get(loc.id)!;
      if (loc.parentId && nodeMap.has(loc.parentId)) {
        nodeMap.get(loc.parentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  async createLocation(
    ctx: RequestSecurityContext,
    dto: CreateLocationDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<LocationItem> {
    const targetCountryId = resolveAuthoritativeCountryId(ctx, dto.countryId);
    const normalizedCode = dto.code.trim().toUpperCase();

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

        // Lock country's locations deterministically to prevent concurrent hierarchy races
        await tx.$executeRaw`
          SELECT "id" FROM "locations" WHERE "country_id" = ${targetCountryId}::uuid ORDER BY "id" FOR UPDATE
        `;

        if (dto.parentId) {
          const parent = await tx.location.findUnique({ where: { id: dto.parentId } });
          if (!parent) {
            throw new BadRequestException({
              errorCode: ErrorCode.BAD_REQUEST,
              message: 'Parent location does not exist',
            });
          }
          if (parent.countryId !== targetCountryId) {
            throw new ForbiddenException({
              errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
              message: 'Parent location belongs to a different country',
            });
          }
        }

        try {
          const created = await tx.location.create({
            data: {
              countryId: targetCountryId,
              parentId: dto.parentId ?? null,
              level: dto.level,
              code: normalizedCode,
              name: dto.name.trim(),
              isActive: dto.isActive ?? true,
            },
            include: { parent: { select: { name: true } } },
          });

          await this.auditService.recordEvent(
            {
              actorPersonId: ctx.personId,
              actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
              action: 'LOCATION_CREATED',
              countryId: targetCountryId,
              objectType: 'Location',
              objectId: created.id,
              reason: `Created ${created.level} location ${created.code}`,
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              afterState: {
                code: created.code,
                name: created.name,
                level: created.level,
                parentId: created.parentId,
                isActive: created.isActive,
              },
              critical: true,
            },
            tx,
          );

          return this.toLocationItem(created);
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message: `Location code '${normalizedCode}' already exists at level ${dto.level} in this country`,
            });
          }
          throw error;
        }
      },
    );
  }

  async updateLocation(
    ctx: RequestSecurityContext,
    locationId: string,
    dto: UpdateLocationDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<LocationItem> {
    const existing = await this.loadAndVerifyLocationAccess(ctx, locationId);

    return this.prisma.runInContext(
      {
        countryId: existing.countryId,
        personId: ctx.personId,
        role: isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN'),
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const current = await tx.location.findUniqueOrThrow({ where: { id: existing.id } });

        if (dto.isActive === false && current.isActive) {
          const [activeChildren, activeCoordinators] = await Promise.all([
            tx.location.count({ where: { parentId: current.id, isActive: true } }),
            tx.coordinatorAssignment.count({
              where: { locationId: current.id, status: 'ACTIVE' },
            }),
          ]);
          if (activeChildren > 0 || activeCoordinators > 0) {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message:
                'Cannot deactivate location with active child locations or coordinator assignments',
              details: { activeChildren, activeCoordinators },
            });
          }
        }

        const nextCode = dto.code ? dto.code.trim().toUpperCase() : current.code;

        try {
          const updated = await tx.location.update({
            where: { id: current.id },
            data: {
              ...(dto.code !== undefined ? { code: nextCode } : {}),
              ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
              ...(dto.level !== undefined ? { level: dto.level } : {}),
              ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            },
            include: { parent: { select: { name: true } } },
          });

          const isDeactivating = dto.isActive === false && current.isActive;
          await this.auditService.recordEvent(
            {
              actorPersonId: ctx.personId,
              actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
              action: isDeactivating ? 'LOCATION_DEACTIVATED' : 'LOCATION_UPDATED',
              countryId: existing.countryId,
              objectType: 'Location',
              objectId: updated.id,
              reason: isDeactivating
                ? `Deactivated location ${updated.code}`
                : `Updated location ${updated.code}`,
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              beforeState: {
                code: current.code,
                name: current.name,
                level: current.level,
                isActive: current.isActive,
              },
              afterState: {
                code: updated.code,
                name: updated.name,
                level: updated.level,
                isActive: updated.isActive,
              },
              critical: true,
            },
            tx,
          );

          return this.toLocationItem(updated);
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message: `Location code '${nextCode}' already exists at this level in the country`,
            });
          }
          throw error;
        }
      },
    );
  }

  async moveLocation(
    ctx: RequestSecurityContext,
    locationId: string,
    newParentId: string | null,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<LocationItem> {
    const existing = await this.loadAndVerifyLocationAccess(ctx, locationId);

    if (newParentId === existing.id) {
      throw new BadRequestException({
        errorCode: ErrorCode.BAD_REQUEST,
        message: 'A location cannot be its own parent',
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
        // Lock all locations in this country in sorted ID order to serialize tree mutations
        // and guarantee concurrent moves cannot create cycles under READ COMMITTED.
        await tx.$executeRaw`
          SELECT "id" FROM "locations" WHERE "country_id" = ${existing.countryId}::uuid ORDER BY "id" FOR UPDATE
        `;

        const current = await tx.location.findUniqueOrThrow({ where: { id: existing.id } });

        if (newParentId !== null) {
          const newParent = await tx.location.findUnique({ where: { id: newParentId } });
          if (!newParent) {
            throw new NotFoundException({
              errorCode: ErrorCode.NOT_FOUND,
              message: 'Target parent location was not found',
            });
          }
          if (newParent.countryId !== existing.countryId) {
            throw new ForbiddenException({
              errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
              message: 'Cannot move location under a parent belonging to another country',
            });
          }

          // Reject if newParent is currently inside the moved location's descendant subtree
          const cycleClosure = await tx.locationClosure.findFirst({
            where: {
              countryId: existing.countryId,
              ancestorId: existing.id,
              descendantId: newParentId,
            },
          });
          if (cycleClosure) {
            throw new BadRequestException({
              errorCode: ErrorCode.BAD_REQUEST,
              message: 'Circular geographic hierarchy is not permitted',
            });
          }
        }

        const updated = await tx.location.update({
          where: { id: current.id },
          data: { parentId: newParentId },
          include: { parent: { select: { name: true } } },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: ctx.roleCodes[0] ?? 'COUNTRY_ADMIN',
            action: 'LOCATION_MOVED',
            countryId: existing.countryId,
            objectType: 'Location',
            objectId: updated.id,
            reason: `Moved location ${updated.code} under new parent`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: { parentId: current.parentId },
            afterState: { parentId: updated.parentId },
            critical: true,
          },
          tx,
        );

        return this.toLocationItem(updated);
      },
    );
  }
}
