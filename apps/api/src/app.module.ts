import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { StructuredLogger } from '@gitpronet/shared';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AuthSessionGuard } from './auth/guards/auth-session.guard';
import { CsrfGuard } from './auth/guards/csrf.guard';
import { AuthorizationModule } from './authorization/authorization.module';
import { CountryGuard } from './authorization/guards/country.guard';
import { LocalityGuard } from './authorization/guards/locality.guard';
import { RbacGuard } from './authorization/guards/rbac.guard';
import { ChaptersModule } from './chapters/chapters.module';
import { SecurityContextInterceptor } from './common/interceptors/security-context.interceptor';
import { RequestLoggingMiddleware } from './common/middleware/request-logging.middleware';
import { CoordinatorAssignmentsModule } from './coordinator-assignments/coordinator-assignments.module';
import { CountriesModule } from './countries/countries.module';
import { HealthModule } from './health/health.module';
import { IdentityModule } from './identity/identity.module';
import { LocationsModule } from './locations/locations.module';
import { MembersModule } from './members/members.module';
import { PrismaModule } from './prisma/prisma.module';
import { RegistrationsModule } from './registrations/registrations.module';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 120,
      },
      {
        name: 'auth',
        ttl: Number(process.env.AUTH_RATE_LIMIT_TTL_MS) || 60_000,
        limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || 20,
      },
    ]),
    PrismaModule,
    AuditModule,
    IdentityModule,
    AuthorizationModule,
    AuthModule,
    CountriesModule,
    LocationsModule,
    ChaptersModule,
    CoordinatorAssignmentsModule,
    StorageModule,
    RegistrationsModule,
    MembersModule,
    HealthModule,
  ],
  providers: [
    {
      provide: StructuredLogger,
      useFactory: () => {
        const level = (process.env.LOG_LEVEL as 'debug' | 'info' | 'warn' | 'error') || 'info';
        return new StructuredLogger('gitpronet-api', level);
      },
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AuthSessionGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RbacGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CountryGuard,
    },
    {
      provide: APP_GUARD,
      useClass: LocalityGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: SecurityContextInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  constructor(private readonly logger: StructuredLogger) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply((req: never, res: never, next: never) => {
        const middleware = new RequestLoggingMiddleware(this.logger);
        middleware.use(req, res, next);
      })
      .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}
