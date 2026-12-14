'use client';

import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { Fingerprint, Pencil, Trash2 } from 'lucide-react';
import type { PublicKeyCredentialCreationOptionsJSON } from 'simplewebauthn-browser';
import { useAppState } from '@/app/AppState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import Spinner from '@/components/Spinner';
import ErrorNote from '@/components/ErrorNote';
import { MAX_PASSKEYS, type UserPasskey } from './passkey-types';
import { canUsePasskeys, passkeyErrorMessage, passkeyRequest } from './passkey-client';

export default function PasskeySettings({ userId }: { userId: string }) {
  const { confirmDialog } = useAppState();
  const { data, error: loadError, mutate, isLoading } = useSWR(['USER_PASSKEYS',userId], () => passkeyRequest<{ passkeys: UserPasskey[] }>());
  const keys = data?.passkeys ?? [];
  const [supported, setSupported] = useState(false);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string>();
  const [editedName, setEditedName] = useState('');
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  useEffect(() => { setSupported(canUsePasskeys()); }, []);
  async function act(id: string, callback: () => Promise<void>) {
    if (busy) return;
    setError(undefined);setMessage(undefined);setBusy(id);
    try { await callback(); await mutate(); }
    catch (cause) { setError(passkeyErrorMessage(cause)); }
    finally { setBusy(undefined); }
  }
  return <FieldGroup>
    <FieldDescription>Sign in using your device’s fingerprint, face or screen lock, without a password or verification code. Add up to three passkeys.</FieldDescription>
    {(error || loadError) && <ErrorNote>{error || 'Could not load your passkeys. Please try again.'}</ErrorNote>}
    {loadError && <Button type="button" variant="outline" size="sm" onClick={() => void mutate()}>Try again</Button>}
    {isLoading && <p role="status" className="text-sm text-muted-foreground">Loading passkeys…</p>}
    {data && <>
      <ul className="flex flex-col gap-3" aria-label="Your passkeys">
        {keys.map(key => <li key={key.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Fingerprint className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{key.name}</p>
              <p className="text-xs text-muted-foreground">{key.lastUsedAt ? `Last used ${new Date(key.lastUsedAt).toLocaleDateString()}` : 'Not used yet'}</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => { setEditing(key.id);setEditedName(key.name);setError(undefined); }}>
              <Pencil data-icon="inline-start" />Rename
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={Boolean(busy)} aria-label={`Remove ${key.name}`}
              onClick={async () => {
                if (!await confirmDialog?.({ title: 'Remove passkey?', description: `“${key.name}” will no longer sign in to this panel.`, confirmLabel: 'Remove passkey', tone: 'danger' })) return;
                await act(key.id,async () => { await passkeyRequest(key.id,'DELETE');setMessage('Passkey removed.'); });
              }}>
              {busy === key.id ? <Spinner size={12} /> : <Trash2 data-icon="inline-start" />}Remove
            </Button>
          </div>
          {editing === key.id && <form className="w-full" onSubmit={event => { event.preventDefault();void act(`rename:${key.id}`,async () => {
            await passkeyRequest(key.id,'PATCH',{ name: editedName.trim() });setEditing(undefined);setMessage('Passkey renamed.');
          }); }}>
            <FieldGroup>
              <Field><FieldLabel htmlFor={`rename-${key.id}`}>Passkey name</FieldLabel><Input id={`rename-${key.id}`} value={editedName} onChange={event => setEditedName(event.target.value)} maxLength={64} disabled={Boolean(busy)} required /></Field>
              <Field orientation="horizontal"><Button type="submit" size="sm" disabled={Boolean(busy) || !editedName.trim()}>{busy === `rename:${key.id}` && <Spinner size={12} />}Save</Button><Button type="button" variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => setEditing(undefined)}>Cancel</Button></Field>
            </FieldGroup>
          </form>}
        </li>)}
      </ul>
      <FieldDescription>{keys.length} of {MAX_PASSKEYS} passkeys added.</FieldDescription>
      {keys.length < MAX_PASSKEYS && supported && <form onSubmit={event => { event.preventDefault();void act('add',async () => {
        const { startRegistration } = await import('simplewebauthn-browser');
        const { options, challengeId } = await passkeyRequest<{ options: PublicKeyCredentialCreationOptionsJSON; challengeId: string }>('registration','POST',{});
        const response = await startRegistration({ optionsJSON: options });
        await passkeyRequest('registration/verification','POST',{ challengeId, response, name: name.trim() || `Passkey ${keys.length+1}` });
        setName('');setMessage('Passkey added. You can now use it to sign in.');
      }); }}>
        <FieldGroup>
          <Field><FieldLabel htmlFor="new-passkey-name">Passkey name</FieldLabel><Input id="new-passkey-name" value={name} onChange={event => setName(event.target.value)} maxLength={64} placeholder="e.g. My phone" disabled={Boolean(busy)} /></Field>
          <Field><Button type="submit" variant="outline" disabled={Boolean(busy)}>{busy === 'add' ? <Spinner size={14} /> : <Fingerprint data-icon="inline-start" />}Add passkey</Button></Field>
        </FieldGroup>
      </form>}
      {!supported && <FieldDescription>Open this panel in a browser or device that supports passkeys to add one. Your other sign-in methods remain available.</FieldDescription>}
      {keys.length === MAX_PASSKEYS && <FieldDescription>Remove a passkey before adding another.</FieldDescription>}
    </>}
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
  </FieldGroup>;
}
