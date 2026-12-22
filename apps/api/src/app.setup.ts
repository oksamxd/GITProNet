import { type INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { API_DEFAULT_VERSION, API_GLOBAL_PREFIX, PLATFORM_NAME } from '@gitpronet/config';
import { StructuredLogger } from '@gitpronet/shared';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

export interface AppSetupOptions {
  corsOrigin?: string;
  enableSwagger?: boolean;
  logger?: StructuredLogger;
}

export function configureApiApp(app: INestApplication, options: AppSetupOptions = {}): void {
  const logger =
    options.logger ??
    new StructuredLogger(
      'gitpronet-api',
      (process.env.LOG_LEVEL as 'debug' | 'info' | 'warn' | 'error') || 'info',
    );

  const httpAdapter = app.getHttpAdapter?.();
  const httpInstance = httpAdapter?.getInstance?.() as
    { set?: (setting: string, val: unknown) => void } | undefined;
  if (httpInstance && typeof httpInstance.set === 'function') {
    httpInstance.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(cookieParser());

  app.setGlobalPrefix(API_GLOBAL_PREFIX);
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: API_DEFAULT_VERSION,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter(logger));

  if (options.corsOrigin) {
    app.enableCors({
      origin: options.corsOrigin.split(',').map((origin) => origin.trim()),
      credentials: true,
    });
  }

  const enableSwagger =
    options.enableSwagger !== undefined
      ? options.enableSwagger
      : process.env.NODE_ENV !== 'production';

  if (enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle(PLATFORM_NAME)
      .setDescription(
        'REST API for the GITProNet Membership Management and JANA Sponsorship Platform.',
      )
      .setVersion('1.0.0')
      .addCookieAuth('gitpronet_session')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(`${API_GLOBAL_PREFIX}/v${API_DEFAULT_VERSION}/docs`, app, document);
  }
}
