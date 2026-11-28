import { IsEmail, IsNotEmpty } from 'class-validator';

export class VerificationEmailDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;
}
