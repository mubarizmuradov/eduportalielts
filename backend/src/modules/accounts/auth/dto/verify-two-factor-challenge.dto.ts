import { IsNotEmpty, IsString } from 'class-validator';

export class VerifyTwoFactorChallengeDto {
  @IsString()
  @IsNotEmpty()
  twoFactorToken: string;

  @IsString()
  @IsNotEmpty()
  code: string;
}
