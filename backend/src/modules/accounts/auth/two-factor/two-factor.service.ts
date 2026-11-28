import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from '@eduielts/ielts-client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { authenticator } from 'otplib';
import * as qrcode from 'qrcode';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../../users/application/users.service';
import { TwoFactorSetupResponseDto } from './dto/two-factor-setup-response.dto';
import { findTwoFactorStatus, findTwoFactorUser } from './queries/two-factor.queries';
import {
  claimTwoFactorStep,
  consumeTwoFactorBackupCode,
  disableTwoFactorAuthentication,
  enableTwoFactorAuthentication,
  writeTwoFactorBackupCodes,
  writeTwoFactorSetupSecret,
} from './repositories/two-factor.repository';

@Injectable()
export class TwoFactorAuthenticationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
  ) {
    // authenticator.options = {
    //   window: 1,
    // };
  }

  async generateTwoFactorAuthenticationSecret(userId: string): Promise<TwoFactorSetupResponseDto> {
    const user = await this.usersService.findByIdForAuth(userId);

    if (!user) {
      throw new BadRequestException('User not found');
    }

    if (user.isTwoFactorEnabled) {
      throw new BadRequestException('Two-factor authentication is already enabled');
    }

    const secret = authenticator.generateSecret();
    const appName = this.configService.get<string>('TWO_FACTOR_APP_NAME') || 'EduPortal IELTS';
    const otpauthUrl = authenticator.keyuri(user.email, appName, secret);

    const qrCodeDataUrl = await qrcode.toDataURL(otpauthUrl);

    await writeTwoFactorSetupSecret(this.prisma, userId, {
      twoFactorSecret: secret,
    });

    return new TwoFactorSetupResponseDto(secret, qrCodeDataUrl, otpauthUrl);
  }

  async turnOnTwoFactorAuthentication(
    userId: string,
    code: string,
  ): Promise<{ message: string; backupCodes: string[] }> {
    const user = await findTwoFactorUser(this.prisma, userId);

    if (!user) {
      throw new BadRequestException('User not found');
    }

    if (!user.twoFactorSecret) {
      throw new BadRequestException('Two-factor setup was not initialized.');
    }

    const isTwoFactorCodeValid = await this.verifyTwoFactorCode(user, code, false);
    if (!isTwoFactorCodeValid) {
      throw new BadRequestException('Invalid authentication code');
    }

    const backupCodes = this.generateBackupCodes();
    const hashedBackupCodes = await this.hashBackupCodes(backupCodes);

    await enableTwoFactorAuthentication(this.prisma, userId, {
      isTwoFactorEnabled: true,
      twoFactorBackupCodes: hashedBackupCodes,
    });

    return {
      message: 'Two-factor authentication turned on successfully',
      backupCodes,
    };
  }

  async verifyTwoFactorCode(user: User, code: string, requireEnabled: boolean = true): Promise<boolean> {
    if (!user.twoFactorSecret) {
      throw new UnauthorizedException('Two-factor authentication is not enabled');
    }

    if (requireEnabled && !user.isTwoFactorEnabled) {
      throw new UnauthorizedException('Two-factor authentication is not enabled');
    }

    // checkDelta tells which time step inside the allowed window matched.
    const delta = authenticator.checkDelta(code, user.twoFactorSecret);
    if (delta === null) {
      throw new UnauthorizedException('Invalid authentication code');
    }

    const stepSeconds = authenticator.allOptions().step;
    const step = Math.floor(Date.now() / 1000 / stepSeconds) + delta;
    const claimed = await claimTwoFactorStep(this.prisma, user.id, step);
    if (claimed.count !== 1) {
      throw new UnauthorizedException('Invalid authentication code');
    }

    return true;
  }

  async verifyBackupCode(user: User, code: string): Promise<boolean> {
    if (!user.isTwoFactorEnabled || !user.twoFactorBackupCodes || user.twoFactorBackupCodes.length === 0) {
      throw new UnauthorizedException('Two-factor authentication is not enabled');
    }

    let matchedIndex = -1;

    for (let i = 0; i < user.twoFactorBackupCodes.length; i++) {
      const isMatch = await bcrypt.compare(code, user.twoFactorBackupCodes[i]);
      if (isMatch) {
        matchedIndex = i;
        break;
      }
    }

    if (matchedIndex === -1) {
      throw new UnauthorizedException('Invalid backup code');
    }

    const matchedHash = user.twoFactorBackupCodes[matchedIndex];
    // Remove from the current DB array, atomically claiming this one code.
    const consumed = await consumeTwoFactorBackupCode(this.prisma, user.id, matchedHash);
    if (consumed !== 1) {
      throw new UnauthorizedException('Invalid backup code');
    }

    return true;
  }

  async turnOffTwoFactorAuthentication(userId: string, code: string) {
    const user = await findTwoFactorUser(this.prisma, userId);

    if (!user) {
      throw new BadRequestException('User not found');
    }

    if (code.length === 8) {
      // backup code
      const isBackupCodeValid = await this.verifyBackupCode(user, code);
      if (!isBackupCodeValid) {
        throw new BadRequestException('Invalid backup code');
      }
    } else if (code.length === 6) {
      // two-factor code
      const isTwoFactorCodeValid = await this.verifyTwoFactorCode(user, code);
      if (!isTwoFactorCodeValid) {
        throw new BadRequestException('Invalid authentication code');
      }
    } else {
      throw new BadRequestException('Invalid authentication code or backup code');
    }

    await disableTwoFactorAuthentication(this.prisma, userId, {
      isTwoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorBackupCodes: [],
    });

    return { message: 'Two-factor authentication disabled successfully' };
  }

  async getTwoFactorStatus(userId: string): Promise<boolean> {
    const user = await findTwoFactorStatus(this.prisma, userId);

    if (!user) {
      throw new BadRequestException('User not found');
    }

    return user.isTwoFactorEnabled;
  }

  private generateBackupCodes(count: number = 10): string[] {
    const codes: string[] = [];

    for (let i = 0; i < count; i++) {
      const code = crypto.randomBytes(4).toString('hex').toUpperCase();
      codes.push(code);
    }

    return codes;
  }

  private async hashBackupCodes(codes: string[]): Promise<string[]> {
    const hashedCodes = await Promise.all(
      codes.map(async (code) => {
        return await bcrypt.hash(code, 10);
      }),
    );

    return hashedCodes;
  }

  async regenerateBackupCodes(userId: string, code: string): Promise<{ message: string; backupCodes: string[] }> {
    const user = await findTwoFactorUser(this.prisma, userId);

    if (!user) {
      throw new BadRequestException('User not found');
    }

    if (code.length === 8) {
      // backup code
      const isBackupCodeValid = await this.verifyBackupCode(user, code);
      if (!isBackupCodeValid) {
        throw new BadRequestException('Invalid backup code');
      }
    } else if (code.length === 6) {
      // two-factor code
      const isTwoFactorCodeValid = await this.verifyTwoFactorCode(user, code);
      if (!isTwoFactorCodeValid) {
        throw new BadRequestException('Invalid authentication code');
      }
    } else {
      throw new BadRequestException('Invalid authentication code');
    }

    const backupCodes = this.generateBackupCodes();
    const hashedBackupCodes = await this.hashBackupCodes(backupCodes);

    await writeTwoFactorBackupCodes(this.prisma, userId, {
      twoFactorBackupCodes: hashedBackupCodes,
    });

    return { message: 'Backup codes regenerated successfully', backupCodes };
  }
}
