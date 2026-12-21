import 'server-only';
import { runtimeConfiguration } from '@/configuration/runtime';

export async function githubOAuthSettings() {
  const settings = await runtimeConfiguration();
  return { clientId: settings.GITHUB_CLIENT_ID ?? '', clientSecret: settings.GITHUB_CLIENT_SECRET ?? '',
    webhookSecret: settings.NILEFRAME_GITHUB_WEBHOOK_SECRET ?? '',
    cronSecret: settings.NILEFRAME_WORKER_CRON_SECRET ?? '',
    panelUrl: settings.NEXT_PUBLIC_DOMAIN ?? '' };
}
