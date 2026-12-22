import {
  ForbiddenException,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { type Prisma, PrismaClient } from '@prisma/client';
import { StructuredLogger, safeErrorMessage } from '@gitpronet/shared';
import {
  type DatabaseSecurityContext,
  SecurityContextStore,
  deriveDatabaseContext,
} from '../common/context/security-context';

interface RolePrivilegeRow {
  current_user_name: string;
  rolsuper: boolean;
  rolbypassrls: boolean;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new StructuredLogger('gitpronet-api');
  private requiresLocalRoleSwitch = false;

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      this.logger.info('Connected to PostgreSQL via Prisma', undefined, 'PrismaService');
      await this.verifyRuntimeRolePrivileges();
    } catch (error) {
      if (process.env.NODE_ENV === 'production') {
        throw error;
      }
      // Allow non-production server startup so /health/database can report explicit 503 diagnostics
      this.logger.warn(
        'Initial PostgreSQL connection or role check failed; database health endpoint will report unavailable until DB is reachable',
        { error: safeErrorMessage(error) },
        'PrismaService',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async verifyRuntimeRolePrivileges(): Promise<void> {
    const rows = await this.$queryRaw<RolePrivilegeRow[]>`
      SELECT
        current_user AS current_user_name,
        r.rolsuper,
        r.rolbypassrls
      FROM pg_roles r
      WHERE r.rolname = current_user
    `;
    const roleInfo = rows[0];
    if (!roleInfo) {
      throw new Error('Unable to inspect PostgreSQL runtime role privileges');
    }

    if (roleInfo.rolsuper || roleInfo.rolbypassrls) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error(
          `Refusing to run API in production with privileged PostgreSQL role '${roleInfo.current_user_name}' (rolsuper=${roleInfo.rolsuper}, rolbypassrls=${roleInfo.rolbypassrls}). Configure DATABASE_URL with a LOGIN NOSUPERUSER NOBYPASSRLS role.`,
        );
      }
      this.requiresLocalRoleSwitch = true;
      this.logger.warn(
        'Connected with privileged PostgreSQL role in non-production; runInContext will switch to gitpronet_app locally per transaction',
        { role: roleInfo.current_user_name },
        'PrismaService',
      );
    } else {
      this.requiresLocalRoleSwitch = false;
      this.logger.info(
        'Verified non-superuser NOBYPASSRLS runtime database role',
        { role: roleInfo.current_user_name },
        'PrismaService',
      );
    }
  }

  async runInContext<T>(
    context: DatabaseSecurityContext,
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { requireActiveCountry?: boolean },
  ): Promise<T> {
    if (!context || !context.role || context.role.trim().length === 0) {
      throw new ForbiddenException('Missing database security context');
    }

    if (options?.requireActiveCountry && !context.countryId && context.role !== 'GLOBAL_ADMIN') {
      throw new ForbiddenException('Active country context is required for this operation');
    }

    if (
      context.role === 'SELF_COUNTRY_DISCOVERY' &&
      (!context.personId || !UUID_REGEX.test(context.personId))
    ) {
      throw new ForbiddenException(
        'Valid authenticated personId is required for SELF_COUNTRY_DISCOVERY',
      );
    }

    return this.$transaction(async (tx) => {
      if (this.requiresLocalRoleSwitch) {
        try {
          await tx.$executeRawUnsafe('SET LOCAL ROLE "gitpronet_app"');
        } catch (error) {
          throw new ForbiddenException(
            `Failed to enforce NOBYPASSRLS database role for transaction: ${safeErrorMessage(error)}`,
          );
        }
      }

      // Double-check effective role inside transaction cannot bypass RLS
      const effectiveRows = await tx.$queryRaw<Array<{ rolbypassrls: boolean; rolsuper: boolean }>>`
        SELECT r.rolbypassrls, r.rolsuper
        FROM pg_roles r
        WHERE r.rolname = current_user
      `;
      const effective = effectiveRows[0];
      if (!effective || effective.rolsuper || effective.rolbypassrls) {
        throw new ForbiddenException(
          'Database transaction role cannot bypass Row-Level Security; operation rejected',
        );
      }

      await tx.$executeRaw`
        SELECT
          set_config('app.current_country_id', ${context.countryId ?? ''}, true),
          set_config('app.current_person_id', ${context.personId ?? ''}, true),
          set_config('app.current_role', ${context.role}, true),
          set_config('app.allow_sensitive_inclusion', ${context.allowSensitiveInclusion ? 'true' : 'false'}, true),
          set_config('app.audit_write_system', ${context.allowSystemAuditWrite ? 'true' : 'false'}, true)
      `;

      return callback(tx);
    });
  }

  /**
   * Executes a read-only membership lookup strictly scoped to a single
   * server-verified Person ID before an active country context exists.
   * Backed by PostgreSQL policy `rls_memberships_self_person_select`.
   */
  async runForPersonCountryDiscovery<T>(
    personId: string,
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!personId || !UUID_REGEX.test(personId)) {
      throw new ForbiddenException('Valid authenticated personId is required');
    }

    return this.runInContext(
      {
        countryId: null,
        personId,
        role: 'SELF_COUNTRY_DISCOVERY',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: false,
      },
      callback,
    );
  }

  async runForCurrentRequest<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { requireActiveCountry?: boolean; allowSystemAuditWrite?: boolean },
  ): Promise<T> {
    const requestContext = SecurityContextStore.get();
    if (!requestContext) {
      throw new ForbiddenException('Authenticated security context is required');
    }
    const dbContext = deriveDatabaseContext(requestContext, {
      allowSystemAuditWrite: options?.allowSystemAuditWrite,
    });
    return this.runInContext(dbContext, callback, {
      requireActiveCountry: options?.requireActiveCountry,
    });
  }
}
