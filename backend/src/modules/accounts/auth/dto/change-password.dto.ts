import { IsNotEmpty, IsString, MinLength, MaxLength } from 'class-validator';
import { Match } from '../../common/decorators/match.decorator';

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'Current password is required' })
  currentPassword: string;

  @IsString()
  @IsNotEmpty({ message: 'New password is required' })
  @MinLength(6, { message: 'New password must be at least 6 characters long' })
  @MaxLength(20, { message: 'New password must be at most 20 characters long' })
  newPassword: string;

  @IsString()
  @IsNotEmpty({ message: 'Confirm new password is required' })
  @Match('newPassword', { message: 'Passwords do not match' })
  confirmNewPassword: string;
}
