import 'server-only';
import { runtimeConfiguration } from '@/configuration/runtime';

export const mediaReferenceCodesEnabled = async () =>
  (await runtimeConfiguration()).PANEL_MEDIA_REFERENCE_CODES_ENABLED !== '0';
