import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { API_DEFAULT_VERSION, DEFAULT_WORKER_HEARTBEAT_STALE_MS } from '@gitpronet/config';
import { ErrorCode, measureDurationMs, safeErrorMessage } from '@gitpronet/shared';
import {
  type DatabaseHealthResponse,
  type HealthStatus,
  type ServiceHealthResponse,
  type WorkerHealthResponse,
} from '@gitpronet/types';
import { PrismaService } from '../prisma/prisma.service';

export class ServiceHealthDto implements ServiceHealthResponse {
  @ApiProperty({ enum: ['healthy', 'degraded', 'unhealthy'] })
  status!: HealthStatus;

  @ApiProperty({ example: 'gitpronet-api' })
  service!: string;

  @ApiProperty({ example: '0.1.0' })
  version!: string;

  @ApiProperty({ example: '1' })
  apiVersion!: string;

  @ApiProperty({ example: 'development' })
  environment!: string;

  @ApiProperty({ example: 12.4 })
  uptimeSeconds!: number;

  @ApiProperty({ example: '2026-12-02T12:00:00.000Z' })
  timestamp!: string;
}

export class DatabaseHealthDto implements DatabaseHealthResponse {
  @ApiProperty({ enum: ['healthy', 'degraded', 'unhealthy'] })
  status!: HealthStatus;

  @ApiProperty({ example: 'postgresql' })
  database!: 'postgresql';

  @ApiProperty({ example: true })
  connected!: boolean;

  @ApiProperty({ example: 2.34 })
  latencyMs!: number;

  @ApiProperty({ example: '2026-12-02T12:00:00.000Z' })
  timestamp!: string;

  @ApiPropertyOptional()
  message?: string;
}

export class WorkerHealthDto implements WorkerHealthResponse {
  @ApiProperty({ enum: ['healthy', 'degraded', 'unhealthy'] })
  status!: HealthStatus;

  @ApiProperty({ example: 'gitpronet-worker-local', nullable: true })
  workerId!: string | null;

  @ApiProperty({ example: true })
  active!: boolean;

  @ApiProperty({ example: '2026-12-02T12:00:00.000Z', nullable: true })
  lastHeartbeatAt!: string | null;

  @ApiProperty({ example: 1200, nullable: true })
  ageMs!: number | null;

  @ApiProperty({ example: 30000 })
  staleThresholdMs!: number;

  @ApiProperty({ example: 'RUNNING', nullable: true })
  workerStatus!: string | null;

  @ApiProperty({ example: '2026-12-02T12:00:00.000Z' })
  timestamp!: string;

  @ApiPropertyOptional()
  message?: string;
}

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  getServiceHealth(): ServiceHealthResponse {
    return {
      status: 'healthy',
      service: 'gitpronet-api',
      version: '0.1.0',
      apiVersion: API_DEFAULT_VERSION,
      environment: process.env.NODE_ENV ?? 'development',
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      timestamp: new Date().toISOString(),
    };
  }

  async checkDatabaseHealth(): Promise<DatabaseHealthResponse> {
    const startNs = process.hrtime.bigint();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'healthy',
        database: 'postgresql',
        connected: true,
        latencyMs: measureDurationMs(startNs),
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      throw new ServiceUnavailableException({
        errorCode: ErrorCode.DATABASE_UNAVAILABLE,
        message: 'PostgreSQL database connectivity check failed',
        details: {
          database: 'postgresql',
          connected: false,
          latencyMs: measureDurationMs(startNs),
          reason: safeErrorMessage(error),
        },
      });
    }
  }

  async checkWorkerHealth(): Promise<WorkerHealthResponse> {
    const staleThresholdMs = this.getStaleThresholdMs();

    try {
      const latest = await this.prisma.workerHeartbeat.findFirst({
        orderBy: { lastHeartbeatAt: 'desc' },
      });

      if (!latest) {
        throw new ServiceUnavailableException({
          errorCode: ErrorCode.WORKER_UNHEALTHY,
          message: 'No worker heartbeat recorded in PostgreSQL',
          details: {
            active: false,
            workerId: null,
            staleThresholdMs,
          },
        });
      }

      const ageMs = Math.max(0, Date.now() - latest.lastHeartbeatAt.getTime());
      const active = latest.status === 'RUNNING' && ageMs <= staleThresholdMs;

      if (!active) {
        throw new ServiceUnavailableException({
          errorCode: ErrorCode.WORKER_UNHEALTHY,
          message: 'Background worker heartbeat is stale or stopped',
          details: {
            active: false,
            workerId: latest.id,
            workerStatus: latest.status,
            lastHeartbeatAt: latest.lastHeartbeatAt.toISOString(),
            ageMs,
            staleThresholdMs,
          },
        });
      }

      return {
        status: 'healthy',
        workerId: latest.id,
        active: true,
        lastHeartbeatAt: latest.lastHeartbeatAt.toISOString(),
        ageMs,
        staleThresholdMs,
        workerStatus: latest.status,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      throw new ServiceUnavailableException({
        errorCode: ErrorCode.DATABASE_UNAVAILABLE,
        message: 'Unable to query worker heartbeat from PostgreSQL',
        details: {
          active: false,
          reason: safeErrorMessage(error),
          staleThresholdMs,
        },
      });
    }
  }

  private getStaleThresholdMs(): number {
    const parsed = Number(process.env.WORKER_HEARTBEAT_STALE_MS);
    if (Number.isFinite(parsed) && parsed >= 1000) {
      return parsed;
    }
    return DEFAULT_WORKER_HEARTBEAT_STALE_MS;
  }
}
