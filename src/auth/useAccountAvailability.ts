'use client';

import { useEffect, useState } from 'react';

export function useAccountAvailability(
  check: (field: 'email' | 'username', value: string) => Promise<string | null>,
  field: 'email' | 'username', value: string, visible: boolean,
) {
  const [status, setStatus] = useState<{ value: string; error: string | null }>();
  useEffect(() => {
    if (!visible || !value.trim()) return;
    let current = true;
    const timeout = setTimeout(async () => {
      try {
        const error = await check(field, value);
        if (current) setStatus({ value, error });
      } catch {
        if (current) setStatus({ value, error: 'Could not check availability. Edit the field to retry.' });
      }
    }, 250);
    return () => { current = false; clearTimeout(timeout); };
  }, [check, field, value, visible]);
  const result = visible && status?.value === value ? status : undefined;
  return {
    ready: Boolean(result && !result.error),
    error: result?.error ?? undefined,
    message: result && !result.error ? 'Available' : value.trim() && !result ? 'Checking availability…' : undefined,
  };
}
