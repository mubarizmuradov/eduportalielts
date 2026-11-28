import { UserResponseDto } from '../../users/dto/user-response.dto';
import { Exclude } from 'class-transformer';

export class AuthResponseDto {
  @Exclude()
  access_token: string;

  @Exclude()
  refresh_token: string;

  user: UserResponseDto;

  constructor(accessToken: string, refreshToken: string, user: Partial<UserResponseDto>) {
    this.access_token = accessToken;
    this.refresh_token = refreshToken;
    this.user = new UserResponseDto(user);
  }
}
