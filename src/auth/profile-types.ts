import type { AppUser } from './users';
import type { UserPasskey } from './passkey-types';

export type ProfileUser = Omit<
  AppUser,
  'totpSecret' | 'totpLastUsedCounter' | 'loginVerificationNonce' | 'googleSub'
>;
export const publicProfile = (user: AppUser): ProfileUser => {
  const profile = { ...user };
  delete profile.totpSecret;
  delete profile.totpLastUsedCounter;
  delete profile.loginVerificationNonce;
  delete profile.googleSub;
  return profile;
};
export const securityIntents = [
  'password',
  'two-factor',
  'authenticator',
  'mobile',
  'email',
  'username',
  'google',
  'passkeys',
] as const;
export type SecurityIntent = (typeof securityIntents)[number];
export type SecurityMethod = 'passkey' | 'authenticator' | 'email' | 'sms';
export type ProfileSecurityState = {
  user: ProfileUser;
  methods: SecurityMethod[];
  passkeys: UserPasskey[];
  emailAvailable: boolean;
  smsAvailable: boolean;
  verificationRequired: boolean;
};
