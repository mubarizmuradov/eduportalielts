import { SystemRole } from '@eduielts/ielts-client';
import { Exclude, Expose } from 'class-transformer';

@Exclude()
export class UserResponseDto {
  @Expose()
  id: string;
  @Expose()
  email: string;
  @Expose()
  firstName: string;
  @Expose()
  lastName: string;
  @Expose()
  phoneNumber: string;
  @Expose()
  gender: string;
  @Expose()
  dateOfBirth: Date;
  @Expose()
  country: string | null;
  @Expose()
  city: string | null;
  @Expose()
  avatarUrl: string | null;
  @Expose()
  language: string;
  @Expose()
  role: SystemRole;
  @Expose()
  emailVerifiedAt: Date | null;
  @Expose()
  isTwoFactorEnabled: boolean;
  // @Expose()
  // createdAt: Date;
  // @Expose()
  // updatedAt: Date;

  constructor(partial: Partial<UserResponseDto>) {
    const fields = [
      'id',
      'email',
      'firstName',
      'lastName',
      'phoneNumber',
      'gender',
      'dateOfBirth',
      'country',
      'city',
      'avatarUrl',
      'language',
      'role',
      'emailVerifiedAt',
      'isTwoFactorEnabled',
    ] as const;
    for (const field of fields) Object.assign(this, { [field]: partial[field] });
  }
}
