export async function passkeyRequest<T>(path = '', method = 'GET', body?: unknown, proof?: string): Promise<T> {
  const response = await fetch(`/api/v1/auth/passkeys${path ? `/${path}` : ''}`, {
    method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(30000),
    headers: { ...(body !== undefined && {'Content-Type':'application/json'}), ...(proof && {'x-profile-proof':proof}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Could not complete this passkey request. Please try again.');
  return data as T;
}
export function passkeyErrorMessage(error: unknown) {
  if (error instanceof Error) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') return 'No passkey was used. Try again or choose another sign-in method.';
    if (error.name === 'InvalidStateError') return 'This passkey is already registered on this account.';
    if (error.name === 'SecurityError') return 'Open the panel at its configured address to use passkeys.';
    if (error.name === 'NotSupportedError') return 'This device or browser cannot use this passkey. Choose another sign-in method.';
    if (error.name === 'TimeoutError') return 'The passkey request timed out. Please try again.';
    return error.message;
  }
  return 'Could not complete this passkey request. Please try again.';
}
export const canUsePasskeys = () => window.isSecureContext && Boolean(window.PublicKeyCredential && navigator.credentials?.get);

export function openPasskeyHome() {
  // The HTTP verification endpoint sets the session cookie outside a Next
  // Server Action. Start one authenticated document request instead of racing
  // replace/refresh against a prefetched anonymous route and auth effects.
  // This is a navigation, not a browser reload, so shuffle stays unchanged.
  window.location.replace('/');
}
