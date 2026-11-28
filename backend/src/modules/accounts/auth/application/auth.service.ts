import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { VerificationType } from '@eduielts/ielts-client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Logger } from '@nestjs/common';
import type { MessageResult } from '../../common/types/contracts.types';
import { normalizeAndValidateSignupLocation } from '../../common/utils/location-validation';
import { MailService } from '../../mail/mail.service';
import { SessionResponseDto } from '../../sessions/dto/session-response.dto';
import { SessionsService } from '../../sessions/sessions.service';
import { UsersService } from '../../users/application/users.service';
import { UserResponseDto } from '../../users/dto/user-response.dto';
import { UserSessionDto } from '../../users/dto/user-session.dto';
import { VerificationService } from '../../verification/verification.service';
import { AuthResponseDto } from '../dto/auth-response.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { CompleteGoogleProfileDto, normalizeGoogleProfilePhone } from '../dto/complete-google-profile.dto';
import { CreatePasswordDto } from '../dto/create-password.dto';
import { RegisterDto } from '../dto/register.dto';
import { VerificationEmailDto } from '../dto/resend-verification-email.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { VerifyEmailDto } from '../dto/verify-email.dto';
import { VerifyResetCodeDto } from '../dto/verify-reset-code.dto';
import { VerifyTwoFactorChallengeDto } from '../dto/verify-two-factor-challenge.dto';
import { buildSignInMethodsResponse } from '../mappers/sign-in-methods.mapper';
import type { GoogleAuthUser } from '../types/auth.types';
import { TwoFactorAuthenticationService } from '../two-factor/two-factor.service';

import type {
  AuthenticatedUser,
  GoogleProfileCompletionTokenPayload,
  LoginContext,
  RegisterContext,
  SignInMethodsResponse,
  TwoFactorChallengeLoginResponse,
  TwoFactorChallengeTokenPayload,
} from '../types/auth.types';
import { jwtExpiresIn } from '../utils/jwt-options.util';
import { AuthAttemptsService } from './auth-attempts.service';
export type { LoginContext, RegisterContext, SignInMethodsResponse } from '../types/auth.types';

/** Compared against when no account exists, to keep bcrypt timing equal. */
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

