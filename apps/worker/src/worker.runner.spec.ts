import { type PrismaClient } from '@prisma/client';
import { parseWorkerEnv, type WorkerEnv } from '@gitpronet/config';
import { StructuredLogger } from '@gitpronet/shared';
import { WorkerRunner } from './worker.runner';

describe('WorkerRunner', () => {
  const env: WorkerEnv = parseWorkerEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    DATABASE_URL: 'postgresql://postgres:test@127.0.0.1:5432/gitpronet_test',
    WORKER_ID: 'worker-spec-1',
    WORKER_POLL_INTERVAL_MS: '5000',
    WORKER_HEARTBEAT_INTERVAL_MS: '10000',
  });

  it('records RUNNING heartbeat on start and STOPPED heartbeat on stop', async () => {
    const mockPrisma = {
      $connect: jest.fn().mockResolvedValue(undefined),
      $disconnect: jest.fn().mockResolvedValue(undefined),
      $queryRaw: jest
        .fn()
        .mockResolvedValue([
          { current_user_name: 'gitpronet_app', rolsuper: false, rolbypassrls: false },
        ]),
      workerHeartbeat: {
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const runner = new WorkerRunner(mockPrisma as unknown as PrismaClient, env, logger);

    await runner.start();
    expect(mockPrisma.$connect).toHaveBeenCalledTimes(1);
    expect(mockPrisma.workerHeartbeat.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'worker-spec-1' },
        create: expect.objectContaining({ status: 'RUNNING' }),
        update: expect.objectContaining({ status: 'RUNNING' }),
      }),
    );

    await runner.stop('SIGTERM');
    expect(mockPrisma.workerHeartbeat.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ status: 'STOPPED' }),
      }),
    );
    expect(mockPrisma.$disconnect).toHaveBeenCalledTimes(1);
  });

  it('logs error without throwing when heartbeat write fails', async () => {
    const mockPrisma = {
      $connect: jest.fn().mockResolvedValue(undefined),
      $disconnect: jest.fn().mockResolvedValue(undefined),
      workerHeartbeat: {
        upsert: jest.fn().mockRejectedValue(new Error('DB down')),
      },
    };
    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => {});
    const runner = new WorkerRunner(mockPrisma as unknown as PrismaClient, env, logger);

    await expect(runner.recordHeartbeat('RUNNING')).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects protected execution without explicit validated context', async () => {
    const mockPrisma = {
      $transaction: jest.fn(),
    };
    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const runner = new WorkerRunner(mockPrisma as unknown as PrismaClient, env, logger);

    await expect(
      runner.runWithExecutionContext({ countryId: null, role: '' }, async () => 'ok'),
    ).rejects.toThrow(/explicit validated execution context/);

    await expect(
      runner.runWithExecutionContext({ countryId: null, role: 'COUNTRY_ADMIN' }, async () => 'ok'),
    ).rejects.toThrow(/countryId is required/);
  });

  it('refuses production startup and protected execution with BYPASSRLS/superuser role', async () => {
    const prodEnv: WorkerEnv = { ...env, NODE_ENV: 'production' };
    const mockTx = {
      $queryRaw: jest.fn().mockResolvedValue([{ rolsuper: false, rolbypassrls: true }]),
      $executeRawUnsafe: jest.fn(),
      $executeRaw: jest.fn(),
    };
    const mockPrisma = {
      $connect: jest.fn().mockResolvedValue(undefined),
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ current_user_name: 'postgres', rolsuper: true, rolbypassrls: true }]),
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx)),
    };
    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const runner = new WorkerRunner(mockPrisma as unknown as PrismaClient, prodEnv, logger);

    await expect(runner.verifyRuntimeRolePrivileges()).rejects.toThrow(/NOBYPASSRLS/);
    await expect(
      runner.runWithExecutionContext(
        { countryId: '00000000-0000-4000-8000-000000000001', role: 'COUNTRY_ADMIN' },
        async () => 'ok',
      ),
    ).rejects.toThrow(/NOBYPASSRLS/);
  });

  it('keeps document PENDING_SCAN and retries outbox event when MALWARE_SCANNER_PROVIDER is none', async () => {
    const outboxUpdate = jest.fn().mockResolvedValue({});
    const docUpdate = jest.fn();
    const mockTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000010',
            aggregate_id: '00000000-0000-4000-8000-000000000020',
            payload: { documentId: '00000000-0000-4000-8000-000000000020' },
            attempts: 0,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationDocument: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000020',
          countryId: '00000000-0000-4000-8000-000000000001',
          storageKey: 'registrations/doc.pdf',
          uploadStatus: 'UPLOADED',
          sha256: 'abc',
          scanStatus: 'PENDING_SCAN',
        }),
        update: docUpdate,
      },
      outboxEvent: {
        update: outboxUpdate,
      },
    };
    const mockPrisma = {
      outboxEvent: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: '00000000-0000-4000-8000-000000000010',
            countryId: '00000000-0000-4000-8000-000000000001',
            aggregateId: '00000000-0000-4000-8000-000000000020',
            payload: { documentId: '00000000-0000-4000-8000-000000000020' },
            attempts: 0,
            maxAttempts: 5,
          },
        ]),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx)),
    };

    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const runner = new WorkerRunner(mockPrisma as unknown as PrismaClient, env, logger);

    await runner.pollOutboxTick();

    expect(docUpdate).not.toHaveBeenCalled();
    expect(outboxUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: '00000000-0000-4000-8000-000000000010' },
        data: expect.objectContaining({
          attempts: 1,
          status: 'PENDING',
          lastError: expect.stringContaining('PENDING_SCAN'),
        }),
      }),
    );
  });

  it('skips outbox scan events missing countryId (fail-closed)', async () => {
    const mockPrisma = {
      outboxEvent: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: '00000000-0000-4000-8000-000000000011',
            countryId: null,
            aggregateId: '00000000-0000-4000-8000-000000000021',
            payload: {},
            attempts: 0,
            maxAttempts: 5,
          },
        ]),
      },
      $transaction: jest.fn(),
    };
    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const runner = new WorkerRunner(mockPrisma as unknown as PrismaClient, env, logger);

    await runner.pollOutboxTick();

    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('updates document scanStatus when configured ClamAV scanner returns CLEAN or INFECTED', async () => {
    const clamEnv: WorkerEnv = parseWorkerEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      DATABASE_URL: 'postgresql://postgres:test@127.0.0.1:5432/gitpronet_test',
      WORKER_ID: 'worker-spec-1',
      WORKER_POLL_INTERVAL_MS: '5000',
      WORKER_HEARTBEAT_INTERVAL_MS: '10000',
      CLAMAV_HOST: '127.0.0.1',
      MALWARE_SCANNER_PROVIDER: 'clamav',
    });

    const docUpdate = jest.fn().mockResolvedValue({});
    const outboxUpdate = jest.fn().mockResolvedValue({});
    const mockTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000012',
            aggregate_id: '00000000-0000-4000-8000-000000000022',
            payload: { documentId: '00000000-0000-4000-8000-000000000022' },
            attempts: 0,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationDocument: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000022',
          countryId: '00000000-0000-4000-8000-000000000001',
          storageKey: 'registrations/doc.pdf',
          uploadStatus: 'UPLOADED',
          sha256: 'abc',
          scanStatus: 'PENDING_SCAN',
        }),
        update: docUpdate,
      },
      outboxEvent: {
        update: outboxUpdate,
      },
    };
    const mockPrisma = {
      outboxEvent: { findMany: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx)),
    };

    class TestableRunner extends WorkerRunner {
      protected override async readDocumentBytes(): Promise<Buffer | null> {
        return Buffer.from('%PDF-1.7');
      }
      protected override async scanWithClamAv() {
        return { status: 'CLEAN' as const, details: 'stream: OK' };
      }
    }

    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const runner = new TestableRunner(mockPrisma as unknown as PrismaClient, clamEnv, logger);
    await runner.processDocumentScanOutboxEvent(
      '00000000-0000-4000-8000-000000000012',
      '00000000-0000-4000-8000-000000000001',
    );

    expect(docUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ scanStatus: 'CLEAN' }),
      }),
    );
    expect(outboxUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PROCESSED' }),
      }),
    );
  });

  it('processes REGISTRATION_DOCUMENT_DELETE_REQUESTED, records purge audit, and retries on storage failure', async () => {
    const outboxUpdate = jest.fn().mockResolvedValue({});
    const auditCreateMany = jest.fn().mockResolvedValue({ count: 1 });
    const baseTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000091',
            aggregate_id: '00000000-0000-4000-8000-000000000092',
            payload: { documentId: '00000000-0000-4000-8000-000000000092' },
            attempts: 0,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationDocument: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000092',
          applicationId: '00000000-0000-4000-8000-000000000093',
          countryId: '00000000-0000-4000-8000-000000000001',
          storageProvider: 's3',
          storageBucket: 'gitpronet-docs',
          storageKey: 'registrations/doc-del.pdf',
          uploadStatus: 'DELETED',
        }),
      },
      outboxEvent: { update: outboxUpdate },
      auditEvent: { createMany: auditCreateMany },
    };
    const mockPrisma = {
      outboxEvent: { findMany: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(baseTx)),
    };

    const deleteSpy = jest.fn().mockResolvedValue(undefined);
    class DeleteTestRunner extends WorkerRunner {
      protected override async deleteStoredObject(storageKey: string, bucket: string) {
        await deleteSpy(storageKey, bucket);
      }
    }

    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const runner = new DeleteTestRunner(mockPrisma as unknown as PrismaClient, env, logger);
    await runner.processDocumentDeleteOutboxEvent(
      '00000000-0000-4000-8000-000000000091',
      '00000000-0000-4000-8000-000000000001',
    );

    expect(deleteSpy).toHaveBeenCalledWith('registrations/doc-del.pdf', 'gitpronet-docs');
    expect(outboxUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PROCESSED' }),
      }),
    );
    expect(auditCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ action: 'REGISTRATION_DOCUMENT_PURGED' }),
        ]),
      }),
    );

    // Retry with backoff when storage deletion fails transiently
    const retryUpdate = jest.fn().mockResolvedValue({});
    const retryTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000095',
            aggregate_id: '00000000-0000-4000-8000-000000000092',
            payload: { documentId: '00000000-0000-4000-8000-000000000092' },
            attempts: 1,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      registrationDocument: baseTx.registrationDocument,
      outboxEvent: { update: retryUpdate },
      auditEvent: { createMany: jest.fn() },
    };
    class FailingDeleteRunner extends WorkerRunner {
      protected override async deleteStoredObject(): Promise<void> {
        throw new Error('S3 upstream timeout');
      }
    }
    const failingRunner = new FailingDeleteRunner(
      {
        outboxEvent: { findMany: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(retryTx)),
      } as unknown as PrismaClient,
      env,
      logger,
    );
    await failingRunner.processDocumentDeleteOutboxEvent(
      '00000000-0000-4000-8000-000000000095',
      '00000000-0000-4000-8000-000000000001',
    );
    expect(retryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'PENDING',
          attempts: 2,
          lastError: 'S3 upstream timeout',
          nextRetryAt: expect.any(Date),
        }),
      }),
    );
  });

  it('processes MEMBER_PHOTO_SCAN_REQUESTED promoting CLEAN photo and MEMBER_PHOTO_DELETE_REQUESTED purging storage', async () => {
    const clamEnv: WorkerEnv = parseWorkerEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      DATABASE_URL: 'postgresql://postgres:test@127.0.0.1:5432/gitpronet_test',
      WORKER_ID: 'worker-spec-photo',
      WORKER_POLL_INTERVAL_MS: '5000',
      WORKER_HEARTBEAT_INTERVAL_MS: '10000',
      CLAMAV_HOST: '127.0.0.1',
      MALWARE_SCANNER_PROVIDER: 'clamav',
    });

    const photoUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const photoUpdate = jest.fn().mockResolvedValue({});
    const outboxUpdate = jest.fn().mockResolvedValue({});
    const scanTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000101',
            aggregate_id: '00000000-0000-4000-8000-000000000102',
            payload: { photoId: '00000000-0000-4000-8000-000000000102' },
            attempts: 0,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000102',
          membershipId: '00000000-0000-4000-8000-000000000103',
          countryId: '00000000-0000-4000-8000-000000000001',
          storageBucket: 'gitpronet-docs',
          storageKey: 'members/photo.jpg',
          uploadStatus: 'UPLOADED',
          scanStatus: 'PENDING_SCAN',
          sha256: 'ba4f25bf16ba4be6bc7d3276fafeb67f9eb3c5df042bc3a405e1af15b921eed7',
          createdAt: new Date('2026-06-01T00:00:00Z'),
          deletedAt: null,
        }),
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: photoUpdateMany,
        update: photoUpdate,
      },
      outboxEvent: { update: outboxUpdate },
    };

    class PhotoRunner extends WorkerRunner {
      protected override async readDocumentBytes(): Promise<Buffer | null> {
        return Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
      }
      protected override async scanWithClamAv() {
        return { status: 'CLEAN' as const, details: 'stream: OK' };
      }
    }

    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const runner = new PhotoRunner(
      {
        outboxEvent: { findMany: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(scanTx)),
      } as unknown as PrismaClient,
      clamEnv,
      logger,
    );

    await runner.processMemberPhotoScanOutboxEvent(
      '00000000-0000-4000-8000-000000000101',
      '00000000-0000-4000-8000-000000000001',
    );
    expect(photoUpdateMany).toHaveBeenCalled();
    expect(photoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ scanStatus: 'CLEAN', isCurrent: true }),
      }),
    );

    // Delete outbox test
    const delOutboxUpdate = jest.fn().mockResolvedValue({});
    const auditCreateMany = jest.fn().mockResolvedValue({ count: 1 });
    const delTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000105',
            aggregate_id: '00000000-0000-4000-8000-000000000102',
            payload: { photoId: '00000000-0000-4000-8000-000000000102' },
            attempts: 0,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000102',
          countryId: '00000000-0000-4000-8000-000000000001',
          storageBucket: 'gitpronet-docs',
          storageKey: 'members/photo.jpg',
          uploadStatus: 'DELETED',
        }),
      },
      outboxEvent: { update: delOutboxUpdate },
      auditEvent: { createMany: auditCreateMany },
    };
    const deleteSpy = jest.fn().mockResolvedValue(undefined);
    class PhotoDeleteRunner extends WorkerRunner {
      protected override async deleteStoredObject(storageKey: string, bucket: string) {
        await deleteSpy(storageKey, bucket);
      }
    }
    const delRunner = new PhotoDeleteRunner(
      {
        outboxEvent: { findMany: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(delTx)),
      } as unknown as PrismaClient,
      env,
      logger,
    );
    await delRunner.processMemberPhotoDeleteOutboxEvent(
      '00000000-0000-4000-8000-000000000105',
      '00000000-0000-4000-8000-000000000001',
    );
    expect(deleteSpy).toHaveBeenCalledWith('members/photo.jpg', 'gitpronet-docs');
    expect(auditCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([expect.objectContaining({ action: 'MEMBER_PHOTO_PURGED' })]),
      }),
    );
  });

  it('rejects worker photo scan on checksum mismatch, skips already-scanned replay, and blocks stale CLEAN displacement', async () => {
    const logger = new StructuredLogger('gitpronet-worker', 'error');
    const clamEnv = parseWorkerEnv({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://gitpronet_app:test@localhost:5432/gitpronet_test',
      STORAGE_PROVIDER: 'local',
      CLAMAV_HOST: '127.0.0.1',
      MALWARE_SCANNER_PROVIDER: 'clamav',
    });

    // 1. Checksum mismatch before ClamAV (TOCTOU / S3 PUT replay tampering)
    const mismatchUpdate = jest.fn().mockResolvedValue({});
    const mismatchOutbox = jest.fn().mockResolvedValue({});
    const scanSpy = jest.fn().mockResolvedValue({ status: 'CLEAN' as const, details: 'OK' });
    const mismatchTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000201',
            aggregate_id: '00000000-0000-4000-8000-000000000202',
            payload: { photoId: '00000000-0000-4000-8000-000000000202' },
            attempts: 0,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000202',
          membershipId: '00000000-0000-4000-8000-000000000103',
          countryId: '00000000-0000-4000-8000-000000000001',
          storageBucket: 'gitpronet-docs',
          storageKey: 'members/photo.jpg',
          uploadStatus: 'UPLOADED',
          scanStatus: 'PENDING_SCAN',
          sha256: '0'.repeat(64),
          createdAt: new Date('2026-06-01T00:00:00Z'),
          deletedAt: null,
        }),
        update: mismatchUpdate,
      },
      outboxEvent: { update: mismatchOutbox },
    };
    class TamperedRunner extends WorkerRunner {
      protected override async readDocumentBytes(): Promise<Buffer | null> {
        return Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
      }
      protected override async scanWithClamAv(buf: Buffer) {
        return scanSpy(buf);
      }
    }
    const tamperedRunner = new TamperedRunner(
      {
        outboxEvent: { findMany: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(mismatchTx)),
      } as unknown as PrismaClient,
      clamEnv,
      logger,
    );
    await tamperedRunner.processMemberPhotoScanOutboxEvent(
      '00000000-0000-4000-8000-000000000201',
      '00000000-0000-4000-8000-000000000001',
    );
    expect(scanSpy).not.toHaveBeenCalled();
    expect(mismatchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ scanStatus: 'SCAN_FAILED', isCurrent: false }),
      }),
    );

    // 2. Older CLEAN photo must NOT displace newer isCurrent = true photo
    const staleUpdateMany = jest.fn().mockResolvedValue({ count: 0 });
    const staleUpdate = jest.fn().mockResolvedValue({});
    const staleOutbox = jest.fn().mockResolvedValue({});
    const staleTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000203',
            aggregate_id: '00000000-0000-4000-8000-000000000204',
            payload: { photoId: '00000000-0000-4000-8000-000000000204' },
            attempts: 0,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000204',
          membershipId: '00000000-0000-4000-8000-000000000103',
          countryId: '00000000-0000-4000-8000-000000000001',
          storageBucket: 'gitpronet-docs',
          storageKey: 'members/old-photo.jpg',
          uploadStatus: 'UPLOADED',
          scanStatus: 'PENDING_SCAN',
          sha256: 'ba4f25bf16ba4be6bc7d3276fafeb67f9eb3c5df042bc3a405e1af15b921eed7',
          createdAt: new Date('2026-06-01T00:00:00Z'),
          deletedAt: null,
        }),
        findFirst: jest.fn().mockResolvedValue({ id: '00000000-0000-4000-8000-000000000999' }),
        updateMany: staleUpdateMany,
        update: staleUpdate,
      },
      outboxEvent: { update: staleOutbox },
    };
    const staleRunner = new TamperedRunner(
      {
        outboxEvent: { findMany: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(staleTx)),
      } as unknown as PrismaClient,
      clamEnv,
      logger,
    );
    await staleRunner.processMemberPhotoScanOutboxEvent(
      '00000000-0000-4000-8000-000000000203',
      '00000000-0000-4000-8000-000000000001',
    );
    expect(staleUpdateMany).not.toHaveBeenCalled();
    expect(staleUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scanStatus: 'CLEAN',
          isCurrent: false,
          uploadStatus: 'SUPERSEDED',
        }),
      }),
    );

    // 3. Replayed outbox event for already-scanned photo is cleanly skipped
    const replayUpdate = jest.fn();
    const replayOutbox = jest.fn().mockResolvedValue({});
    const replayTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([{ rolsuper: false, rolbypassrls: false }])
        .mockResolvedValueOnce([
          {
            id: '00000000-0000-4000-8000-000000000205',
            aggregate_id: '00000000-0000-4000-8000-000000000206',
            payload: { photoId: '00000000-0000-4000-8000-000000000206' },
            attempts: 0,
            max_attempts: 5,
          },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(1),
      memberProfilePhoto: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000206',
          membershipId: '00000000-0000-4000-8000-000000000103',
          countryId: '00000000-0000-4000-8000-000000000001',
          storageBucket: 'gitpronet-docs',
          storageKey: 'members/photo.jpg',
          uploadStatus: 'UPLOADED',
          scanStatus: 'CLEAN',
          sha256: 'ba4f25bf16ba4be6bc7d3276fafeb67f9eb3c5df042bc3a405e1af15b921eed7',
          createdAt: new Date('2026-06-01T00:00:00Z'),
          deletedAt: null,
        }),
        update: replayUpdate,
      },
      outboxEvent: { update: replayOutbox },
    };
    const replayRunner = new TamperedRunner(
      {
        outboxEvent: { findMany: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(replayTx)),
      } as unknown as PrismaClient,
      clamEnv,
      logger,
    );
    await replayRunner.processMemberPhotoScanOutboxEvent(
      '00000000-0000-4000-8000-000000000205',
      '00000000-0000-4000-8000-000000000001',
    );
    expect(replayUpdate).not.toHaveBeenCalled();
    expect(replayOutbox).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PROCESSED' }),
      }),
    );
  });
});
