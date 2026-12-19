'use client';

import {
  PATH_ADMIN_ALBUMS,
  PATH_ADMIN_SETTINGS,
  PATH_ADMIN_INSIGHTS,
  PATH_ADMIN_STATS,
  PATH_ADMIN_MEDIA,
  PATH_ADMIN_USERS,
} from '@/app/path';
import { useAppState } from '@/app/AppState';
import { IoArrowDown, IoArrowUp } from 'react-icons/io5';
import { FiBarChart2, FiActivity, FiSettings, FiUsers, FiXSquare } from 'react-icons/fi';
import { IoMdCheckboxOutline } from 'react-icons/io';
import IconMedia from '@/components/icons/IconMedia';
import IconAlbum from '@/components/icons/IconAlbum';
import { useAppText } from '@/i18n/state/client';
import SwitcherItemMenu from '@/components/switcher/SwitcherItemMenu';
import type { MoreMenuSection } from '@/components/more/MoreMenu';
import { useSelectMediaState } from './select/SelectMediaState';

export default function AdminAppMenu({
  isOpen,
  setIsOpen,
}: {
  isOpen?: boolean
  setIsOpen?: (isOpen: boolean) => void
}) {
  const { canManageConfiguration, canManageUsers } = useAppState();
  const { isSelectingMedia, startSelectingMedia, stopSelectingMedia } = useSelectMediaState();
  const appText = useAppText();
  const items: MoreMenuSection['items'] = [{
    label: appText.admin.manageMedia,
    icon: <IconMedia size={15} />,
    href: PATH_ADMIN_MEDIA,
  }, {
    label: appText.admin.manageAlbums,
    icon: <IconAlbum size={15} />,
    href: PATH_ADMIN_ALBUMS,
  }, {
    label: isSelectingMedia ? appText.admin.selectMediaExit : appText.admin.selectMedia,
    icon: isSelectingMedia ? <FiXSquare size={15} /> : <IoMdCheckboxOutline size={16} />,
    action: isSelectingMedia ? stopSelectingMedia : startSelectingMedia,
  }, {
    label: appText.admin.appInsights,
    icon: <FiActivity size={15} />,
    href: PATH_ADMIN_INSIGHTS,
  }, {
    label: 'Stats',
    icon: <FiBarChart2 size={15} />,
    href: PATH_ADMIN_STATS,
  }];
  if (canManageUsers) items.push({
    label: 'Users', icon: <FiUsers size={15} />, href: PATH_ADMIN_USERS,
  });
  if (canManageConfiguration) items.push({
    label: appText.admin.appConfig,
    icon: <FiSettings size={15} />,
    href: PATH_ADMIN_SETTINGS,
  });

  return <SwitcherItemMenu
    className="site-header-menu"
    {...{ isOpen, setIsOpen }}
    icon={<div className="w-[28px] h-[28px] overflow-hidden">
      <div className="relative flex flex-col items-center justify-center gap-2 translate-y-[-18px] transition-transform duration-300 ease-out will-change-transform">
        <IoArrowDown size={16} className="shrink-0" />
        <IoArrowUp size={16} className="shrink-0" />
      </div>
    </div>}
    align="start"
    sideOffset={12}
    sections={[{ items }]}
    ariaLabel="Admin Menu"
    classNameButtonOpen="[&>*>*]:translate-y-[6px] [&>*>*]:duration-300"
  />;
}
