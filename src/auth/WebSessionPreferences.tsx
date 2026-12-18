'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Clock3, Loader2 } from 'lucide-react';
import SettingRow from './ProfileSettingRow';
import {
  isWebIdleTimeout, WEB_IDLE_TIMEOUT_OPTIONS, WEB_SESSION_ENDPOINT,
  WEB_SESSION_POLICY_CHANGED,
} from './web-session-policy';

const options = WEB_IDLE_TIMEOUT_OPTIONS.map(value => ({
  value: String(value), label: value === 0 ? 'Disabled' : `${value} minutes`,
}));

export default function WebSessionPreferences() {
  const id = useId();
  const [minutes, setMinutes] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const saving = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(WEB_SESSION_ENDPOINT, { cache: 'no-store', credentials: 'same-origin',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!isWebIdleTimeout(data.idleTimeoutMinutes)) throw new Error();
        setMinutes(data.idleTimeoutMinutes); setError('');
      }).catch(() => {
        if (!controller.signal.aborted) setError('Could not load this setting.');
      });
    return () => controller.abort();
  }, [retry]);

  async function save(value: string | null) {
    if (value === null || saving.current) return;
    const next = Number(value);
    if (!isWebIdleTimeout(next) || next === minutes) return;
    saving.current = true; setBusy(true); setError('');
    try {
      const response = await fetch(WEB_SESSION_ENDPOINT, {
        method: 'PATCH', credentials: 'same-origin',
        signal: AbortSignal.timeout(10_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idleTimeoutMinutes: next }),
      });
      if (!response.ok || (await response.json()).idleTimeoutMinutes !== next)
        throw new Error();
      setMinutes(next);
      window.dispatchEvent(new Event(WEB_SESSION_POLICY_CHANGED));
    } catch { setError('Could not save. Try again.'); }
    finally { saving.current = false; setBusy(false); }
  }

  return <SettingRow icon={<Clock3 className="size-4" />}
    title="Web inactivity logout"
    description={<>
      <span id={`${id}-description`}>{minutes === 0
        ? 'Automatic inactivity logout is off.'
        : 'Choose when inactive web sessions sign out.'}</span>
      <span className="mt-1 block text-xs">
        Three-day maximum. Desktop sessions use app settings.
      </span>
      {error && <span id={`${id}-error`} role="alert"
        className="mt-2 block text-xs text-destructive">{error}</span>}
    </>}
  >
    {error && minutes === undefined
      ? <Button type="button" variant="outline" size="sm"
        onClick={() => { setError(''); setRetry(value => value + 1); }}>Retry</Button>
      : <Select items={options} value={minutes === undefined ? null : String(minutes)}
        disabled={minutes === undefined || busy} onValueChange={save}>
        <SelectTrigger size="sm" aria-label="Web inactivity logout"
          aria-busy={busy} aria-invalid={Boolean(error)}
          aria-describedby={`${id}-description${error ? ` ${id}-error` : ''}`}
          className="min-w-24">
          {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}
          <SelectValue placeholder="Loading…">
            {minutes === undefined ? 'Loading…' : minutes === 0 ? 'Disabled' : `${minutes} min`}
          </SelectValue>
        </SelectTrigger>
        <SelectContent align="end" alignItemWithTrigger={false}>
          <SelectGroup>{options.map(option =>
            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectGroup>
        </SelectContent>
      </Select>}
  </SettingRow>;
}
