import { Expose, Type } from 'class-transformer';
import { UserResponseDto } from './user-response.dto';
//import { ApiProperty } from '@nestjs/swagger';

export class UserSessionDto {
  //@ApiProperty()
  @Expose()
  @Type(() => UserResponseDto)
  user: UserResponseDto;

  //@ApiProperty()
  @Expose()
  sessionId: string;

  constructor(user: UserResponseDto, sessionId: string) {
    this.user = new UserResponseDto(user);
    this.sessionId = sessionId;
  }
}
