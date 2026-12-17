'use client';

import { createContext, useContext, ReactNode, useMemo, useCallback } from 'react';
import { BUILTIN_GROUPS, GroupCatalog, visibleGroups, groupAllowsMedia } from '.';

const GroupContext = createContext<GroupCatalog>({ revision: 0, groups: BUILTIN_GROUPS });
export function GroupProvider({ catalog, children }: { catalog: GroupCatalog, children: ReactNode }) {
  return <GroupContext.Provider value={catalog}>{children}</GroupContext.Provider>;
}
export const useGroupCatalog = () => useContext(GroupContext);
export function useGroups() {
  const catalog = useGroupCatalog();
  const groups = useMemo(() => visibleGroups(catalog), [catalog]);
  const label = useCallback((id: string, fallback: string) =>
    catalog.groups.find(group => group.id === id)?.label ?? fallback, [catalog]);
  const enabled = useCallback((id: string, mediaType?: string) =>
    catalog.groups.some(group => group.id === id && (mediaType ? groupAllowsMedia(group, mediaType)
      : group.enabled && !group.removed)), [catalog]);
  return {
    groups, label, enabled,
  };
}
