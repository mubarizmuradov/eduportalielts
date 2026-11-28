import type { TransformInput } from '../../common/types/contracts.types';
import { Transform, Type } from 'class-transformer';
import { IsDate, IsEnum, IsIn, IsNotEmpty, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { Gender } from '@eduielts/ielts-client';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { IsAtLeastYearsOld } from '../../common/decorators/is-at-least-years-old.decorator';
import {
  AZERBAIJANI_LATIN_NAME_PATTERN,
  normalizeAzerbaijaniLatinName,
} from '../../common/utils/azerbaijani-latin-name.util';
import { MINIMUM_ACCOUNT_AGE } from '../../common/constants/age.constants';

const ALLOWED_LANGUAGE_CODES = ['AZ', 'RU', 'EN', 'TR'] as const;

export class UpdateUserDto {
  @ValidateIf((_dto, value) => value !== undefined)
  @IsString({ message: 'First name must be a string' })
  @IsNotEmpty({ message: 'First name is required' })
  @MaxLength(200, { message: 'First name must be at most 200 characters long' })
  @Matches(AZERBAIJANI_LATIN_NAME_PATTERN, {
    message: 'First name may contain only Latin and Azerbaijani letters',
  })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? normalizeAzerbaijaniLatinName(value) : value))
  firstName?: string;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsString({ message: 'Last name must be a string' })
  @IsNotEmpty({ message: 'Last name is required' })
  @MaxLength(200, { message: 'Last name must be at most 200 characters long' })
  @Matches(AZERBAIJANI_LATIN_NAME_PATTERN, {
    message: 'Last name may contain only Latin and Azerbaijani letters',
  })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? normalizeAzerbaijaniLatinName(value) : value))
  lastName?: string;

  @ValidateIf((_dto, value) => value !== undefined)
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
  phoneNumber?: string;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsString({ message: 'Gender must be a string' })
  @IsNotEmpty({ message: 'Gender is required' })
  @IsEnum(Gender, {
    message: 'Gender must be one of: MALE, FEMALE, PREFER_NOT_TO_SAY',
  })
  gender?: Gender;

  @ValidateIf((_dto, value) => value !== undefined)
  @Type(() => Date)
  @IsDate({ message: 'Date of birth must be a valid date' })
  @IsNotEmpty({ message: 'Date of birth is required' })
  @IsAtLeastYearsOld(MINIMUM_ACCOUNT_AGE, {
    message: `You must be at least ${MINIMUM_ACCOUNT_AGE} years old`,
  })
  dateOfBirth?: Date;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsString({ message: 'Country must be a string' })
  @IsNotEmpty({ message: 'Country is required' })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z]{2}$/, {
    message: 'Country must be a valid ISO 3166-1 alpha-2 code',
  })
  country?: string;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsString({ message: 'City must be a string' })
  @MaxLength(100, { message: 'City must be at most 100 characters long' })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? value.trim() : value))
  city?: string;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsString({ message: 'Language must be a string' })
  @Transform(({ value }: TransformInput) => {
    if (typeof value !== 'string') return value;
    return value.trim().toUpperCase();
  })
  @IsIn(ALLOWED_LANGUAGE_CODES, {
    message: 'Language must be one of: AZ, RU, EN',
  })
  language?: string;
}
