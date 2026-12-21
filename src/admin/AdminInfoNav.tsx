'use client';

import {
  PATH_ADMIN_SETTINGS,
  PATH_ADMIN_INSIGHTS,
  PATH_ADMIN_WORKERS,
  PATH_ADMIN_USERS,
  checkPathPrefix,
} from '@/app/path';
import clsx from 'clsx/lite';
import { usePathname } from 'next/navigation';
import { useAppState } from '@/app/AppState';
import InsightsIndicatorDot from './insights/InsightsIndicatorDot';
import LinkWithLoaderBackground from '@/components/LinkWithLoaderBackground';
import MaskedScroll from '@/components/MaskedScroll';
import { Server, ChartNoAxesCombined, Settings2, UsersRound } from 'lucide-react';

const ADMIN_INFO_PAGES = [{
  title: 'Insights',
  path: PATH_ADMIN_INSIGHTS,
  icon: ChartNoAxesCombined,
}, {
  title: 'Workers',
  path: PATH_ADMIN_WORKERS,
  icon: Server,
}, {
  title: 'Users',
  path: PATH_ADMIN_USERS,
  icon: UsersRound,
}, {
  title: 'Settings',
  path: PATH_ADMIN_SETTINGS,
  icon: Settings2,
}];

export default function AdminInfoNav() {
  const pathname = usePathname();
  const { canManageConfiguration, canManageUsers, insightsIndicatorStatus } = useAppState();

  const pages = ADMIN_INFO_PAGES.filter(({ path }) =>
    (path !== PATH_ADMIN_SETTINGS || canManageConfiguration) &&
    (path !== PATH_ADMIN_USERS || canManageUsers));

  const hasMultiplePages = pages.length > 1;

  return (
    <nav aria-label="Administration" className="flex min-w-0 items-center gap-3 min-h-10 border-b border-gray-400/25 pb-3 dark:border-gray-800">
      <MaskedScroll
        className="grow min-w-0 -mx-1"
        direction="horizontal"
      >
        <div className={clsx(
                'flex min-w-max items-center gap-1 px-1',
        )}>
          {pages
            .map(({ title, path, icon: Icon }) =>
              <LinkWithLoaderBackground
                key={path}
                href={path}
                className={clsx(
                  'relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 text-xs transition-colors sm:px-2.5 sm:text-sm',
                  hasMultiplePages
                    ? checkPathPrefix(pathname, path)
                      ? 'bg-dim text-main font-medium'
                      : 'text-dim hover:bg-extra-dim'
                    : undefined,
                  'hover:text-main active:text-dim',
                )}
                aria-current={checkPathPrefix(pathname, path) ? 'page' : undefined}
              >
                <Icon size={15} aria-hidden="true" className="max-sm:hidden" />
                <span>{title}</span>
                {path === PATH_ADMIN_INSIGHTS && insightsIndicatorStatus &&
                  <InsightsIndicatorDot
                    size="small"
                    top={4}
                    right={-2}
                  />}
              </LinkWithLoaderBackground>)}
        </div>
      </MaskedScroll>
    </nav>
  );
}
