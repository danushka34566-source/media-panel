import type { UserRole } from './users';

export const roleForNewGoogleUser = (
  isSetupAuthorized: boolean,
  hasSuperAdmin: boolean,
): UserRole => isSetupAuthorized && !hasSuperAdmin
  ? 'superadmin'
  : 'user';
