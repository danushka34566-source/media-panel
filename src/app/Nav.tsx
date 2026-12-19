import NavClient from './NavClient';
import type { Session } from 'next-auth';
import { ACCESS_DIRECTORY_PATH, getAccessBootstrapConfig } from '@/access/config';

export default async function Nav({ session, glassy = true }: {
  session?: Session | null
  glassy?: boolean
}) {
  const access = getAccessBootstrapConfig();
  return <NavClient
    glassy={glassy}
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
