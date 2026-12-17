'use server';

import { revalidatePath } from 'next/cache';
import { PATH_ROOT } from '@/app/path';
import { getLoginVerificationEmailError } from './email-delivery';
import { runAuthenticatedAdminServerAction } from './server';
import { getSiteAccessSettings, saveSiteAccessSettings } from './site-access';
import { parseSiteAccessSettings } from './site-access-schema';
import { PendingRegistrationsError } from './registration-policy';

export type SiteAccessSettingsActionState = {
  saved?: boolean
  error?: string
  reviewRequired?: boolean
};

export const saveSiteAccessSettingsAction = async (
  _state: SiteAccessSettingsActionState,
  formData: FormData,
): Promise<SiteAccessSettingsActionState> =>
  runAuthenticatedAdminServerAction(async () => {
    try {
      const settings = parseSiteAccessSettings({
        siteVisibility: formData.get('siteVisibility'),
        newRegistrationsEnabled: formData.has('newRegistrationsEnabled'),
        registrationApprovalRequired: formData.has('registrationApprovalRequired')
          ? formData.get('registrationApprovalRequired')
          : (await getSiteAccessSettings())?.registrationApprovalRequired ?? false,
        loginVerificationRequired:
          formData.has('loginVerificationRequired'),
      });
      if (settings.loginVerificationRequired &&
          !(await getSiteAccessSettings()).loginVerificationRequired) {
        const error = await getLoginVerificationEmailError();
        if (error) { return { error }; }
      }
      await saveSiteAccessSettings(settings);
      // Visibility applies to the home page and every cached auth screen.
      revalidatePath(PATH_ROOT, 'layout');
      return { saved: true };
    } catch (error) {
      if (error instanceof PendingRegistrationsError) return { reviewRequired: true, error: error.message };
      return {
        error: error instanceof Error
          ? error.message
          : 'Unable to save site access settings',
      };
    }
  }, 'manage-configuration');
