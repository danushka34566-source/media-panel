const driveStorageBase = process.env.DRIVE_STORAGE_BASE_URL?.replace(/\/+$/, '');

export const drivePosterOrigin = driveStorageBase
  ? new URL(driveStorageBase).origin
  : undefined;

export function isGeneratedDrivePoster(url: string | undefined): boolean {
  return Boolean(url && driveStorageBase && url.startsWith(`${driveStorageBase}/`) &&
    /-poster\.jpe?g(?:[?#]|$)/i.test(url));
}
