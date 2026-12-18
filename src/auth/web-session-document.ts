'use client';

// Do not wait for a sign-out network request to conceal an expired private
// document. Its server record is already invalid. A late cookie-clearing
// response could otherwise clear a subsequent sign-in in another tab.
export function leaveExpiredWebSession(signInPath: string) {
  document.documentElement.style.visibility = 'hidden';
  document.documentElement.dataset.webSessionExpired = 'true';
  const leave = () => window.location.replace(signInPath);
  // An expired document can return from BFCache without React mounting again.
  // Keep it concealed and replace it again before it becomes interactive.
  window.addEventListener('pageshow', leave);
  leave();
}
