import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import { StructuredLogger, redactSensitiveMetadata, safeErrorMessage } from '@gitpronet/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface RecordAuditEventInput {
  actorPersonId?: string | null;
  actorRole?: string | null;
  action: string;
  countryId?: string | null;
  objectType: string;
  objectId: string;
  reason?: string | null;
  requestId?: string | null;
  ipHash?: string | null;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  critical?: boolean;
}

@Injectable()
export class AuditService {
  private readonly logger = new StructuredLogger('gitpronet-api');

  constructor(private readonly prisma: PrismaService) {}

  async recordEvent(
    input: RecordAuditEventInput,
    txClient?: Prisma.TransactionClient,
  ): Promise<void> {
    const sanitizedBefore = input.beforeState
      ? (redactSensitiveMetadata(input.beforeState) as Prisma.InputJsonValue)
      : undefined;
    const sanitizedAfter = input.afterState
      ? (redactSensitiveMetadata(input.afterState) as Prisma.InputJsonValue)
      : undefined;

    const write = async (client: Prisma.TransactionClient) => {
      // Use createMany so PostgreSQL executes INSERT without RETURNING *,
      // avoiding SELECT RLS evaluation on global (country_id IS NULL) audit rows.
      await client.auditEvent.createMany({
        data: [
          {
            actorPersonId: input.actorPersonId ?? null,
            actorRole: input.actorRole ?? null,
            action: input.action,
            countryId: input.countryId ?? null,
            objectType: input.objectType,
            objectId: input.objectId,
            reason: input.reason ?? null,
            requestId: input.requestId ?? null,
            ipHash: input.ipHash ?? null,
            beforeState: sanitizedBefore,
            afterState: sanitizedAfter,
          },
        ],
      });
    };

    try {
      if (txClient) {
        if (!input.critical) {
          await txClient.$executeRawUnsafe('SAVEPOINT gitpronet_audit_sp');
          try {
            await write(txClient);
            await txClient.$executeRawUnsafe('RELEASE SAVEPOINT gitpronet_audit_sp');
          } catch (spError) {
            await txClient.$executeRawUnsafe('ROLLBACK TO SAVEPOINT gitpronet_audit_sp');
            throw spError;
          }
        } else {
          await write(txClient);
        }
        return;
      }

      await this.prisma.runInContext(
        {
          countryId: input.countryId ?? null,
          role: input.actorRole ?? 'SYSTEM_AUDIT',
          allowSensitiveInclusion: false,
          allowSystemAuditWrite: true,
        },
        write,
      );
    } catch (error) {
      this.logger.error(
        'Failed to record AuditEvent',
        {
          action: input.action,
          objectType: input.objectType,
          objectId: input.objectId,
          requestId: input.requestId ?? undefined,
          error: safeErrorMessage(error),
        },
        'AuditService',
      );
      if (input.critical) {
        throw error;
      }
    }
  }
}
