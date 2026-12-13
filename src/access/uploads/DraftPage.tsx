import { notFound, redirect } from 'next/navigation';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { desktopUser } from './http';
import { readJob } from './jobs';
import { uploadDetails } from './details';
import { getAlbumsWithMeta } from '@/album/query';
import { getUniqueTagsCached, getUniqueCategoriesCached, getUniqueStudiosCached, getUniquePerformersCached, getUniqueVideoContentTypesCached } from '@/media/cache';
import DraftEditor from './DraftEditor';

export default async function DraftPage({ id }: { id: string }) {
  const session = await auth();
  if (!isVerifiedSession(session)) redirect('/sign-in');
  // Reuse the same verified account, capability, connector and storage checks as native uploads.
  await desktopUser(new Request('https://localhost/api/v1/uploads', {
    headers: { 'x-nileframe-desktop': '1', 'x-panel-account': session.user.id },
  }));
  const job = await readJob(session.user.id, id).catch(error => {
    if (error.status === 404) notFound();
    throw error;
  });
  if (job.detailsClosed && job.mediaId) redirect(`/admin/media/${job.mediaId}/edit`);
  const [albums, uniqueTags, uniqueCategories, uniqueStudios, uniquePerformers, uniqueContentTypes] = await Promise.all([
    getAlbumsWithMeta(), getUniqueTagsCached(), getUniqueCategoriesCached(),
    getUniqueStudiosCached(), getUniquePerformersCached(), getUniqueVideoContentTypesCached(),
  ]);
  const details = job.details ?? uploadDetails.parse({
    title: job.defaults.title, hidden: String(job.defaults.hidden),
    tags: job.defaults.tags.filter(tag => tag !== 'favs').join(','),
    favorite: String(job.defaults.tags.includes('favs')),
    albums: albums.filter(({ album }) => job.defaults.albums.includes(album.id)).map(({ album }) => album.title).join(','),
  });
  return <DraftEditor key={id} id={id} accountId={session.user.id} initialJob={job} initialDetails={details}
    {...{ albums, uniqueTags, uniqueCategories, uniqueStudios, uniquePerformers, uniqueContentTypes }} />;
}
