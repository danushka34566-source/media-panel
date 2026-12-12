import { getAccessConfig } from '@/access/enrollment';
import { getConnectorSettings } from '@/access/settings';
import { hasCapability } from '@/auth/permissions';
import { desktopRequest, desktopResponse, desktopUser } from '@/access/uploads/http';
import { MAX_UPLOAD_BYTES, PART_SIZE } from '@/access/uploads/jobs';
import { desktopUploadStorage } from '@/access/uploads/storage';

export function GET(request: Request) {
  return desktopRequest(async () => {
    const user = await desktopUser(request, false);
    const { desktopUploads } = await getConnectorSettings();
    const storage = desktopUploads && hasCapability(user.role, 'upload')
      ? desktopUploadStorage() : undefined;
    return desktopResponse({
      protocol: 1,
      installationId: (await getAccessConfig())?.installationId,
      accountId: user.id,
      upload: storage ? {
        storage, multipart: true, partSize: PART_SIZE, maxBytes: MAX_UPLOAD_BYTES,
        profile: 'original-media-v1',
      } : null,
    });
  });
}
