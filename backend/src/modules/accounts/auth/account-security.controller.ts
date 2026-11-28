import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { CurrentAuth } from '../../auth/auth.guard';
import type { AuthContext } from '../../auth/auth.types';
import { AuthService } from './application/auth.service';
import { IndividualGuard } from './account.guard';
import { bodyAs } from './body';
import { UsersService } from '../users/application/users.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { CreatePasswordDto } from './dto/create-password.dto';
import { UpdateUserDto } from '../users/dto/update-user.dto';
import { TwoFactorAuthenticationCodeDto } from './two-factor/dto/2fa-code.dto';
import { TwoFactorAuthenticationService } from './two-factor/two-factor.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../../../common/storage.service';
import { sniffMime } from '../../../ielts-format/media-sniff';
import { SignInCookies } from './sign-in.cookies';
import { Throttle } from '@nestjs/throttler';

@Controller()
@UseGuards(IndividualGuard)
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class AccountSecurityController extends SignInCookies {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly twoFactor: TwoFactorAuthenticationService,
    private readonly db: PrismaService,
    private readonly storage: StorageService,
    config: ConfigService,
  ) {
    super(config);
  }
  private payload(ctx: AuthContext) {
    return { sub: ctx.user.id, sessionId: ctx.sessionId };
  }
  @Get('auth/profile')
  profile(@CurrentAuth() ctx: AuthContext) {
    return this.auth.getProfile(this.payload(ctx));
  }
  @Patch('users/:id')
  async update(@CurrentAuth() ctx: AuthContext, @Param('id') id: string, @Body() body: unknown) {
    if (id !== ctx.user.id) throw new ForbiddenException();
    return this.users.update(id, await bodyAs(UpdateUserDto, body));
  }
  @Get('auth/sign-in-methods')
  methods(@CurrentAuth() ctx: AuthContext) {
    return this.auth.getSignInMethods(this.payload(ctx));
  }
  @Patch('auth/sign-in-methods/disable-email')
  disableEmail(@CurrentAuth() ctx: AuthContext) {
    return this.auth.disableEmailSignIn(this.payload(ctx));
  }
  @Patch('auth/sign-in-methods/disable-google')
  disableGoogle(@CurrentAuth() ctx: AuthContext) {
    return this.auth.disableGoogleSignIn(this.payload(ctx));
  }
  @Post('auth/create-password')
  @HttpCode(200)
  async createPassword(@CurrentAuth() ctx: AuthContext, @Body() body: unknown) {
    return this.auth.createPassword(this.payload(ctx), await bodyAs(CreatePasswordDto, body));
  }
  @Patch('auth/change-password')
  async changePassword(
    @CurrentAuth() ctx: AuthContext,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.changePassword(this.payload(ctx), await bodyAs(ChangePasswordDto, body));
    res.clearCookie('access_token', this.cookieOptions);
    res.clearCookie('refresh_token', this.cookieOptions);
    return result;
  }
  @Get('auth/sessions')
  sessions(@CurrentAuth() ctx: AuthContext) {
    return this.auth.getActiveSessions(ctx.user.id, ctx.sessionId);
  }
  @Delete('auth/sessions/:id')
  async end(@CurrentAuth() ctx: AuthContext, @Param('id') id: string) {
    await this.auth.terminateSession(ctx.user.id, ctx.sessionId, id);
    return { ok: true };
  }
  @Post('auth/logout-all')
  @HttpCode(200)
  async endAll(@CurrentAuth() ctx: AuthContext, @Res({ passthrough: true }) res: Response) {
    await this.auth.logoutAll(ctx.user.id, ctx.sessionId);
    res.clearCookie('access_token', this.cookieOptions);
    res.clearCookie('refresh_token', this.cookieOptions);
    return { ok: true };
  }
  @Post('auth/2fa/setup')
  @HttpCode(200)
  setup(@CurrentAuth() ctx: AuthContext) {
    return this.twoFactor.generateTwoFactorAuthenticationSecret(ctx.user.id);
  }
  @Get('auth/2fa/2fa-status')
  async status(@CurrentAuth() ctx: AuthContext) {
    return { enabled: await this.twoFactor.getTwoFactorStatus(ctx.user.id) };
  }
  @Post('auth/2fa/turn-on-2fa')
  @HttpCode(200)
  async enable(@CurrentAuth() ctx: AuthContext, @Body() body: unknown) {
    return this.twoFactor.turnOnTwoFactorAuthentication(
      ctx.user.id,
      (await bodyAs(TwoFactorAuthenticationCodeDto, body)).code,
    );
  }
  @Patch('auth/2fa/turn-off-2fa')
  async disable(@CurrentAuth() ctx: AuthContext, @Body() body: unknown) {
    return this.twoFactor.turnOffTwoFactorAuthentication(
      ctx.user.id,
      (await bodyAs(TwoFactorAuthenticationCodeDto, body)).code,
    );
  }
  @Post('auth/2fa/regenerate-backup-codes')
  @HttpCode(200)
  async backups(@CurrentAuth() ctx: AuthContext, @Body() body: unknown) {
    return this.twoFactor.regenerateBackupCodes(ctx.user.id, (await bodyAs(TwoFactorAuthenticationCodeDto, body)).code);
  }
  @Post('users/me/avatar')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('avatar', { storage: memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } }),
  )
  async avatar(@CurrentAuth() ctx: AuthContext, @UploadedFile() file?: Express.Multer.File) {
    const type = file && sniffMime(file.buffer);
    const extension =
      type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : null;
    if (!file || !extension) throw new ForbiddenException('Choose a PNG, JPEG or WebP image up to 3 MB');
    const key = randomUUID() + '.' + extension;
    const previous = await this.users.findByIdForAuth(ctx.user.id);
    if (!previous) throw new ForbiddenException();
    await this.storage.write(['avatars', ctx.user.id], key, file.buffer);
    const avatarUrl = '/api/users/me/avatar/' + key;
    try {
      const { count } = await this.db.user.updateMany({
        where: { id: ctx.user.id, avatarUrl: previous.avatarUrl },
        data: { avatarUrl },
      });
      if (!count) throw new ConflictException('Profile photo changed. Please retry.');
    } catch (error) {
      await this.storage.removeFile(['avatars', ctx.user.id], key).catch(() => undefined);
      throw error;
    }
    await this.removeStoredAvatar(ctx.user.id, previous.avatarUrl);
    return { avatarUrl };
  }
  @Get('users/me/avatar/:key')
  async image(@CurrentAuth() ctx: AuthContext, @Param('key') key: string, @Res() res: Response) {
    if (!/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(key)) throw new ForbiddenException();
    const user = await this.users.findByIdForAuth(ctx.user.id);
    if (user?.avatarUrl !== '/api/users/me/avatar/' + key) throw new ForbiddenException();
    const type = key.endsWith('.png') ? 'image/png' : key.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
    this.storage.send(res, ['avatars', ctx.user.id], key, type);
  }
  @Delete('users/me/avatar')
  async removeAvatar(@CurrentAuth() ctx: AuthContext) {
    const user = await this.users.findByIdForAuth(ctx.user.id);
    if (!user) throw new ForbiddenException();
    const { count } = await this.db.user.updateMany({
      where: { id: user.id, avatarUrl: user.avatarUrl },
      data: { avatarUrl: null },
    });
    if (!count) throw new ConflictException('Profile photo changed. Please retry.');
    await this.removeStoredAvatar(user.id, user.avatarUrl);
    return { ok: true };
  }

  private async removeStoredAvatar(userId: string, url: string | null) {
    const key = url?.match(/^\/api\/users\/me\/avatar\/([0-9a-f-]{36}\.(?:png|jpg|webp))$/)?.[1];
    if (key) await this.storage.removeFile(['avatars', userId], key).catch(() => undefined);
  }
}
