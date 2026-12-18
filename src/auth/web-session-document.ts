'use client';

// Do not wait for a sign-out network request to conceal an expired authenticated
// document. Its server record is already invalid. A late cookie-clearing
// response could otherwise clear a subsequent sign-in in another tab.
export function leaveExpiredWebSession(destination: string) {
  if (document.documentElement.dataset.webSessionExpired === 'true') return;
  document.documentElement.style.visibility = 'hidden';
  document.documentElement.dataset.webSessionExpired = 'true';
  const leave = () => window.location.replace(destination);
  // An expired document can return from BFCache without React mounting again.
  // Keep it concealed and replace it again before it becomes interactive.
  window.addEventListener('pageshow', leave);
  leave();
}
