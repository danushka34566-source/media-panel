import { safelyQuery } from '@/db/query';
import { query } from '@/platforms/postgres';
import { desktopRequest, desktopResponse, desktopUser } from '@/access/uploads/http';

export function GET(request: Request) {
  return desktopRequest(async () => {
    await desktopUser(request);
    const { rows } = await safelyQuery(() => query<{ id: string; title: string }>(
      'SELECT id,title FROM albums ORDER BY lower(title),id LIMIT 250',
    ), 'desktopListAlbums');
    return desktopResponse({ albums: rows });
  });
}
