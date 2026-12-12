import BackLink from '@/components/BackLink';
import { IoArrowBack } from 'react-icons/io5';
import { getAppText } from '@/i18n/state/server';
import { PATH_ROOT } from '@/app/path';
import type { SiteVisibility } from './site-access-schema';

export default async function AuthHomeLink({ siteVisibility }: {
  siteVisibility: SiteVisibility;
}) {
  if (siteVisibility !== 'public') return null;
  const appText = await getAppText();
  return <BackLink href={PATH_ROOT} matchPath
    className="flex items-center gap-2.5 font-sans text-sm font-medium text-medium">
    <IoArrowBack className="translate-y-[1px]" />
    {appText.nav.home}
  </BackLink>;
}
