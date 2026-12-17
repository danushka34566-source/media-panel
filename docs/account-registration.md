# Registration and approval

In **Admin → Configuration → Authentication**, enable **New registrations** to
allow password and Google sign-ups. **Admin approval required** is optional and
applies to new accounts; existing accounts and first-run owner setup are unchanged.

Pending registrations are inactive. Email verification and administrator approval
are independent: neither substitutes for the other. Administrators can approve
an unverified account, but its owner must still verify their email before using
password sign-in. Google supplies its own verified email.

When approval is enabled, **Admin → Users → Pending approvals** opens the review
dialog. Each request has Approve and Reject actions. Bulk decisions require
confirmation and apply to the accounts waiting when the list was loaded; later
arrivals remain pending. The list shows the oldest 100 requests at a time.

Turning approval off checks for pending requests. Review each request or use the
bulk actions, then continue and save. The server rechecks this inside the same
registration-policy lock used to create accounts, so a concurrent sign-up cannot
be silently activated or left outside the review flow. Pausing new registrations
retains the approval setting and keeps existing pending requests reviewable.

Rejection leaves an inactive account; it does not delete media or other users.
Pending registrations cannot be activated through the ordinary status toggle.
Reviews require current user-management permission and only target registrations
with the user role. Panel and connector checks continue to see pending accounts
as inactive, preserving existing access rules and sync compatibility.

Authentication errors use `/sign-in/error`, including clear messages for closed
registrations and pending approval. The page uses the configured site title and
the same logo, type, theme and layout as sign-in. Private panels hide the Home link.
