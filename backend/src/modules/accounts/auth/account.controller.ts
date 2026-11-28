import { Body, Controller, Get, HttpCode, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import countries from '../common/constants/countries.json';
import cities from '../common/constants/azerbaijan_cities.json';
import { Public } from '../../auth/auth.guard';
import { SESSION_COOKIE } from '../../auth/auth.cookies';
import { AuthService } from './application/auth.service';
import { GoogleService } from './google.service';
import { bodyAs } from './body';
import { RegisterDto } from './dto/register.dto';
import { CompleteGoogleProfileDto } from './dto/complete-google-profile.dto';
import { VerificationEmailDto } from './dto/resend-verification-email.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { VerifyResetCodeDto } from './dto/verify-reset-code.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyTwoFactorChallengeDto } from './dto/verify-two-factor-challenge.dto';
import { AuthResponseDto } from './dto/auth-response.dto';
import { SignInCookies } from './sign-in.cookies';
import { parse } from '../../../common/zod';
import { z } from 'zod';

@Controller('auth')
@Public()
export class AccountController extends SignInCookies {
  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleService,
    config: ConfigService,
  ) {
    super(config);
  }
  private context(req: Request) {
    return { userAgent: req.headers['user-agent'], ipAddress: req.ip };
  }

  @Get('options')
  options() {
    return {
      googleEnabled: !!this.config.get('GOOGLE_CLIENT_ID') && !!this.config.get('GOOGLE_CLIENT_SECRET'),
      countries: countries.map((country) => ({ name: country.name, iso2: country.iso2 })),
      cities,
      termsUrl: 'https://eduportal.az/az/terms-of-service',
      privacyUrl: 'https://eduportal.az/az/privacy-notice',
    };
  }
  @Post('register')
  async register(@Body() body: unknown, @Req() req: Request) {
    return this.auth.register(await bodyAs(RegisterDto, body), this.context(req));
  }
  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = parse(
      z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }).strict(),
      body,
    );
    const user = await this.auth.validateUser(data.email, data.password);
    if (!user) throw new UnauthorizedException('Invalid email or password');
    return this.finish(res, await this.auth.login(user, this.context(req)));
  }
  @Post('verify-email')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  async verifyEmail(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.finish(res, await this.auth.verifyEmail(await bodyAs(VerifyEmailDto, body), this.context(req)));
  }
  @Post('resend-verification-email')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  async resend(@Body() body: unknown) {
    return this.auth.resendVerificationEmail(await bodyAs(VerificationEmailDto, body));
  }
  @Post('forgot-password')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  async forgot(@Body() body: unknown) {
    return this.auth.forgotPassword((await bodyAs(ForgotPasswordDto, body)).email);
  }
  @Post('verify-reset-code')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  async verifyReset(@Body() body: unknown) {
    return this.auth.verifyResetCode(await bodyAs(VerifyResetCodeDto, body));
  }
  @Post('reset-password')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  async reset(@Body() body: unknown) {
    return this.auth.resetPassword(await bodyAs(ResetPasswordDto, body));
  }
  @Post('verify-two-factor-challenge')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  async twoFactor(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.finish(
      res,
      await this.auth.verifyTwoFactorChallenge(await bodyAs(VerifyTwoFactorChallengeDto, body), this.context(req)),
    );
  }
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token: unknown = req.cookies?.refresh_token;
    const payload = await this.auth.verifyRefreshCookie(token);
    return this.finish(res, await this.auth.refreshTokens(payload.sub, token as string, payload.sessionId));
  }
  @Get('google')
  async startGoogle(@Query('next') next: unknown, @Res() res: Response) {
    const { url, cookie } = await this.google.start(next);
    res.cookie('ei_google_state', cookie, { ...this.cookieOptions, maxAge: 600_000 });
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, url);
  }
  @Get('google/callback')
  async completeGoogle(@Req() req: Request, @Res() res: Response) {
    res.clearCookie('ei_google_state', this.cookieOptions);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const { result, next } = await this.google.complete(
        req.originalUrl,
        req.cookies?.ei_google_state as string | undefined,
        this.context(req),
      );
      if (result.mode === 'login') {
        this.finish(res, result.auth);
        res.redirect(303, next);
      } else {
        res.clearCookie('access_token', this.cookieOptions);
        res.clearCookie('refresh_token', this.cookieOptions);
        res.clearCookie(SESSION_COOKIE, this.cookieOptions);
        const ticket = await this.auth.createBrowserHandoff({ ...result, next });
        res.cookie('ei_auth_handoff', ticket, { ...this.cookieOptions, maxAge: 15 * 60_000 });
        res.redirect(303, result.mode === 'two-factor' ? '/verify-two-factor' : '/complete-profile');
      }
    } catch {
      res.redirect(303, '/login?error=GOOGLE_SIGN_IN_FAILED');
    }
  }
  @Post('handoff')
  @HttpCode(200)
  handoff(@Req() req: Request) {
    return this.auth.readBrowserHandoff(req.cookies?.ei_auth_handoff as string | undefined);
  }
  @Post('google/complete-profile')
  @HttpCode(200)
  async completeProfile(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.finish(
      res,
      await this.auth.completeGoogleProfile(await bodyAs(CompleteGoogleProfileDto, body), this.context(req)),
    );
  }
  private finish(res: Response, result: AuthResponseDto | { requiresTwoFactor: true }) {
    if ('requiresTwoFactor' in result) return result;
    res.clearCookie(SESSION_COOKIE, this.cookieOptions);
    res.clearCookie('ei_auth_handoff', this.cookieOptions);
    this.setCookies(res, result.access_token, result.refresh_token);
    return { user: result.user };
  }
}
