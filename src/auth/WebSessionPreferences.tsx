'use client';
import { useEffect, useId, useState } from 'react';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { Clock3 } from 'lucide-react';
import { WEB_SESSION_ENDPOINT, WEB_SESSION_POLICY_CHANGED } from './web-session-policy';

export default function WebSessionPreferences() {
  const id = useId();
  const [minutes, setMinutes] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(WEB_SESSION_ENDPOINT, { cache: 'no-store', credentials: 'same-origin',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Number.isInteger(data.idleTimeoutMinutes) || data.idleTimeoutMinutes < 5 || data.idleTimeoutMinutes > 30)
          throw new Error();
        setMinutes(data.idleTimeoutMinutes); setError('');
      }).catch(() => { if (!controller.signal.aborted) setError('Could not load your session preference.'); });
    return () => controller.abort();
  }, [retry]);
  return <Field data-invalid={Boolean(error)} className="py-5">
    <div className="flex items-start justify-between gap-3">
      <Clock3 className="mt-1 size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <FieldLabel htmlFor={id}>Web inactivity logout</FieldLabel>
        <FieldDescription>Sign out after this long without activity. Browser sessions always end after three days. Desktop sessions use the app settings.</FieldDescription>
      </div>
      <select id={id} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
        value={minutes ?? ''} disabled={minutes === undefined || busy}
        className="h-8 shrink-0 rounded-md border border-input bg-background px-2 text-sm"
        onChange={async event => {
          const next = Number(event.target.value); setBusy(true); setError('');
          try {
            const response = await fetch(WEB_SESSION_ENDPOINT, { method: 'PATCH', credentials: 'same-origin', signal: AbortSignal.timeout(10_000),
              headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idleTimeoutMinutes: next }) });
            if (!response.ok) throw new Error();
            setMinutes(next); window.dispatchEvent(new Event(WEB_SESSION_POLICY_CHANGED));
          } catch { setError('Could not save your session preference. Try again.'); }
          finally { setBusy(false); }
        }}>
        {minutes === undefined && <option value="">Loading…</option>}
        {Array.from({ length: 26 }, (_, index) => index + 5).map(value => <option key={value} value={value}>{value} min</option>)}
      </select>
    </div>
    {busy && <p role="status" className="text-xs text-muted-foreground">Saving…</p>}
    {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    {error && minutes === undefined && <Button type="button" variant="outline" size="sm"
      onClick={() => setRetry(value => value + 1)}>Retry</Button>}
  </Field>;
}
