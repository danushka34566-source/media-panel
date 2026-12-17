import { runtimeConfiguration } from '@/configuration/runtime';

const isConfigured = (value?: string) => {
  const normalized = value?.trim();
  return Boolean(
    normalized &&
    !/^(replace-with|your-|example|change-me)/i.test(normalized),
  );
};

export const getGoogleConfiguration = async () => {
  const settings = await runtimeConfiguration();
  return settings.PANEL_GOOGLE_ENABLED === '1' && isConfigured(settings.AUTH_GOOGLE_ID) &&
    isConfigured(settings.AUTH_GOOGLE_SECRET)
    ? { clientId: settings.AUTH_GOOGLE_ID, clientSecret: settings.AUTH_GOOGLE_SECRET } : null;
};
export const isGoogleAuthConfigured = async () => Boolean(await getGoogleConfiguration());
