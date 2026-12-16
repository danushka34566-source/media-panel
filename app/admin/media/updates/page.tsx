import AdminMediaUpdateClient from '@/admin/AdminMediaUpdateClient';
import { getMediaInNeedOfUpdate } from '@/media/query';

export const maxDuration = 60;

export default async function AdminUpdatesPage() {
  const photos = await getMediaInNeedOfUpdate();

  return (
    <AdminMediaUpdateClient {...{
      photos,

    }} />
  );
}

