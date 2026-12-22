import { Global, Module } from '@nestjs/common';
import { AuthorizationService } from './authorization.service';
import { CountryContextService } from './country-context.service';
import { CountryGuard } from './guards/country.guard';
import { LocalityGuard } from './guards/locality.guard';
import { RbacGuard } from './guards/rbac.guard';
import { LocationScopeService } from './location-scope.service';

@Global()
@Module({
  providers: [
    AuthorizationService,
    CountryContextService,
    LocationScopeService,
    RbacGuard,
    CountryGuard,
    LocalityGuard,
  ],
  exports: [
    AuthorizationService,
    CountryContextService,
    LocationScopeService,
    RbacGuard,
    CountryGuard,
    LocalityGuard,
  ],
})
export class AuthorizationModule {}
