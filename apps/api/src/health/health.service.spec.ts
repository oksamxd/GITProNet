import { ServiceUnavailableException } from '@nestjs/common';
import { HealthService } from './health.service';
import { type PrismaService } from '../prisma/prisma.service';

describe('HealthService', () => {
  const mockPrisma = {
    $queryRaw: jest.fn(),
    workerHeartbeat: {
      findFirst: jest.fn(),
    },
  };

  let service: HealthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new HealthService(mockPrisma as unknown as PrismaService);
  });

  it('returns healthy service metadata', () => {
    const result = service.getServiceHealth();
    expect(result.status).toBe('healthy');
    expect(result.service).toBe('gitpronet-api');
    expect(result.apiVersion).toBe('1');
    expect(typeof result.uptimeSeconds).toBe('number');
  });

  it('returns connected database health when SELECT 1 succeeds', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    const result = await service.checkDatabaseHealth();
    expect(result.status).toBe('healthy');
    expect(result.connected).toBe(true);
    expect(result.database).toBe('postgresql');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('throws ServiceUnavailableException when database query fails', async () => {
    mockPrisma.$queryRaw.mockRejectedValue(new Error('Connection refused'));
    await expect(service.checkDatabaseHealth()).rejects.toThrow(ServiceUnavailableException);
  });

  it('returns healthy worker status when heartbeat is recent and RUNNING', async () => {
    mockPrisma.workerHeartbeat.findFirst.mockResolvedValue({
      id: 'worker-1',
      status: 'RUNNING',
      lastHeartbeatAt: new Date(Date.now() - 2000),
    });

    const result = await service.checkWorkerHealth();
    expect(result.status).toBe('healthy');
    expect(result.active).toBe(true);
    expect(result.workerId).toBe('worker-1');
  });

  it('throws ServiceUnavailableException when no heartbeat exists', async () => {
    mockPrisma.workerHeartbeat.findFirst.mockResolvedValue(null);
    await expect(service.checkWorkerHealth()).rejects.toThrow(ServiceUnavailableException);
  });

  it('throws ServiceUnavailableException when heartbeat is stale', async () => {
    mockPrisma.workerHeartbeat.findFirst.mockResolvedValue({
      id: 'worker-1',
      status: 'RUNNING',
      lastHeartbeatAt: new Date(Date.now() - 120_000),
    });

    await expect(service.checkWorkerHealth()).rejects.toThrow(ServiceUnavailableException);
  });
});
