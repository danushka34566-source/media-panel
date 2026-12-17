'use client';

import { useActionState, useState } from 'react';
import clsx from 'clsx/lite';
import type { SiteAccessSettings } from '@/auth/site-access-schema';
import {
  saveSiteAccessSettingsAction,
  type SiteAccessSettingsActionState,
} from '@/auth/site-access-actions';
import ConfigToggle from './ConfigToggle';
import RegistrationApprovalDialog from '@/admin/users/RegistrationApprovalDialog';
import { getPendingRegistrationsAction } from '@/auth/registration-approval-actions';
import { Switch } from '@/components/ui/switch';
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field';

const initialState: SiteAccessSettingsActionState = {};

export default function SiteAccessConfigurationForm({
  settings,
}: {
  settings: SiteAccessSettings
}) {
  const [approvalRequired, setApprovalRequired] = useState(settings.registrationApprovalRequired);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [state, action, isPending] = useActionState(
    async (previous: SiteAccessSettingsActionState, data: FormData) => {
      const result = await saveSiteAccessSettingsAction(previous, data);
      if (result.reviewRequired) { setApprovalRequired(true); setReviewOpen(true); }
      return result;
    },
    initialState,
  );
  const [registrationsEnabled, setRegistrationsEnabled] = useState(
    settings.newRegistrationsEnabled,
  );
  const [loginVerificationRequired, setLoginVerificationRequired] = useState(
    settings.loginVerificationRequired,
  );
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const changeApproval = async (enabled: boolean) => {
    setReviewError('');
    if (enabled) { setApprovalRequired(true); return; }
    setCheckingApproval(true);
    try {
      const review = await getPendingRegistrationsAction();
      if (review.total) setReviewOpen(true);
      else setApprovalRequired(false);
    } catch { setReviewError('Could not check pending registrations. Try again before turning approval off.'); }
    finally { setCheckingApproval(false); }
  };

  return <><form action={action} className="space-y-5">
    <input type="hidden" name="registrationApprovalRequired" value={String(approvalRequired)} />
    <div className="overflow-hidden rounded-lg border-medium">
      <label className="grid gap-2.5 px-3 py-3.5 sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-center sm:px-4">
        <span className="min-w-0">
          <span className="block font-medium leading-5 text-main">Website visibility</span>
          <span className="mt-1 block text-sm leading-5 text-dim">
            Private websites require an active account for all content.
          </span>
        </span>
        <select
          name="siteVisibility"
          defaultValue={settings.siteVisibility}
          className={clsx(
            'h-9 w-full rounded-lg border-medium bg-main px-3',
            'text-main outline-hidden transition-colors',
          )}
        >
          <option value="public">Public</option>
          <option value="private">Private</option>
        </select>
      </label>

      <div className="border-t border-medium px-3 sm:px-4">
        <ConfigToggle
          name="loginVerificationRequired"
          label="Sign-in verification"
          description={
            'Require a code after every email and password sign-in. ' +
            'Enabling verification runs a Resend delivery check.'
          }
          checked={loginVerificationRequired}
          onChange={setLoginVerificationRequired}
        />
        <div className="border-t border-medium" />
        <ConfigToggle
          name="newRegistrationsEnabled"
          label="New registrations"
          description="Allow visitors to create accounts with credentials or Google."
          checked={registrationsEnabled}
          onChange={setRegistrationsEnabled}
        />
        {registrationsEnabled && <Field orientation="horizontal" className="justify-between gap-4 border-t border-border py-4"
          data-disabled={isPending || checkingApproval || undefined}>
          <FieldContent><FieldLabel htmlFor="registration-approval">Admin approval required</FieldLabel>
            <FieldDescription>New accounts wait for an administrator to approve access, including Google sign-ups.</FieldDescription>
          </FieldContent>
          <Switch id="registration-approval" checked={approvalRequired} disabled={isPending || checkingApproval}
            onCheckedChange={enabled => void changeApproval(enabled)} />
        </Field>}
      </div>
    </div>

    <div className="flex min-h-10 flex-col gap-3 border-t border-medium pt-4 sm:flex-row sm:items-center sm:justify-between">
      <span
        role={state.error || reviewError ? 'alert' : 'status'}
        className={clsx(
          'min-h-5 text-sm',
          state.error || reviewError ? 'text-destructive' : 'text-dim',
        )}
      >
        {reviewError || (state.reviewRequired && !approvalRequired ? '' : state.error) || (state.saved ? 'Site access settings saved' : '')}
      </span>
      <button
        type="submit"
        disabled={isPending || checkingApproval}
        className={clsx(
          'inline-flex h-9 items-center justify-center rounded-lg bg-invert px-4',
          'text-sm font-medium text-invert transition-opacity',
          'hover:opacity-85 disabled:cursor-wait disabled:opacity-60',
        )}
      >
        {isPending ? 'Saving...' : 'Save access settings'}
      </button>
    </div>
  </form>
    <RegistrationApprovalDialog open={reviewOpen} onOpenChange={setReviewOpen} disabling
      onReviewed={() => setApprovalRequired(false)} />
  </>;
}
