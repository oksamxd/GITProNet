import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as net from 'net';
import * as path from 'path';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { WorkerEnv } from '@gitpronet/config';
import { type StructuredLogger, safeErrorMessage } from '@gitpronet/shared';

export interface WorkerExecutionContext {
  countryId: string | null;
  role: string;
  allowSensitiveInclusion?: boolean;
  allowSystemAuditWrite?: boolean;
}

export class WorkerRunner {
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private isStopping = false;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: WorkerEnv,
    private readonly logger: StructuredLogger,
  ) {}

  async start(): Promise<void> {
    this.logger.info(
      'Starting GITProNet background worker',
      {
        workerId: this.env.WORKER_ID,
        pollIntervalMs: this.env.WORKER_POLL_INTERVAL_MS,
        heartbeatIntervalMs: this.env.WORKER_HEARTBEAT_INTERVAL_MS,
      },
      'WorkerRunner',
    );

    try {
      await this.prisma.$connect();
      await this.verifyRuntimeRolePrivileges();
      await this.recordHeartbeat('RUNNING');
    } catch (error) {
      if (
        this.env.NODE_ENV === 'production' &&
        error instanceof Error &&
        error.message.includes('NOBYPASSRLS')
      ) {
        throw error;
      }
      this.logger.warn(
        'Initial PostgreSQL connection or heartbeat failed; worker will retry on interval',
        { workerId: this.env.WORKER_ID, error: safeErrorMessage(error) },
        'WorkerRunner',
      );
    }

    this.heartbeatTimer = setInterval(() => {
      void this.recordHeartbeat('RUNNING');
    }, this.env.WORKER_HEARTBEAT_INTERVAL_MS);

    this.pollTimer = setInterval(() => {
      void this.pollOutboxTick();
    }, this.env.WORKER_POLL_INTERVAL_MS);
  }

  async recordHeartbeat(status: 'RUNNING' | 'STOPPED'): Promise<void> {
    const now = new Date();
    try {
      await this.prisma.workerHeartbeat.upsert({
        where: { id: this.env.WORKER_ID },
        update: {
          status,
          lastHeartbeatAt: now,
          metadata: {
            pid: process.pid,
            environment: this.env.NODE_ENV,
            nodeVersion: process.version,
          },
        },
        create: {
          id: this.env.WORKER_ID,
          status,
          lastHeartbeatAt: now,
          metadata: {
            pid: process.pid,
            environment: this.env.NODE_ENV,
            nodeVersion: process.version,
          },
        },
      });
    } catch (error) {
      this.logger.error(
        'Failed to record worker heartbeat',
        { workerId: this.env.WORKER_ID, status, error: safeErrorMessage(error) },
        'WorkerRunner',
      );
    }
  }

  async pollOutboxTick(): Promise<void> {
    if (this.isStopping) {
      return;
    }

    try {
      const pendingEvents = await this.prisma.outboxEvent.findMany({
        where: {
          eventType: {
            in: [
              'REGISTRATION_DOCUMENT_SCAN_REQUESTED',
              'REGISTRATION_DOCUMENT_DELETE_REQUESTED',
              'MEMBER_PHOTO_SCAN_REQUESTED',
              'MEMBER_PHOTO_DELETE_REQUESTED',
            ],
          },
          status: 'PENDING',
          nextRetryAt: { lte: new Date() },
        },
        orderBy: { createdAt: 'asc' },
        take: 10,
        select: {
          id: true,
          eventType: true,
          countryId: true,
          aggregateId: true,
          payload: true,
          attempts: true,
          maxAttempts: true,
        },
      });

      for (const evt of pendingEvents) {
        if (this.isStopping) {
          break;
        }
        if (!evt.countryId) {
          this.logger.warn(
            'Skipping outbox document job without countryId (fail-closed)',
            { outboxEventId: evt.id, eventType: evt.eventType },
            'WorkerRunner',
          );
          continue;
        }
        if (evt.eventType === 'REGISTRATION_DOCUMENT_DELETE_REQUESTED') {
          await this.processDocumentDeleteOutboxEvent(evt.id, evt.countryId);
        } else if (evt.eventType === 'MEMBER_PHOTO_DELETE_REQUESTED') {
          await this.processMemberPhotoDeleteOutboxEvent(evt.id, evt.countryId);
        } else if (evt.eventType === 'MEMBER_PHOTO_SCAN_REQUESTED') {
          await this.processMemberPhotoScanOutboxEvent(evt.id, evt.countryId);
        } else {
          await this.processDocumentScanOutboxEvent(evt.id, evt.countryId);
        }
      }

      this.logger.debug('Outbox poll tick completed', {
        workerId: this.env.WORKER_ID,
        processedCandidates: pendingEvents.length,
      });
    } catch (error) {
      this.logger.error(
        'Outbox poll tick failed',
        { workerId: this.env.WORKER_ID, error: safeErrorMessage(error) },
        'WorkerRunner',
      );
    }
  }

  async processDocumentScanOutboxEvent(outboxEventId: string, countryId: string): Promise<void> {
    await this.runWithExecutionContext(
      {
        countryId,
        role: 'WORKER_SYSTEM',
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{
            id: string;
            aggregate_id: string | null;
            payload: Prisma.JsonValue;
            attempts: number;
            max_attempts: number;
          }>
        >`
          SELECT id, aggregate_id, payload, attempts, max_attempts
          FROM outbox_events
          WHERE id = ${outboxEventId}::uuid
            AND status = 'PENDING'
            AND next_retry_at <= NOW()
          FOR UPDATE SKIP LOCKED
        `;

        const eventRow = locked[0];
        if (!eventRow) {
          return;
        }

        const payload =
          eventRow.payload &&
          typeof eventRow.payload === 'object' &&
          !Array.isArray(eventRow.payload)
            ? (eventRow.payload as Record<string, unknown>)
            : {};
        const documentId =
          typeof payload.documentId === 'string'
            ? payload.documentId
            : (eventRow.aggregate_id ?? '');

        if (!documentId) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'DEAD_LETTER',
              lastError: 'Missing documentId in REGISTRATION_DOCUMENT_SCAN_REQUESTED payload',
              processedAt: new Date(),
            },
          });
          return;
        }

        const doc = await tx.registrationDocument.findUnique({
          where: { id: documentId },
          select: {
            id: true,
            countryId: true,
            storageBucket: true,
            storageKey: true,
            uploadStatus: true,
            sha256: true,
            scanStatus: true,
          },
        });

        if (!doc || doc.countryId !== countryId) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'DEAD_LETTER',
              lastError: 'Registration document not found inside country scope',
              processedAt: new Date(),
            },
          });
          return;
        }

        const expectedSha = typeof payload.sha256 === 'string' ? payload.sha256 : null;
        if (
          doc.uploadStatus !== 'UPLOADED' ||
          (expectedSha && doc.sha256 && doc.sha256 !== expectedSha)
        ) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'PROCESSED',
              attempts: eventRow.attempts + 1,
              lastError: 'Skipped stale scan job for non-active or superseded document',
              processedAt: new Date(),
            },
          });
          return;
        }

        if (this.env.MALWARE_SCANNER_PROVIDER === 'none') {
          const nextAttempts = eventRow.attempts + 1;
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              attempts: nextAttempts,
              status: nextAttempts >= eventRow.max_attempts ? 'FAILED' : 'PENDING',
              nextRetryAt: new Date(Date.now() + 60_000),
              lastError:
                'Malware scanner provider is unconfigured (none); document remains PENDING_SCAN',
            },
          });
          return;
        }

        const objectBuffer = await this.readDocumentBytes(doc.storageKey, doc.storageBucket);
        if (!objectBuffer) {
          await tx.registrationDocument.update({
            where: { id: doc.id },
            data: {
              scanStatus: 'SCAN_FAILED',
              scanEngine: this.env.MALWARE_SCANNER_PROVIDER,
              scanDetails: 'Unable to read stored registration document bytes for malware scan',
              scannedAt: new Date(),
            },
          });
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'FAILED',
              attempts: eventRow.attempts + 1,
              lastError: 'Unable to read stored registration document bytes for malware scan',
              processedAt: new Date(),
            },
          });
          return;
        }

        const scanResult = await this.scanWithClamAv(objectBuffer);
        await tx.registrationDocument.update({
          where: { id: doc.id },
          data: {
            scanStatus: scanResult.status,
            scanEngine: 'clamav',
            scanDetails: scanResult.details.slice(0, 512),
            scannedAt: new Date(),
          },
        });

        await tx.outboxEvent.update({
          where: { id: eventRow.id },
          data: {
            status: 'PROCESSED',
            attempts: eventRow.attempts + 1,
            processedAt: new Date(),
            lastError: scanResult.status === 'SCAN_FAILED' ? scanResult.details : null,
          },
        });
      },
    );
  }

  async processDocumentDeleteOutboxEvent(outboxEventId: string, countryId: string): Promise<void> {
    await this.runWithExecutionContext(
      {
        countryId,
        role: 'WORKER_SYSTEM',
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{
            id: string;
            aggregate_id: string | null;
            payload: Prisma.JsonValue;
            attempts: number;
            max_attempts: number;
          }>
        >`
          SELECT id, aggregate_id, payload, attempts, max_attempts
          FROM outbox_events
          WHERE id = ${outboxEventId}::uuid
            AND event_type = 'REGISTRATION_DOCUMENT_DELETE_REQUESTED'
            AND status = 'PENDING'
            AND next_retry_at <= NOW()
          FOR UPDATE SKIP LOCKED
        `;

        const eventRow = locked[0];
        if (!eventRow) {
          return;
        }

        const payload =
          eventRow.payload &&
          typeof eventRow.payload === 'object' &&
          !Array.isArray(eventRow.payload)
            ? (eventRow.payload as Record<string, unknown>)
            : {};
        const documentId =
          typeof payload.documentId === 'string'
            ? payload.documentId
            : (eventRow.aggregate_id ?? '');

        if (!documentId) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'DEAD_LETTER',
              lastError: 'Missing documentId in REGISTRATION_DOCUMENT_DELETE_REQUESTED payload',
              processedAt: new Date(),
            },
          });
          return;
        }

        const doc = await tx.registrationDocument.findUnique({
          where: { id: documentId },
          select: {
            id: true,
            countryId: true,
            storageBucket: true,
            storageKey: true,
            uploadStatus: true,
            documentType: true,
          },
        });

        if (!doc || doc.countryId !== countryId || doc.uploadStatus !== 'DELETED') {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'DEAD_LETTER',
              lastError:
                'Document not found in country scope or uploadStatus is not DELETED; purge aborted',
              processedAt: new Date(),
            },
          });
          return;
        }

        const bucket =
          typeof payload.storageBucket === 'string' && payload.storageBucket.length > 0
            ? payload.storageBucket
            : doc.storageBucket;

        try {
          await this.deleteStoredObject(doc.storageKey, bucket);
        } catch (error) {
          const nextAttempts = eventRow.attempts + 1;
          const retryDelayMs = Math.min(300_000, 15_000 * Math.pow(2, eventRow.attempts));
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              attempts: nextAttempts,
              status: nextAttempts >= eventRow.max_attempts ? 'FAILED' : 'PENDING',
              nextRetryAt: new Date(Date.now() + retryDelayMs),
              lastError: safeErrorMessage(error).slice(0, 512),
            },
          });
          return;
        }

        const now = new Date();
        await tx.outboxEvent.update({
          where: { id: eventRow.id },
          data: {
            status: 'PROCESSED',
            attempts: eventRow.attempts + 1,
            processedAt: now,
            lastError: null,
          },
        });

        await tx.auditEvent.createMany({
          data: [
            {
              actorPersonId: null,
              actorRole: 'WORKER_SYSTEM',
              action: 'REGISTRATION_DOCUMENT_PURGED',
              countryId,
              objectType: 'RegistrationDocument',
              objectId: doc.id,
              reason: `Physically deleted object for soft-deleted document ${doc.documentType}`,
              afterState: {
                storageBucket: bucket,
                storageKey: doc.storageKey,
              },
            },
          ],
        });
      },
    );
  }

  async processMemberPhotoScanOutboxEvent(outboxEventId: string, countryId: string): Promise<void> {
    await this.runWithExecutionContext(
      {
        countryId,
        role: 'WORKER_SYSTEM',
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{
            id: string;
            aggregate_id: string | null;
            payload: Prisma.JsonValue;
            attempts: number;
            max_attempts: number;
          }>
        >`
          SELECT id, aggregate_id, payload, attempts, max_attempts
          FROM outbox_events
          WHERE id = ${outboxEventId}::uuid
            AND event_type = 'MEMBER_PHOTO_SCAN_REQUESTED'
            AND status = 'PENDING'
            AND next_retry_at <= NOW()
          FOR UPDATE SKIP LOCKED
        `;

        const eventRow = locked[0];
        if (!eventRow) {
          return;
        }

        const payload =
          eventRow.payload &&
          typeof eventRow.payload === 'object' &&
          !Array.isArray(eventRow.payload)
            ? (eventRow.payload as Record<string, unknown>)
            : {};
        const photoId =
          typeof payload.photoId === 'string' ? payload.photoId : (eventRow.aggregate_id ?? '');

        if (!photoId) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'DEAD_LETTER',
              lastError: 'Missing photoId in MEMBER_PHOTO_SCAN_REQUESTED payload',
              processedAt: new Date(),
            },
          });
          return;
        }

        const photo = await tx.memberProfilePhoto.findUnique({
          where: { id: photoId },
          select: {
            id: true,
            membershipId: true,
            countryId: true,
            storageBucket: true,
            storageKey: true,
            uploadStatus: true,
            scanStatus: true,
            sha256: true,
            createdAt: true,
            deletedAt: true,
          },
        });

        if (!photo || photo.countryId !== countryId) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'DEAD_LETTER',
              lastError: 'Member profile photo not found inside country scope',
              processedAt: new Date(),
            },
          });
          return;
        }

        await tx.$executeRaw`
          SELECT "id" FROM "public"."memberships"
          WHERE "id" = ${photo.membershipId}::uuid FOR UPDATE
        `;

        const expectedSha = typeof payload.sha256 === 'string' ? payload.sha256 : null;
        if (
          photo.uploadStatus !== 'UPLOADED' ||
          photo.scanStatus !== 'PENDING_SCAN' ||
          photo.deletedAt !== null ||
          (expectedSha && photo.sha256 && photo.sha256 !== expectedSha)
        ) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'PROCESSED',
              attempts: eventRow.attempts + 1,
              lastError: 'Skipped stale scan job for inactive, scanned, or deleted photo',
              processedAt: new Date(),
            },
          });
          return;
        }

        if (this.env.MALWARE_SCANNER_PROVIDER === 'none') {
          const nextAttempts = eventRow.attempts + 1;
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              attempts: nextAttempts,
              status: nextAttempts >= eventRow.max_attempts ? 'FAILED' : 'PENDING',
              nextRetryAt: new Date(Date.now() + 60_000),
              lastError:
                'Malware scanner provider is unconfigured (none); photo remains PENDING_SCAN',
            },
          });
          return;
        }

        const objectBuffer = await this.readDocumentBytes(photo.storageKey, photo.storageBucket);
        if (!objectBuffer) {
          await tx.memberProfilePhoto.update({
            where: { id: photo.id },
            data: {
              scanStatus: 'SCAN_FAILED',
              scanEngine: this.env.MALWARE_SCANNER_PROVIDER,
              scanDetails: 'Unable to read stored member photo bytes for malware scan',
              scannedAt: new Date(),
              isCurrent: false,
            },
          });
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'FAILED',
              attempts: eventRow.attempts + 1,
              lastError: 'Unable to read stored member photo bytes for malware scan',
              processedAt: new Date(),
            },
          });
          return;
        }

        const actualSha256 = crypto.createHash('sha256').update(objectBuffer).digest('hex');
        if (photo.sha256 && actualSha256 !== photo.sha256.toLowerCase()) {
          await tx.memberProfilePhoto.update({
            where: { id: photo.id },
            data: {
              scanStatus: 'SCAN_FAILED',
              scanEngine: 'sha256-guard',
              scanDetails: 'Stored member photo checksum changed prior to malware scan',
              scannedAt: new Date(),
              isCurrent: false,
            },
          });
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'FAILED',
              attempts: eventRow.attempts + 1,
              lastError: 'Stored member photo checksum mismatch before malware scan',
              processedAt: new Date(),
            },
          });
          return;
        }

        const isValidImage =
          (objectBuffer.length >= 3 &&
            objectBuffer[0] === 0xff &&
            objectBuffer[1] === 0xd8 &&
            objectBuffer[2] === 0xff) ||
          (objectBuffer.length >= 4 &&
            objectBuffer[0] === 0x89 &&
            objectBuffer[1] === 0x50 &&
            objectBuffer[2] === 0x4e &&
            objectBuffer[3] === 0x47) ||
          (objectBuffer.length >= 12 &&
            objectBuffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
            objectBuffer.subarray(8, 12).toString('ascii') === 'WEBP');
        if (!isValidImage) {
          await tx.memberProfilePhoto.update({
            where: { id: photo.id },
            data: {
              scanStatus: 'SCAN_FAILED',
              scanEngine: 'magic-bytes-guard',
              scanDetails: 'Stored member photo bytes failed image signature check before scan',
              scannedAt: new Date(),
              isCurrent: false,
            },
          });
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'FAILED',
              attempts: eventRow.attempts + 1,
              lastError: 'Stored member photo bytes failed image signature check before scan',
              processedAt: new Date(),
            },
          });
          return;
        }

        const scanResult = await this.scanWithClamAv(objectBuffer);
        const newerCurrent = await tx.memberProfilePhoto.findFirst({
          where: {
            membershipId: photo.membershipId,
            isCurrent: true,
            id: { not: photo.id },
            createdAt: { gt: photo.createdAt },
          },
          select: { id: true },
        });

        const shouldPromoteCurrent = scanResult.status === 'CLEAN' && !newerCurrent;
        if (shouldPromoteCurrent) {
          await tx.memberProfilePhoto.updateMany({
            where: {
              membershipId: photo.membershipId,
              isCurrent: true,
              id: { not: photo.id },
            },
            data: {
              isCurrent: false,
              uploadStatus: 'SUPERSEDED',
            },
          });
        }

        await tx.memberProfilePhoto.update({
          where: { id: photo.id },
          data: {
            scanStatus: scanResult.status,
            scanEngine: 'clamav',
            scanDetails: scanResult.details.slice(0, 512),
            scannedAt: new Date(),
            isCurrent: shouldPromoteCurrent,
            ...(scanResult.status === 'CLEAN' && newerCurrent
              ? { uploadStatus: 'SUPERSEDED' }
              : {}),
          },
        });

        await tx.outboxEvent.update({
          where: { id: eventRow.id },
          data: {
            status: 'PROCESSED',
            attempts: eventRow.attempts + 1,
            processedAt: new Date(),
            lastError: scanResult.status === 'SCAN_FAILED' ? scanResult.details : null,
          },
        });
      },
    );
  }

  async processMemberPhotoDeleteOutboxEvent(
    outboxEventId: string,
    countryId: string,
  ): Promise<void> {
    await this.runWithExecutionContext(
      {
        countryId,
        role: 'WORKER_SYSTEM',
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{
            id: string;
            aggregate_id: string | null;
            payload: Prisma.JsonValue;
            attempts: number;
            max_attempts: number;
          }>
        >`
          SELECT id, aggregate_id, payload, attempts, max_attempts
          FROM outbox_events
          WHERE id = ${outboxEventId}::uuid
            AND event_type = 'MEMBER_PHOTO_DELETE_REQUESTED'
            AND status = 'PENDING'
            AND next_retry_at <= NOW()
          FOR UPDATE SKIP LOCKED
        `;

        const eventRow = locked[0];
        if (!eventRow) {
          return;
        }

        const payload =
          eventRow.payload &&
          typeof eventRow.payload === 'object' &&
          !Array.isArray(eventRow.payload)
            ? (eventRow.payload as Record<string, unknown>)
            : {};
        const photoId =
          typeof payload.photoId === 'string' ? payload.photoId : (eventRow.aggregate_id ?? '');

        if (!photoId) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'DEAD_LETTER',
              lastError: 'Missing photoId in MEMBER_PHOTO_DELETE_REQUESTED payload',
              processedAt: new Date(),
            },
          });
          return;
        }

        const photo = await tx.memberProfilePhoto.findUnique({
          where: { id: photoId },
          select: {
            id: true,
            countryId: true,
            storageBucket: true,
            storageKey: true,
            uploadStatus: true,
          },
        });

        if (
          !photo ||
          photo.countryId !== countryId ||
          (photo.uploadStatus !== 'DELETED' && photo.uploadStatus !== 'SUPERSEDED')
        ) {
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              status: 'DEAD_LETTER',
              lastError:
                'Photo not found in country scope or still active (not DELETED/SUPERSEDED); purge aborted',
              processedAt: new Date(),
            },
          });
          return;
        }

        const bucket =
          typeof payload.storageBucket === 'string' && payload.storageBucket.length > 0
            ? payload.storageBucket
            : photo.storageBucket;

        try {
          await this.deleteStoredObject(photo.storageKey, bucket);
        } catch (error) {
          const nextAttempts = eventRow.attempts + 1;
          const retryDelayMs = Math.min(300_000, 15_000 * Math.pow(2, eventRow.attempts));
          await tx.outboxEvent.update({
            where: { id: eventRow.id },
            data: {
              attempts: nextAttempts,
              status: nextAttempts >= eventRow.max_attempts ? 'FAILED' : 'PENDING',
              nextRetryAt: new Date(Date.now() + retryDelayMs),
              lastError: safeErrorMessage(error).slice(0, 512),
            },
          });
          return;
        }

        const now = new Date();
        await tx.outboxEvent.update({
          where: { id: eventRow.id },
          data: {
            status: 'PROCESSED',
            attempts: eventRow.attempts + 1,
            processedAt: now,
            lastError: null,
          },
        });

        await tx.auditEvent.createMany({
          data: [
            {
              actorPersonId: null,
              actorRole: 'WORKER_SYSTEM',
              action: 'MEMBER_PHOTO_PURGED',
              countryId,
              objectType: 'MemberProfilePhoto',
              objectId: photo.id,
              reason: `Physically deleted object for inactive member profile photograph`,
              afterState: {
                storageBucket: bucket,
                storageKey: photo.storageKey,
              },
            },
          ],
        });
      },
    );
  }

  private resolveSafeLocalPath(bucket: string, storageKey: string): string | null {
    const rootDir = path.resolve(this.env.STORAGE_LOCAL_DIR || '.local-storage');
    const cleanBucket = bucket.replace(/[^a-zA-Z0-9._-]/g, '_');
    const segments = storageKey.split('/').filter((s) => s.length > 0 && s !== '.' && s !== '..');
    const fullPath = path.resolve(rootDir, cleanBucket, ...segments);
    if (!fullPath.startsWith(`${rootDir}${path.sep}`)) {
      return null;
    }
    return fullPath;
  }

  private signS3RequestUrl(method: 'GET' | 'DELETE', storageKey: string, bucket?: string): string {
    if (!this.env.STORAGE_ACCESS_KEY_ID || !this.env.STORAGE_SECRET_ACCESS_KEY) {
      throw new Error('S3 storage credentials are not configured');
    }
    const region = this.env.STORAGE_REGION;
    const targetBucket = bucket || this.env.STORAGE_BUCKET;
    const baseEndpoint = this.env.STORAGE_ENDPOINT ?? `https://s3.${region}.amazonaws.com`;
    const url = new URL(baseEndpoint);
    const objectPath = `${url.pathname.replace(/\/$/, '')}/${targetBucket}/${storageKey
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
    const queryParams = new URLSearchParams({
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${this.env.STORAGE_ACCESS_KEY_ID}/${credentialScope}`,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': '120',
      'X-Amz-SignedHeaders': 'host',
    });
    const canonicalQuery = Array.from(queryParams.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    const canonicalRequest = [
      method,
      objectPath,
      canonicalQuery,
      `host:${url.host}\n`,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');
    const hmac = (key: Buffer | string, msg: string) =>
      crypto.createHmac('sha256', key).update(msg).digest();
    const kSigning = hmac(
      hmac(hmac(hmac(`AWS4${this.env.STORAGE_SECRET_ACCESS_KEY}`, dateStamp), region), 's3'),
      'aws4_request',
    );
    const sig = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
    return `${url.origin}${objectPath}?${canonicalQuery}&X-Amz-Signature=${sig}`;
  }

  protected async deleteStoredObject(storageKey: string, bucket?: string): Promise<void> {
    if (this.env.STORAGE_PROVIDER === 'local') {
      const targetBucket = bucket || this.env.STORAGE_BUCKET;
      const fullPath = this.resolveSafeLocalPath(targetBucket, storageKey);
      if (!fullPath) {
        return;
      }
      await fs.unlink(fullPath).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') {
          throw err;
        }
      });
      return;
    }

    const signedUrl = this.signS3RequestUrl('DELETE', storageKey, bucket);
    const res = await fetch(signedUrl, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
      throw new Error(`S3 object deletion failed with status ${res.status}`);
    }
  }

  protected async readDocumentBytes(storageKey: string, bucket?: string): Promise<Buffer | null> {
    if (this.env.STORAGE_PROVIDER === 'local') {
      const targetBucket = bucket || this.env.STORAGE_BUCKET;
      const fullPath = this.resolveSafeLocalPath(targetBucket, storageKey);
      if (!fullPath) {
        return null;
      }
      try {
        return await fs.readFile(fullPath);
      } catch {
        return null;
      }
    }

    if (
      this.env.STORAGE_PROVIDER === 's3' &&
      this.env.STORAGE_ACCESS_KEY_ID &&
      this.env.STORAGE_SECRET_ACCESS_KEY
    ) {
      try {
        const signedUrl = this.signS3RequestUrl('GET', storageKey, bucket);
        const res = await fetch(signedUrl);
        if (!res.ok) {
          return null;
        }
        return Buffer.from(await res.arrayBuffer());
      } catch {
        return null;
      }
    }
    return null;
  }

  protected async scanWithClamAv(
    buffer: Buffer,
  ): Promise<{ status: 'CLEAN' | 'INFECTED' | 'SCAN_FAILED'; details: string }> {
    const host = this.env.CLAMAV_HOST || '127.0.0.1';
    const port = this.env.CLAMAV_PORT || 3310;

    return new Promise((resolve) => {
      const socket = new net.Socket();
      let settled = false;
      let responseText = '';

      const finish = (status: 'CLEAN' | 'INFECTED' | 'SCAN_FAILED', details: string) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({ status, details });
      };

      socket.setTimeout(15_000, () => finish('SCAN_FAILED', 'ClamAV timeout'));
      socket.on('error', (err) => finish('SCAN_FAILED', err.message));
      socket.on('data', (chunk) => {
        responseText += chunk.toString('utf8');
      });
      socket.on('end', () => {
        const cleaned = responseText.replace(/\0/g, '').trim();
        if (cleaned.endsWith('OK')) {
          finish('CLEAN', cleaned);
        } else if (cleaned.includes('FOUND')) {
          finish('INFECTED', cleaned);
        } else {
          finish('SCAN_FAILED', cleaned || 'Unexpected ClamAV response');
        }
      });

      socket.connect(port, host, () => {
        socket.write('zINSTREAM\0');
        const chunkSize = 65536;
        for (let offset = 0; offset < buffer.length; offset += chunkSize) {
          const slice = buffer.subarray(offset, offset + chunkSize);
          const lenHeader = Buffer.alloc(4);
          lenHeader.writeUInt32BE(slice.length, 0);
          socket.write(lenHeader);
          socket.write(slice);
        }
        const eof = Buffer.alloc(4);
        eof.writeUInt32BE(0, 0);
        socket.write(eof);
      });
    });
  }

  async stop(signal: string): Promise<void> {
    if (this.isStopping) {
      return;
    }
    this.isStopping = true;
    this.logger.info('Stopping background worker', { signal, workerId: this.env.WORKER_ID });

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }

    await this.recordHeartbeat('STOPPED');
    await this.prisma.$disconnect();
    this.logger.info('Background worker stopped cleanly', { workerId: this.env.WORKER_ID });
  }

  async verifyRuntimeRolePrivileges(): Promise<void> {
    const roleRows = await this.prisma.$queryRaw<
      Array<{ current_user_name: string; rolsuper: boolean; rolbypassrls: boolean }>
    >`
      SELECT
        current_user AS current_user_name,
        r.rolsuper,
        r.rolbypassrls
      FROM pg_roles r
      WHERE r.rolname = current_user
    `;
    const roleInfo = roleRows[0];
    if (!roleInfo) {
      throw new Error('Worker unable to inspect PostgreSQL runtime role privileges');
    }
    if (roleInfo.rolsuper || roleInfo.rolbypassrls) {
      if (this.env.NODE_ENV === 'production') {
        throw new Error(
          `Worker refuses to run in production with privileged role '${roleInfo.current_user_name}'; configure a LOGIN NOSUPERUSER NOBYPASSRLS role`,
        );
      }
      this.logger.warn(
        'Worker connected with privileged PostgreSQL role in non-production; runWithExecutionContext will enforce SET LOCAL ROLE "gitpronet_app"',
        { role: roleInfo.current_user_name },
        'WorkerRunner',
      );
    }
  }

  async runWithExecutionContext<T>(
    context: WorkerExecutionContext,
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!context || !context.role || context.role.trim().length === 0) {
      throw new Error('Worker operation rejected: explicit validated execution context required');
    }
    if (!context.countryId && context.role !== 'GLOBAL_ADMIN') {
      throw new Error(
        'Worker operation rejected: countryId is required for non-GLOBAL_ADMIN execution context',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const roleRows = await tx.$queryRaw<Array<{ rolsuper: boolean; rolbypassrls: boolean }>>`
        SELECT r.rolsuper, r.rolbypassrls
        FROM pg_roles r
        WHERE r.rolname = current_user
      `;
      const current = roleRows[0];
      if (current && (current.rolsuper || current.rolbypassrls)) {
        if (this.env.NODE_ENV === 'production') {
          throw new Error(
            'Worker must not execute protected operations with NOBYPASSRLS check failed',
          );
        }
        await tx.$executeRawUnsafe('SET LOCAL ROLE "gitpronet_app"');
      }

      const effectiveRows = await tx.$queryRaw<Array<{ rolsuper: boolean; rolbypassrls: boolean }>>`
        SELECT r.rolsuper, r.rolbypassrls
        FROM pg_roles r
        WHERE r.rolname = current_user
      `;
      const effective = effectiveRows[0];
      if (!effective || effective.rolsuper || effective.rolbypassrls) {
        throw new Error(
          'Worker transaction role cannot bypass Row-Level Security; operation rejected',
        );
      }

      await tx.$executeRaw`
        SELECT
          set_config('app.current_country_id', ${context.countryId ?? ''}, true),
          set_config('app.current_person_id', '', true),
          set_config('app.current_role', ${context.role}, true),
          set_config('app.allow_sensitive_inclusion', ${context.allowSensitiveInclusion ? 'true' : 'false'}, true),
          set_config('app.audit_write_system', ${context.allowSystemAuditWrite ? 'true' : 'false'}, true)
      `;

      return callback(tx);
    });
  }
}
