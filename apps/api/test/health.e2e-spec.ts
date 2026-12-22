import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

describe('API Health & Core Middleware (Integration)', () => {
  let app: INestApplication;

  const mockPrismaService = {
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: jest.fn().mockResolvedValue(undefined),
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    workerHeartbeat: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'worker-test-1',
        status: 'RUNNING',
        lastHeartbeatAt: new Date(),
      }),
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrismaService)
      .compile();

    app = moduleRef.createNestApplication();
    configureApiApp(app, { enableSwagger: true });
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('GET /api/v1/health returns service status and request correlation header', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.body).toMatchObject({
      status: 'healthy',
      service: 'gitpronet-api',
      apiVersion: '1',
    });
  });

  it('GET /api/v1/health/database returns PostgreSQL check result', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/database').expect(200);
    expect(res.body).toMatchObject({
      status: 'healthy',
      database: 'postgresql',
      connected: true,
    });
  });

  it('GET /api/v1/health/worker returns worker heartbeat status', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/worker').expect(200);
    expect(res.body).toMatchObject({
      status: 'healthy',
      workerId: 'worker-test-1',
      active: true,
      workerStatus: 'RUNNING',
    });
  });

  it('returns standardized error envelope for unknown routes', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404);
    expect(res.body).toMatchObject({
      statusCode: 404,
      errorCode: 'NOT_FOUND',
      path: '/api/v1/does-not-exist',
    });
    expect(typeof res.body.requestId).toBe('string');
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('exposes OpenAPI specification at /api/v1/docs-json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/docs-json').expect(200);
    expect(res.body.openapi).toBeDefined();
    expect(res.body.paths['/api/v1/health']).toBeDefined();
  });
});
