'use client';

import { useSyncExternalStore } from 'react';
import { ensureLegacyHistoryTracking, subscribeToHistoryEntryChanges } from '@/utility/back-navigation';

const subscribe = (notify: () => void) => {
  ensureLegacyHistoryTracking();
  return subscribeToHistoryEntryChanges(notify);
};

const getSortQuery = () => new URLSearchParams(window.location.search).get('sort');

export default function useMediaSortQuery() {
  return useSyncExternalStore(subscribe, getSortQuery, () => null);
}
