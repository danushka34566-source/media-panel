'use client';

import { useState } from 'react';
import ConfigToggle from '@/admin/config/ConfigToggle';

export default function AccessToggles({ settings, action }: {
  settings: { syncEnabled: boolean; desktopUploads: boolean };
  action: (form: FormData) => Promise<void>;
}) {
  const [sync, setSync] = useState(settings.syncEnabled);
  return <form action={action} className="flex flex-col gap-3">
    <ConfigToggle
      name="sync"
      label="Dashboard sync"
      description="Sync account access with Nileframe Dashboard and allow sign-in through it."
      checked={sync}
      onChange={setSync}
    />
    <button className="self-start rounded-md border px-3 py-2" type="submit">Save settings</button>
  </form>;
}
