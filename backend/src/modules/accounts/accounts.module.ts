import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthService } from './auth/application/auth.service';
import { AuthAttemptsService } from './auth/application/auth-attempts.service';
import { AccountController } from './auth/account.controller';
import { AccountSecurityController } from './auth/account-security.controller';
import { GoogleService } from './auth/google.service';
import { IndividualGuard } from './auth/account.guard';
import { TwoFactorAuthenticationService } from './auth/two-factor/two-factor.service';
import { UsersService } from './users/application/users.service';
import { SessionsService } from './sessions/sessions.service';
import { VerificationService } from './verification/verification.service';
import { MailService } from './mail/mail.service';
import { StorageService } from '../../common/storage.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ secret: config.getOrThrow<string>('IELTS_JWT_SECRET') }),
    }),
  ],
  controllers: [AccountController, AccountSecurityController],
  providers: [
    AuthService,
    AuthAttemptsService,
    UsersService,
    SessionsService,
    VerificationService,
    MailService,
    GoogleService,
    TwoFactorAuthenticationService,
    IndividualGuard,
    StorageService,
  ],
  exports: [AuthService, UsersService, SessionsService],
})
export class AccountsModule {}
