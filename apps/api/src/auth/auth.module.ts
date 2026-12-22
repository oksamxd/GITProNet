import { Global, Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { IdentityModule } from '../identity/identity.module';
import { AuthController } from './auth.controller';
import { CryptoTokenService } from './crypto-token.service';
import { AuthSessionGuard } from './guards/auth-session.guard';
import { CsrfGuard } from './guards/csrf.guard';
import { OidcClientService } from './oidc-client.service';
import { SessionService } from './session.service';

@Global()
@Module({
  imports: [IdentityModule, AuthorizationModule],
  controllers: [AuthController],
  providers: [CryptoTokenService, OidcClientService, SessionService, AuthSessionGuard, CsrfGuard],
  exports: [CryptoTokenService, OidcClientService, SessionService, AuthSessionGuard, CsrfGuard],
})
export class AuthModule {}
