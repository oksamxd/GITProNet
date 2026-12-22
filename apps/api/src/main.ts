import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApiApp } from './app.setup';
import { NestStructuredLogger } from './common/logger/nest-structured.logger';
import { loadApiEnv } from './config/env.loader';

async function bootstrap(): Promise<void> {
  const env = loadApiEnv();
  const nestLogger = new NestStructuredLogger(env.LOG_LEVEL);

  const app = await NestFactory.create(AppModule, {
    logger: nestLogger,
  });

  configureApiApp(app, {
    corsOrigin: env.CORS_ORIGIN,
    enableSwagger: env.ENABLE_SWAGGER,
    logger: nestLogger.getStructuredLogger(),
  });

  app.enableShutdownHooks();

  const listenPort =
    process.env.API_PORT && process.env.API_PORT.trim().length > 0
      ? env.API_PORT
      : Number(process.env.PORT) || env.API_PORT;

  await app.listen(listenPort, env.API_HOST);
  nestLogger.log(
    `API listening on http://${env.API_HOST}:${listenPort}/api/v1 (Swagger: /api/v1/docs)`,
    'Bootstrap',
  );
}

void bootstrap();