/** A code sent for an unknown address fails exactly like a wrong code. */
async function rejectCodeWithoutOwner(code: string): Promise<never> {
  await bcrypt.compare(code, DUMMY_HASH);
  throw new BadRequestException('Invalid verification code');
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly refreshInFlight = new Map<string, Promise<AuthResponseDto>>();
  private readonly refreshReplays = new Map<
    string,
    {
      token: string;
      hash: string;
      previous: Map<string, number>;
    }
  >();

  constructor(
    private readonly usersService: UsersService,
    private readonly sessionsService: SessionsService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly verificationService: VerificationService,
    private readonly twoFactorAuthenticationService: TwoFactorAuthenticationService,
    private readonly authAttempts: AuthAttemptsService,
  ) {}

  async register(registerDto: RegisterDto, context: RegisterContext): Promise<MessageResult> {
    const consentAudit = await this.buildConsentAuditPayload(context);
    const user = await this.usersService.create(registerDto, consentAudit);

    const code = await this.verificationService.createVerification(user.id, VerificationType.EMAIL_VERIFICATION);

    await this.mailService.sendEmailVerificationCode(
      user.email,
      code,
      user.firstName + ' ' + user.lastName,
      user.language,
    );

    return {
      message: 'User registered successfully. Please check your email to verify your account.',
    };
  }

  handleGoogleCallback(googleUser: GoogleAuthUser, context: RegisterContext) {
    if (!googleUser.emailVerified) throw new UnauthorizedException('Google account email is not verified.');
    return this.handleGoogleSignIn(googleUser, context);
  }

  private async handleGoogleSignIn(identity: GoogleAuthUser, context: RegisterContext) {
    let user = await this.usersService.findByGoogleSubject(identity.googleSubject);
    if (!user) {
      user = await this.usersService.findByEmail(identity.email);
      if (user) {
        await this.usersService.linkGoogleSubject(user.id, identity.googleSubject);
        user = await this.usersService.findByIdForAuth(user.id);
      }
    }
    if (user) {
      const auth = await this.login(user, context);
      return 'requiresTwoFactor' in auth
        ? { mode: 'two-factor' as const, challenge: auth }
        : { mode: 'login' as const, auth };
    }
    const payload: GoogleProfileCompletionTokenPayload = {
      purpose: 'google-profile-completion',
      googleSubject: identity.googleSubject,
      email: identity.email,
      firstName: identity.firstName,
      lastName: identity.lastName,
    };
    const token = await this.jwtService.signAsync(payload, {
      secret: this.configService.getOrThrow<string>('IELTS_JWT_SECRET'),
      expiresIn: '15m',
    });
    return {
      mode: 'complete-profile' as const,
      token,
      email: identity.email,
      firstName: identity.firstName,
      lastName: identity.lastName,
    };
  }

  async completeGoogleProfile(dto: CompleteGoogleProfileDto, context: RegisterContext) {
    const payload = await this.verifyGoogleProfileCompletionToken(dto.token);
    const user =
      (await this.usersService.findByGoogleSubject(payload.googleSubject)) ??
      (await this.usersService.findByEmail(payload.email));
    if (user) {
      await this.usersService.linkGoogleSubject(user.id, payload.googleSubject);
      const updated = await this.usersService.findByIdForAuth(user.id);
      if (!updated) throw new UnauthorizedException();
      return this.login(updated, context);
    }
    const created = await this.usersService.createGoogleUser({
      email: payload.email,
      googleSubject: payload.googleSubject,
      firstName: dto.firstName,
      lastName: dto.lastName,
      phoneNumber: normalizeGoogleProfilePhone(dto.phoneNumber),
      gender: dto.gender,
      dateOfBirth: dto.dateOfBirth,
      language: dto.language,
      ...normalizeAndValidateSignupLocation(dto.country, dto.city),
      termsAccepted: true,
      privacyAccepted: true,
      ...(await this.buildConsentAuditPayload(context)),
    });
    return this.login(created, context);
  }

  async verifyEmail(
    verifyEmailDto: VerifyEmailDto,
    context: LoginContext = {},
  ): Promise<AuthResponseDto | TwoFactorChallengeLoginResponse> {
    const user = await this.usersService.findByEmail(verifyEmailDto.email);

    // Unknown and already verified addresses answer like a wrong code, so the
    // response never tells whether an address is registered.
    if (!user || user.emailVerifiedAt) {
      return rejectCodeWithoutOwner(verifyEmailDto.code);
    }

    await this.verificationService.consumeCode(user.id, VerificationType.EMAIL_VERIFICATION, verifyEmailDto.code, {});

    await this.usersService.markEmailAsVerified(user.id);
    await this.verificationService.deleteByUserAndType(user.id, VerificationType.EMAIL_VERIFICATION);
    this.sendInBackground('send welcome email', () =>
      this.mailService.sendWelcomeEmail(user.email, user.firstName + ' ' + user.lastName, user.language),
    );

    const verifiedUser = await this.usersService.findByIdForAuth(user.id);
    if (!verifiedUser) {
      throw new UnauthorizedException('User not found after email verification.');
    }
    return this.login(verifiedUser, context);
  }

  async resendVerificationEmail(verificationEmailDto: VerificationEmailDto): Promise<MessageResult> {
    const user = await this.usersService.findByEmail(verificationEmailDto.email);

    // The code is sent in the background and request-limit errors stay
    // internal, so every address gets the same answer in the same time.
    if (user && !user.emailVerifiedAt) {
      this.sendInBackground('resend verification email', async () => {
        const code = await this.verificationService.createVerification(user.id, VerificationType.EMAIL_VERIFICATION);
        await this.mailService.sendEmailVerificationCode(
          user.email,
          code,
          user.firstName + ' ' + user.lastName,
          user.language,
        );
      });
    }

    return {
      message: 'If the email exists, a verification code has been sent',
    };
  }

  async validateUser(email: string, pass: string): Promise<AuthenticatedUser | null> {
    const user = await this.usersService.findByEmail(email);

    if (!user || user.isTemp || !user.password) {
      // Same bcrypt cost as a real check, so timing does not reveal the account.
      await bcrypt.compare(pass, DUMMY_HASH);
      return null;
    }

    this.authAttempts.assertNotLocked(user.loginLockedUntil, 'login');

    if (!(await bcrypt.compare(pass, user.password))) {
      await this.authAttempts.recordFailure(user.id, 'login');
      return null;
    }

    await this.authAttempts.recordSuccess(
      {
        id: user.id,
        failedCount: user.loginFailedCount,
        lockedUntil: user.loginLockedUntil,
      },
      'login',
    );

    const { password, ...result } = user;
    void password;
    return result;
  }

  async login(
    user: AuthenticatedUser,
    context: LoginContext,
  ): Promise<AuthResponseDto | TwoFactorChallengeLoginResponse> {
    if (user.isTemp) {
      throw new ForbiddenException({
        message: 'Account setup is not complete.',
        error: 'TEMP_USER_ACCOUNT',
        email: user.email,
      });
    }

    if (!user.emailVerifiedAt) {
      throw new ForbiddenException({
        message: 'Email address is not verified.',
        error: 'EMAIL_NOT_VERIFIED',
        email: user.email,
      });
    }

    if (user.isTwoFactorEnabled) {
      const twoFactorToken = await this.createTwoFactorChallengeToken(user.id, user.email);
      return {
        requiresTwoFactor: true,
        message: 'Two-factor authentication required!',
        twoFactorToken,
        email: user.email,
      };
    }
    return this.createAuthenticatedSession(user, context);
  }

  async verifyTwoFactorChallenge(
    verifyTwoFactorChallengeDto: VerifyTwoFactorChallengeDto,
    context: LoginContext,
  ): Promise<AuthResponseDto> {
    const payload = await this.verifyTwoFactorChallengeToken(verifyTwoFactorChallengeDto.twoFactorToken);
    const user = await this.usersService.findByIdForAuth(payload.sub);

    if (!user || user.email !== payload.email) {
      throw new UnauthorizedException('Invalid two-factor challenge');
    }

    if (!user.isTwoFactorEnabled) {
      throw new BadRequestException('Two-factor authentication is not enabled');
    }

    if (!user.emailVerifiedAt) {
      throw new ForbiddenException({
        message: 'Email address is not verified.',
        error: 'EMAIL_NOT_VERIFIED',
        email: user.email,
      });
    }

    this.authAttempts.assertNotLocked(user.twoFactorLockedUntil, 'twoFactor');

    try {
      await this.verifyTwoFactorLoginCode(user, verifyTwoFactorChallengeDto.code);
    } catch (error) {
      await this.authAttempts.recordFailure(user.id, 'twoFactor');
      throw error;
    }

    await this.authAttempts.recordSuccess(
      {
        id: user.id,
        failedCount: user.twoFactorFailedCount,
        lockedUntil: user.twoFactorLockedUntil,
      },
      'twoFactor',
    );

    return this.createAuthenticatedSession(user, context);
  }

  private async verifyTwoFactorLoginCode(
    user: NonNullable<Awaited<ReturnType<UsersService['findByIdForAuth']>>>,
    code: string,
  ): Promise<void> {
    if (code.length === 6) {
      const isTwoFactorCodeValid = await this.twoFactorAuthenticationService.verifyTwoFactorCode(user, code);
      if (!isTwoFactorCodeValid) {
        throw new BadRequestException('Invalid authentication code');
      }
    } else if (code.length === 8) {
      const isBackupCodeValid = await this.twoFactorAuthenticationService.verifyBackupCode(user, code);
      if (!isBackupCodeValid) {
        throw new BadRequestException('Invalid backup code');
      }
    } else {
      throw new BadRequestException('Invalid authentication code');
    }
  }

  // async verifyBackupCodeLogin(
  //   verifyBackupLoginDto: VerifyBackupLoginDto,
  //   context: LoginContext,
  // ): Promise<AuthResponseDto> {
  //   const user = await this.validateUser(
  //     verifyBackupLoginDto.email,
  //     verifyBackupLoginDto.password,
  //   );

  //   if (!user) {
  //     throw new UnauthorizedException('Invalid credentials');
  //   }

  //   if (!user.isTwoFactorEnabled) {
  //     throw new BadRequestException('Two-factor authentication is not enabled');
  //   }

  //   if (!user.emailVerifiedAt) {
  //     throw new ForbiddenException({
  //       message: 'Email address is not verified.',
  //       error: 'EMAIL_NOT_VERIFIED',
  //       email: user.email,
  //     });
  //   }

  //   await this.twoFactorAuthenticationService.verifyBackupCode(
  //     user,
  //     verifyBackupLoginDto.code,
  //   );

  //   const deviceType = await this.sessionsService.parseDeviceType(context.userAgent);
  //   const refreshExpiresIn = this.configService.getOrThrow<string>('INDIVIDUAL_REFRESH_TTL');
  //   const expiresAt = this.calculateExpirationDate(refreshExpiresIn);

  //   const tempToken = crypto.randomUUID();

  //   const session = await this.sessionsService.createSession({
  //     userId: user.id,
  //     deviceType,
  //     refreshToken: tempToken,
  //     userAgent: context.userAgent,
  //     ipAddress: context.ipAddress,
  //     expiresAt,
  //   });

  //   const tokens = await this.getTokens(user.id, user.email, user.role, session.id);
  //   await this.sessionsService.updateSessionToken(session.id, tokens.refresh_token);

  //   return new AuthResponseDto(
  //     tokens.access_token,
  //     tokens.refresh_token,
  //     user,
  //   );
  // }

  async logout(userId: string, sessionId: string): Promise<void> {
    await this.usersService.validateUserAndSession({
      sub: userId,
      sessionId,
    });
    await this.sessionsService.removeSession(sessionId);
  }

  async logoutAll(userId: string, sessionId: string): Promise<void> {
    await this.usersService.validateUserAndSession({
      sub: userId,
      sessionId,
    });
    await this.sessionsService.removeAllUserSessions(userId);
  }

  async terminateSession(userId: string, currenSessionId: string, terminateSessionId: string): Promise<void> {
    await this.usersService.validateUserAndSession({
      sub: userId,
      sessionId: currenSessionId,
    });
    if (currenSessionId === terminateSessionId) {
      throw new ForbiddenException('Cannot terminate current session');
    }
    await this.sessionsService.removeUserSession(userId, terminateSessionId);
  }

  async refreshTokens(userId: string, refreshToken: string, sessionId: string): Promise<AuthResponseDto> {
    const key = `${userId}:${sessionId}:${crypto.createHash('sha256').update(refreshToken).digest('hex')}`;
    const pending = this.refreshInFlight.get(key);
    if (pending) return pending;
    const request = this.refreshTokensOnce(userId, refreshToken, sessionId).finally(() =>
      this.refreshInFlight.delete(key),
    );
    this.refreshInFlight.set(key, request);
    return request;
  }

  private async refreshTokensOnce(userId: string, refreshToken: string, sessionId: string): Promise<AuthResponseDto> {
    const session = await this.sessionsService.findSessionById(sessionId);
    if (!session) {
      throw new ForbiddenException('Session not found. Please login again.');
    }

    if (session.userId !== userId) {
      throw new ForbiddenException('Access Denied');
    }

    if (session.expiresAt <= new Date()) {
      await this.sessionsService.removeSession(sessionId);
      throw new ForbiddenException('Session expired. Please login again.');
    }

    const isValid = await this.sessionsService.verifyRefreshToken(refreshToken, session.hashedRefreshToken);
    let cached = this.refreshReplays.get(sessionId);
    if (cached && cached.hash !== session.hashedRefreshToken) {
      this.refreshReplays.delete(sessionId);
      cached = undefined;
    }
    const fingerprint = crypto.createHash('sha256').update(refreshToken).digest('hex');
    if (!isValid && (cached?.previous.get(fingerprint) ?? 0) <= Date.now()) {
      throw new ForbiddenException('Refresh token is no longer valid. Please login again.');
    }

    const userEntity = await this.usersService.findByIdForAuth(userId);
    if (!userEntity) {
      throw new ForbiddenException('User not found');
    }

    const tokens = await this.getTokens(userEntity.id, userEntity.email, userEntity.role, session.id);
    if (!isValid) {
      return new AuthResponseDto(tokens.access_token, cached!.token, userEntity);
    }
    // JWT_EXPIRES_IN supplies this signed token's lifetime; add one minute.
    const access = this.jwtService.decode<{ exp: number; iat: number }>(tokens.access_token);
    const graceMs = (access.exp - access.iat) * 1000 + 60_000;
    const refreshExpiresIn = this.configService.getOrThrow<string>('INDIVIDUAL_REFRESH_TTL');
    const expiresAt = this.calculateExpirationDate(refreshExpiresIn);

    const hash = await this.sessionsService.rotateSession(session, tokens.refresh_token, expiresAt);
    if (!hash) throw new ForbiddenException('Session changed. Please retry or login again.');

    const replay = cached ?? {
      token: '',
      hash: '',
      previous: new Map<string, number>(),
    };
    replay.token = tokens.refresh_token;
    replay.hash = hash;
    replay.previous.set(fingerprint, Date.now() + graceMs);
    this.refreshReplays.set(sessionId, replay);
    setTimeout(() => {
      replay.previous.delete(fingerprint);
      if (!replay.previous.size && this.refreshReplays.get(sessionId) === replay) {
        this.refreshReplays.delete(sessionId);
      }
    }, graceMs).unref();

    return new AuthResponseDto(tokens.access_token, tokens.refresh_token, userEntity);
  }

  async getActiveSessions(userId: string, currentSessionId?: string): Promise<SessionResponseDto[]> {
    if (!userId || !currentSessionId) {
      throw new UnauthorizedException('Invalid token payload');
    }
    const sessions = await this.sessionsService.findAllUserSessions(userId);
    if (!sessions || sessions.length === 0) {
      throw new UnauthorizedException('Sessions not found');
    }
    return sessions.map((session) => new SessionResponseDto(session, currentSessionId));
  }

  async getProfile(payload: { sub: string; sessionId: string }): Promise<UserSessionDto> {
    const user = await this.usersService.validateUserAndSession(payload);
    const sessionUser = {
      ...user,
      avatarUrl: user.avatarUrl,
    };

    return new UserSessionDto(sessionUser, payload.sessionId);
  }

  async getSignInMethods(payload: { sub: string; sessionId: string }): Promise<SignInMethodsResponse> {
    const user = await this.usersService.validateUserAndSession(payload);
    return buildSignInMethodsResponse(user.password, user.googleSubject);
  }

  async disableEmailSignIn(payload: { sub: string; sessionId: string }): Promise<SignInMethodsResponse> {
    const user = await this.usersService.validateUserAndSession(payload);
    const methods = buildSignInMethodsResponse(user.password, user.googleSubject);

    if (!methods.emailPasswordEnabled) {
      throw new BadRequestException('Email/password sign-in is already disabled.');
    }
    if (!methods.canDisableEmailPassword) {
      throw new BadRequestException('At least one sign-in method must remain enabled.');
    }

    await this.usersService.clearPasswordAuth(user.id);
    return buildSignInMethodsResponse(null, user.googleSubject);
  }

  async disableGoogleSignIn(payload: { sub: string; sessionId: string }): Promise<SignInMethodsResponse> {
    const user = await this.usersService.validateUserAndSession(payload);
    const methods = buildSignInMethodsResponse(user.password, user.googleSubject);

    if (!methods.googleEnabled) {
      throw new BadRequestException('Google sign-in is already disabled.');
    }
    if (!methods.canDisableGoogle) {
      throw new BadRequestException('At least one sign-in method must remain enabled.');
    }

    await this.usersService.clearGoogleAuth(user.id);
    return buildSignInMethodsResponse(user.password, null);
  }

  async getTokens(userId: string, email: string, role: string, sessionId: string) {
    const payload = { sub: userId, email, role, sessionId, typ: 'ielts-individual' };

    const [at, rt] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.configService.getOrThrow<string>('IELTS_JWT_SECRET'),
        expiresIn: jwtExpiresIn(this.configService.getOrThrow<unknown>('INDIVIDUAL_ACCESS_TTL')),
      }),
      this.jwtService.signAsync(payload, {
        secret: this.configService.getOrThrow<string>('IELTS_REFRESH_SECRET'),
        jwtid: crypto.randomUUID(),
        expiresIn: jwtExpiresIn(this.configService.getOrThrow<unknown>('INDIVIDUAL_REFRESH_TTL')),
      }),
    ]);

    return { access_token: at, refresh_token: rt };
  }

  async forgotPassword(email: string): Promise<MessageResult> {
    const user = await this.usersService.findByEmail(email);

    // Sent in the background with limit errors kept internal: the answer and
    // its timing are the same whether or not the address is registered.
    if (user && !user.isTemp && user.password) {
      this.sendInBackground('password reset', async () => {
        const code = await this.verificationService.createVerification(user.id, VerificationType.PASSWORD_RESET);
        await this.mailService.sendPasswordResetCode(email, code, user.language);
      });
    }

    return { message: 'If the email exists, a reset code has been sent' };
  }

  /** Runs mail work after the response; failures are logged, never returned. */
  private sendInBackground(mail: string, work: () => Promise<void>): void {
    work().catch((error: unknown) => {
      this.logger.warn({
        event: 'auth.background_mail.send_failed',
        message: 'Background {mail} send failed: {reason}',
        fields: {
          mail,
          reason: error instanceof Error ? error.message : String(error),
        },
      });
    });
  }

  async verifyResetCode(verifyResetCodeDto: VerifyResetCodeDto): Promise<{ valid: boolean; message: string }> {
    const user = await this.usersService.findByEmail(verifyResetCodeDto.email);

    if (!user || user.isTemp || !user.password) {
      return rejectCodeWithoutOwner(verifyResetCodeDto.code);
    }

    const isValid = await this.verificationService.verifyCode(
      user.id,
      VerificationType.PASSWORD_RESET,
      verifyResetCodeDto.code,
    );

    return { valid: isValid, message: 'Reset code verified successfully' };
  }

  async resetPassword(resetPasswordDto: ResetPasswordDto): Promise<MessageResult> {
    const user = await this.usersService.findByEmail(resetPasswordDto.email);

    if (!user || user.isTemp || !user.password) {
      return rejectCodeWithoutOwner(resetPasswordDto.code);
    }

    await this.verificationService.consumeCode(user.id, VerificationType.PASSWORD_RESET, resetPasswordDto.code);

    const isSamePassword = await bcrypt.compare(resetPasswordDto.password, user.password);
    if (isSamePassword) {
      throw new BadRequestException('New password must be different from current password');
    }

    const hashedPassword = await bcrypt.hash(resetPasswordDto.password, 10);
    await this.usersService.updatePasswordAndRevokeSessions(user.id, hashedPassword);
    await this.mailService.sendPasswordChangedNotification(
      user.email,
      user.firstName + ' ' + user.lastName,
      user.language,
    );

    await this.verificationService.deleteByUserAndType(user.id, VerificationType.PASSWORD_RESET);

    return { message: 'Password has been reset successfully' };
  }

  async changePassword(
    payload: { sub: string; sessionId: string },
    changePasswordDto: ChangePasswordDto,
  ): Promise<MessageResult> {
    const user = await this.usersService.validateUserAndSession(payload);
    if (!user.password) {
      throw new BadRequestException('Email/password sign-in is not enabled for this account');
    }

    const isCurrentPasswordValid = await bcrypt.compare(changePasswordDto.currentPassword, user.password);
    if (!isCurrentPasswordValid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const isSamePassword = await bcrypt.compare(changePasswordDto.newPassword, user.password);
    if (isSamePassword) {
      throw new BadRequestException('New password must be different from current password');
    }

    const hashedPassword = await bcrypt.hash(changePasswordDto.newPassword, 10);
    await this.usersService.updatePasswordAndRevokeSessions(user.id, hashedPassword);
    await this.mailService.sendPasswordChangedNotification(
      user.email,
      user.firstName + ' ' + user.lastName,
      user.language,
    );

    return { message: 'Password changed successfully' };
  }

  async createPassword(
    payload: { sub: string; sessionId: string },
    createPasswordDto: CreatePasswordDto,
  ): Promise<{ message: string; signInMethods: SignInMethodsResponse }> {
    const user = await this.usersService.validateUserAndSession(payload);
    if (user.password) {
      throw new BadRequestException('Email/password sign-in is already enabled for this account');
    }

    const hashedPassword = await bcrypt.hash(createPasswordDto.newPassword, 10);
    await this.usersService.updatePassword(user.id, hashedPassword);

    return {
      message: 'Password created successfully',
      signInMethods: buildSignInMethodsResponse(hashedPassword, user.googleSubject),
    };
  }

  private calculateExpirationDate(expiresIn: string): Date {
    const now = new Date();
    const match = expiresIn.match(/^(\d+)([smhd])$/);

    if (!match) {
      return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    }

    const value = parseInt(match[1], 10);
    const unit = match[2];

    switch (unit) {
      case 's':
        return new Date(now.getTime() + value * 1000);
      case 'm':
        return new Date(now.getTime() + value * 60 * 1000);
      case 'h':
        return new Date(now.getTime() + value * 60 * 60 * 1000);
      case 'd':
        return new Date(now.getTime() + value * 24 * 60 * 60 * 1000);
      default:
        return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    }
  }

  private async buildConsentAuditPayload(context: RegisterContext) {
    const deviceType = await this.sessionsService.parseDeviceType(context.userAgent);
    const timestamp = new Date().toISOString();
    const ipAddress = (context.ipAddress || 'unknown').trim() || 'unknown';
    const audit = `${timestamp}|ip=${ipAddress}|device=${deviceType}`;

    return {
      termsConsentAudit: audit,
      privacyConsentAudit: audit,
    };
  }

  private async verifyGoogleProfileCompletionToken(token: string): Promise<GoogleProfileCompletionTokenPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<GoogleProfileCompletionTokenPayload>(token, {
        secret: this.configService.getOrThrow<string>('IELTS_JWT_SECRET'),
      });

      if (payload.purpose !== 'google-profile-completion') {
        throw new BadRequestException('Invalid Google profile completion token.');
      }

      const subject = payload.googleSubject;
      if (!subject || !payload.email) {
        throw new BadRequestException('Google profile completion token is incomplete.');
      }

      return payload;
    } catch {
      throw new BadRequestException('Google profile completion token is invalid or expired.');
    }
  }

  private async createAuthenticatedSession(user: AuthenticatedUser, context: LoginContext): Promise<AuthResponseDto> {
    const deviceType = await this.sessionsService.parseDeviceType(context.userAgent);
    const refreshExpiresIn = this.configService.getOrThrow<string>('INDIVIDUAL_REFRESH_TTL');
    const expiresAt = this.calculateExpirationDate(refreshExpiresIn);

    const tempToken = crypto.randomUUID();

    const session = await this.sessionsService.createSession({
      userId: user.id,
      deviceType,
      refreshToken: tempToken,
      userAgent: context.userAgent,
      ipAddress: context.ipAddress,
      expiresAt,
    });

    const tokens = await this.getTokens(user.id, user.email, user.role, session.id);
    await this.sessionsService.updateSessionToken(session.id, tokens.refresh_token);

    return new AuthResponseDto(tokens.access_token, tokens.refresh_token, user);
  }

  private async createTwoFactorChallengeToken(userId: string, email: string): Promise<string> {
    return this.jwtService.signAsync(
      {
        purpose: 'two-factor-login',
        sub: userId,
        email,
      } as TwoFactorChallengeTokenPayload,
      {
        secret: this.configService.getOrThrow<string>('IELTS_JWT_SECRET'),
        expiresIn: '10m',
      },
    );
  }

  private async verifyTwoFactorChallengeToken(token: string): Promise<TwoFactorChallengeTokenPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<TwoFactorChallengeTokenPayload>(token, {
        secret: this.configService.getOrThrow<string>('IELTS_JWT_SECRET'),
      });

      if (payload.purpose !== 'two-factor-login' || !payload.sub || !payload.email) {
        throw new BadRequestException('Invalid two-factor challenge token.');
      }

      return payload;
    } catch {
      throw new BadRequestException('Two-factor challenge token is invalid or expired.');
    }
  }

  async resolveAccessCookie(token: string) {
    let payload: { sub: string; sessionId: string; typ: string };
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: this.configService.getOrThrow<string>('IELTS_JWT_SECRET'),
        algorithms: ['HS256'],
      });
    } catch {
      return null;
    }
    if (payload.typ !== 'ielts-individual' || !payload.sub || !payload.sessionId) return null;
    try {
      const user = await this.usersService.validateUserAndSession(payload);
      return {
        user: { ...new UserResponseDto(user), accountType: 'INDIVIDUAL' as const, isSystemAdmin: false },
        sessionId: payload.sessionId,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) return null;
      throw error;
    }
  }

  async verifyRefreshCookie(token: unknown) {
    if (typeof token !== 'string') throw new UnauthorizedException('Refresh token is missing');
    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string; sessionId: string; typ: string }>(token, {
        secret: this.configService.getOrThrow<string>('IELTS_REFRESH_SECRET'),
        algorithms: ['HS256'],
      });
      if (payload.typ !== 'ielts-individual' || !payload.sub || !payload.sessionId) throw new Error();
      return payload;
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  async logoutRefreshCookie(token: unknown) {
    const payload = await this.verifyRefreshCookie(token).catch(() => null);
    if (!payload || typeof token !== 'string') return;
    const session = await this.sessionsService.findSessionById(payload.sessionId);
    if (
      session?.userId === payload.sub &&
      (await this.sessionsService.verifyRefreshToken(token, session.hashedRefreshToken))
    ) {
      await this.sessionsService.removeSession(session.id);
    }
  }

  createBrowserHandoff(result: unknown) {
    return this.jwtService.signAsync({ typ: 'ielts-browser-handoff', result }, { expiresIn: '15m' });
  }
  async readBrowserHandoff(token: string | undefined) {
    if (!token) throw new UnauthorizedException('Sign-in expired');
    const payload = await this.jwtService.verifyAsync<{ typ: string; result: unknown }>(token, {
      algorithms: ['HS256'],
    });
    if (payload.typ !== 'ielts-browser-handoff') throw new UnauthorizedException('Invalid sign-in');
    return payload.result;
  }
}
