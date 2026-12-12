import NavClient from './NavClient';
import { NAV_CAPTION, NAV_TITLE } from './config';
import type { Session } from 'next-auth';
import { ACCESS_DIRECTORY_PATH, getAccessBootstrapConfig } from '@/access/config';

export default async function Nav({ session }: { session?: Session | null }) {
  const access = getAccessBootstrapConfig();
  return <NavClient
    navTitle={NAV_TITLE}
    navCaption={NAV_CAPTION}
    accessDashboard={access ? new URL(ACCESS_DIRECTORY_PATH, access.dashboard).href : undefined}
    animate
    user={session?.user?.id && session.user.status === 'active'
      ? {
          name: session.user.name ?? undefined,
          email: session.user.email ?? undefined,
          profileImageUrl: session.user.image ?? undefined,
        }
      : undefined}
  />; 
}
