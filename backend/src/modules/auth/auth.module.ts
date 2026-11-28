import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { OidcClientService } from './sso/oidc-client.service';
import { SsoController } from './sso/sso.controller';
import { SsoService } from './sso/sso.service';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [JwtModule.register({}), AccountsModule],
  controllers: [AuthController, SsoController],
  providers: [AuthService, SsoService, OidcClientService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AuthService],
})
export class AuthModule {}
