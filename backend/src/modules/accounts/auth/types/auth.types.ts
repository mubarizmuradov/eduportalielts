import type { User } from '@eduielts/ielts-client';
import type { ClientContext } from '../../common/types/contracts.types';
export type AuthenticatedUser = Omit<User, 'password'>;
export type LoginContext = ClientContext;
export type RegisterContext = ClientContext;
export interface TwoFactorChallengeLoginResponse {
  requiresTwoFactor: true;
  message: string;
  twoFactorToken: string;
  email: string;
}
export interface GoogleProfileCompletionTokenPayload {
  purpose: 'google-profile-completion';
  googleSubject: string;
  email: string;
  firstName: string;
  lastName: string;
}
export interface TwoFactorChallengeTokenPayload {
  purpose: 'two-factor-login';
  sub: string;
  email: string;
}
export interface SignInMethodsResponse {
  emailPasswordEnabled: boolean;
  googleEnabled: boolean;
  canDisableEmailPassword: boolean;
  canDisableGoogle: boolean;
}
export interface GoogleAuthUser {
  googleSubject: string;
  email: string;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
}
