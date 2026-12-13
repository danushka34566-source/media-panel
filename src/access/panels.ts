import 'server-only';

import { z } from 'zod';
import { getAccessConfig } from './enrollment';
import { accessRequest } from './request';
import { getConnectorSettings } from './settings';

const panel = z.object({
  id: z.uuid(), name: z.string().min(1).max(200), role: z.string().max(40), current: z.boolean(),
  origin: z.url().refine(value => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && url.origin === value;
  }),
});
export type AccessiblePanel = z.infer<typeof panel>;

// Only call with the authenticated, verified local session ID. The connector
// resolves its directory identity and applies current membership/unlink rules.
export async function accessiblePanels(localId: string): Promise<{
  status: 'ready' | 'disabled' | 'unavailable'; panels: AccessiblePanel[];
}> {
  try {
    const config = await getAccessConfig();
    if (!config || !(await getConnectorSettings()).syncEnabled) return { status: 'disabled', panels: [] };
    const response = await accessRequest(config, 'panels', { localId, includePanels: true }, 5_000);
    if (!response.ok) throw new Error('Directory unavailable');
    const result = z.object({ panels: z.array(panel).max(1000) }).parse(await response.json());
    return { status: 'ready', panels: result.panels };
  } catch {
    return { status: 'unavailable', panels: [] };
  }
}
