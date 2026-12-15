// Browser uploads can return a root storage key when public configuration is
// supplied at runtime. Accept that existing format, but never arbitrary paths.
export function isUploadActivityKey(value: string) {
  if (!/^\/[a-z0-9][a-z0-9._@%-]*\.[a-z0-9]{1,8}$/i.test(value)) return false;
  try { return /^\/[a-z0-9][a-z0-9._@-]*\.[a-z0-9]{1,8}$/i.test(decodeURIComponent(value)) && !value.includes('..'); }
  catch { return false; }
}

export function isUploadActivityUrl(value: string) {
  if (isUploadActivityKey(value)) return true;
  try {
    const url = new URL(value);
    return ['http:','https:'].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}
