import type { TransformInput } from '../types/contracts.types';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

export class SignupLocationDto {
  @IsString({ message: 'Country must be a string' })
  @IsNotEmpty({ message: 'Country is required' })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z]{2}$/, {
    message: 'Country must be a valid ISO 3166-1 alpha-2 code',
  })
  country: string;

  @ValidateIf((_dto: SignupLocationDto, value: unknown) => value !== undefined && value !== null && value !== '')
  @IsString({ message: 'City must be a string' })
  @IsNotEmpty({ message: 'City is required' })
  @MaxLength(100, { message: 'City must be at most 100 characters long' })
  @Transform(({ value }: TransformInput) => (typeof value === 'string' ? value.trim() : value))
  city?: string | null;
}
