import 'server-only';
export async function runtimeConfiguration(): Promise<Record<string, string>> {
  if (process.env.NODE_ENV === 'test') {
    const { seedValues } = await import('../../configuration/store.cjs');
    return seedValues(process.env);
  }
  const { panelConfiguration } = await import('./server');
  const { runtimeValues } = await import('../../configuration/store.cjs');
  return runtimeValues((await panelConfiguration.read()).settings, {
    NEXT_PUBLIC_DRIVE_ENABLED: process.env.NEXT_PUBLIC_DRIVE_ENABLED,
    DRIVE_STORAGE_BASE_URL: process.env.DRIVE_STORAGE_BASE_URL,
    NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID: process.env.NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID,
    NEXT_PUBLIC_DRIVE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_DRIVE_STORAGE_BUCKET,
    NEXT_PUBLIC_R2_ENABLED: process.env.NEXT_PUBLIC_R2_ENABLED,
    NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID: process.env.NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID,
    NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET: process.env.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET,
    NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN: process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN,
  });
}
