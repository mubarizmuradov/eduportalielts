import type { SignInMethodsResponse } from '../types/auth.types';
export function buildSignInMethodsResponse(
  password: string | null,
  googleSubject: string | null,
): SignInMethodsResponse {
  const emailPasswordEnabled = !!password;
  const googleEnabled = !!googleSubject;
  return {
    emailPasswordEnabled,
    googleEnabled,
    canDisableEmailPassword: emailPasswordEnabled && googleEnabled,
    canDisableGoogle: emailPasswordEnabled && googleEnabled,
  };
}
