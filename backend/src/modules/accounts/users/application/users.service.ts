import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Prisma, User } from '@eduielts/ielts-client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { normalizeAndValidateSignupLocation } from '../../common/utils/location-validation';
import {
  CURRENT_PRIVACY_DOCUMENT_HASH,
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_DOCUMENT_HASH,
  CURRENT_TERMS_VERSION,
} from '../../common/constants/legal.constants';
import { RegisterDto } from '../../auth/dto/register.dto';
import { UpdateUserDto } from '../dto/update-user.dto';
import { UserResponseDto } from '../dto/user-response.dto';

type ConsentAudit = { termsConsentAudit: string; privacyConsentAudit: string };
type GoogleProfile = Pick<
  User,
  | 'firstName'
  | 'lastName'
  | 'phoneNumber'
  | 'gender'
  | 'dateOfBirth'
  | 'country'
  | 'city'
  | 'language'
  | 'googleSubject'
> &
  ConsentAudit;
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}
  private consents(audit: ConsentAudit) {
    return {
      termsAccepted: true,
      privacyAccepted: true,
      termsAcceptedAt: new Date(),
      privacyAcceptedAt: new Date(),
      termsVersion: CURRENT_TERMS_VERSION,
      privacyVersion: CURRENT_PRIVACY_VERSION,
      termsDocumentHash: CURRENT_TERMS_DOCUMENT_HASH,
      privacyDocumentHash: CURRENT_PRIVACY_DOCUMENT_HASH,
      ...audit,
    };
  }
  async create(dto: RegisterDto, audit: ConsentAudit) {
    const { password, confirmPassword: _confirmation, acceptTerms: _terms, acceptPrivacy: _privacy, ...profile } = dto;
    const location = normalizeAndValidateSignupLocation(dto.country, dto.city);
    try {
      const user = await this.prisma.user.create({
        data: {
          ...profile,
          ...location,
          password: await bcrypt.hash(password, 10),
          ...this.consents(audit),
        },
      });
      return new UserResponseDto(user);
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('User with this email already exists');
      throw error;
    }
  }
  findByEmail(email: string) {
    return this.prisma.user.findFirst({ where: { email: email.trim().toLowerCase(), deletedAt: null } });
  }
  findByGoogleSubject(googleSubject: string) {
    return this.prisma.user.findFirst({ where: { googleSubject, deletedAt: null } });
  }
  findByIdForAuth(id: string) {
    return this.prisma.user.findFirst({ where: { id, deletedAt: null, isTemp: false } });
  }
  async linkGoogleSubject(id: string, googleSubject: string) {
    const result = await this.prisma.user.updateMany({
      where: { id, deletedAt: null, OR: [{ googleSubject: null }, { googleSubject }] },
      data: { googleSubject, emailVerifiedAt: new Date() },
    });
    if (!result.count) throw new ConflictException('This account is linked to another Google account');
  }
  async createGoogleUser(data: GoogleProfile & { email: string; termsAccepted: boolean; privacyAccepted: boolean }) {
    const { termsConsentAudit, privacyConsentAudit, ...profile } = data;
    try {
      return await this.prisma.user.create({
        data: { ...profile, emailVerifiedAt: new Date(), ...this.consents({ termsConsentAudit, privacyConsentAudit }) },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('Account already exists. Please sign in again.');
      throw error;
    }
  }
  async updateGoogleProfileData(id: string, data: GoogleProfile) {
    const { termsConsentAudit, privacyConsentAudit, ...profile } = data;
    return this.prisma.user.update({
      where: { id },
      data: { ...profile, emailVerifiedAt: new Date(), ...this.consents({ termsConsentAudit, privacyConsentAudit }) },
    });
  }
  async validateUserAndSession(payload: { sub: string; sessionId: string }) {
    const session = await this.prisma.session.findFirst({
      where: {
        id: payload.sessionId,
        userId: payload.sub,
        expiresAt: { gt: new Date() },
        user: { deletedAt: null, isTemp: false, emailVerifiedAt: { not: null } },
      },
      include: { user: true },
    });
    if (!session) throw new UnauthorizedException('Session ended. Please sign in again.');
    await this.prisma.session.updateMany({ where: { id: session.id }, data: { lastAccessedAt: new Date() } });
    return session.user;
  }
  async updatePassword(id: string, password: string) {
    await this.prisma.user.update({ where: { id }, data: { password } });
  }
  async updatePasswordAndRevokeSessions(id: string, password: string) {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { password } }),
      this.prisma.session.deleteMany({ where: { userId: id } }),
    ]);
  }
  async markEmailAsVerified(id: string) {
    await this.prisma.user.update({ where: { id }, data: { emailVerifiedAt: new Date() } });
  }
  async clearPasswordAuth(id: string) {
    const { count } = await this.prisma.user.updateMany({
      where: { id, googleSubject: { not: null } },
      data: { password: null },
    });
    if (!count) throw new BadRequestException('At least one sign-in method must remain enabled.');
  }
  async clearGoogleAuth(id: string) {
    const { count } = await this.prisma.user.updateMany({
      where: { id, password: { not: null } },
      data: { googleSubject: null },
    });
    if (!count) throw new BadRequestException('At least one sign-in method must remain enabled.');
  }
  async update(id: string, dto: UpdateUserDto) {
    if (!Object.values(dto).some((value) => value !== undefined))
      throw new BadRequestException('Provide at least one field');
    const user = await this.findByIdForAuth(id);
    if (!user) throw new UnauthorizedException();
    const location =
      dto.country !== undefined || dto.city !== undefined
        ? normalizeAndValidateSignupLocation(dto.country ?? user.country ?? '', dto.city ?? user.city)
        : {};
    const data: Prisma.UserUpdateInput = { ...dto, ...location, language: dto.language?.toLowerCase() };
    return new UserResponseDto(await this.prisma.user.update({ where: { id }, data }));
  }
}
