import type { TransformInput } from '../../common/types/contracts.types';
import {
  IsEmail,
  IsString,
  MinLength,
  MaxLength,
  IsNotEmpty,
  IsDate,
  IsEnum,
  Matches,
  IsBoolean,
  Equals,
  IsIn,
} from 'class-validator';
import { Match } from '../../common/decorators/match.decorator';
import { IsAtLeastYearsOld } from '../../common/decorators/is-at-least-years-old.decorator';
import { Type, Transform } from 'class-transformer';
import { Gender } from '@eduielts/ielts-client';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import {
  AZERBAIJANI_LATIN_NAME_PATTERN,
  normalizeAzerbaijaniLatinName,
} from '../../common/utils/azerbaijani-latin-name.util';
import { SignupLocationDto } from '../../common/dto/signup-location.dto';
import { MINIMUM_ACCOUNT_AGE } from '../../common/constants/age.constants';

export class RegisterDto extends SignupLocationDto {
  @IsEmail({}, { message: 'Email must be a valid email address' })
  @IsNotEmpty({ message: 'Email is required' })
  @MaxLength(200, { message: 'Email must be at most 200 characters long' })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? value.toLowerCase().trim() : value))
  email: string;

  @IsString({ message: 'Password must be a string' })
  @IsNotEmpty({ message: 'Password is required' })
  @MinLength(6, { message: 'Password must be at least 6 characters long' })
  @MaxLength(20, { message: 'Password must be at most 20 characters long' })
  password: string;

  @IsString({ message: 'Confirm password must be a string' })
  @IsNotEmpty({ message: 'Confirm password is required' })
  @Match('password', { message: 'Confirm password must match password' })
  confirmPassword: string;

  @IsString({ message: 'First name must be a string' })
  @IsNotEmpty({ message: 'First name is required' })
  @MaxLength(200, { message: 'First name must be at most 200 characters long' })
  @Matches(AZERBAIJANI_LATIN_NAME_PATTERN, {
    message: 'First name may contain only Latin and Azerbaijani letters',
  })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? normalizeAzerbaijaniLatinName(value) : value))
  firstName: string;

  @IsString({ message: 'Last name must be a string' })
  @IsNotEmpty({ message: 'Last name is required' })
  @MaxLength(200, { message: 'Last name must be at most 200 characters long' })
  @Matches(AZERBAIJANI_LATIN_NAME_PATTERN, {
    message: 'Last name may contain only Latin and Azerbaijani letters',
  })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? normalizeAzerbaijaniLatinName(value) : value))
  lastName: string;

  @IsString({ message: 'Phone number must be a string' })
  @IsNotEmpty({ message: 'Phone number is required' })
  @Transform(({ value }: TransformInput) => {
    if (typeof value !== 'string') return value;
    const normalized = value.trim();
    const parsed = parsePhoneNumberFromString(normalized);
    return parsed?.isValid() ? parsed.number : normalized;
  })
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: 'Phone number must be in E.164 format (e.g. +14155552671)',
  })
  phoneNumber: string;

  @IsString({ message: 'Gender must be a string' })
  @IsNotEmpty({ message: 'Gender is required' })
  @IsEnum(Gender, {
    message: 'Gender must be one of: MALE, FEMALE, PREFER_NOT_TO_SAY',
  })
  gender: Gender;

  @Type(() => Date)
  @IsDate({ message: 'Date of birth must be a valid date' })
  @IsNotEmpty({ message: 'Date of birth is required' })
  @IsAtLeastYearsOld(MINIMUM_ACCOUNT_AGE, {
    message: `You must be at least ${MINIMUM_ACCOUNT_AGE} years old`,
  })
  dateOfBirth: Date;

  @IsString({ message: 'Language must be a string' })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsIn(['az', 'en', 'ru', 'tr'], {
    message: 'Language must be one of: az, en, ru',
  })
  language: string;

  @IsBoolean({ message: 'Terms consent must be boolean' })
  @Equals(true, { message: 'Terms consent is required' })
  acceptTerms: boolean;

  @IsBoolean({ message: 'Privacy consent must be boolean' })
  @Equals(true, { message: 'Privacy consent is required' })
  acceptPrivacy: boolean;
}
