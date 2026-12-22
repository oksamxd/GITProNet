import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  type DatabaseHealthResponse,
  type ServiceHealthResponse,
  type WorkerHealthResponse,
} from '@gitpronet/types';
import { Public } from '../authorization/decorators/auth.decorators';
import {
  DatabaseHealthDto,
  HealthService,
  ServiceHealthDto,
  WorkerHealthDto,
} from './health.service';

@ApiTags('Health')
@Public()
@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Check API service health and metadata' })
  @ApiResponse({ status: 200, type: ServiceHealthDto })
  getServiceHealth(): ServiceHealthResponse {
    return this.healthService.getServiceHealth();
  }

  @Get('database')
  @ApiOperation({ summary: 'Verify live PostgreSQL connectivity via Prisma' })
  @ApiResponse({ status: 200, type: DatabaseHealthDto })
  @ApiResponse({ status: 503, description: 'Database unavailable' })
  checkDatabaseHealth(): Promise<DatabaseHealthResponse> {
    return this.healthService.checkDatabaseHealth();
  }

  @Get('worker')
  @ApiOperation({ summary: 'Verify background worker heartbeat stored in PostgreSQL' })
  @ApiResponse({ status: 200, type: WorkerHealthDto })
  @ApiResponse({ status: 503, description: 'Worker heartbeat missing, stale, or unavailable' })
  checkWorkerHealth(): Promise<WorkerHealthResponse> {
    return this.healthService.checkWorkerHealth();
  }
}
