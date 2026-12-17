'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, LoaderCircle, UsersRound, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import UserAvatar from '@/components/UserAvatar';
import { getPendingRegistrationsAction, reviewRegistrationsAction } from '@/auth/registration-approval-actions';
import type { RegistrationReview } from '@/auth/registration-approvals';

type ApprovalDialogProps = {
  open: boolean; onOpenChange: (open: boolean) => void; onReviewed?: () => void; disabling?: boolean;
};

export default function RegistrationApprovalDialog(props: ApprovalDialogProps) {
  return props.open ? <ApprovalReview {...props} /> : null;
}

function ApprovalReview({ open, onOpenChange, onReviewed, disabling = false }: ApprovalDialogProps) {
  const [review, setReview] = useState<RegistrationReview>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [confirmation, setConfirmation] = useState<'approve' | 'reject'>();
  const [selected, setSelected] = useState<string>();
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  useEffect(() => {
    let current = true;
    void getPendingRegistrationsAction().then(data => { if (current) setReview(data); })
      .catch(() => { if (current) setError('Could not load registration requests. Try again.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [reload]);
  const decide = (decision: 'approve' | 'reject', id?: string) => {
    setError(''); setSelected(`${id ?? 'all'}:${decision}`);
    startTransition(async () => {
      try {
        const result = await reviewRegistrationsAction({ decision, ...(id ? { id } : { all: true, before: review?.reviewBefore }) });
        setReview(result); setConfirmation(undefined); router.refresh();
      } catch { setError('Could not review these requests. Your latest decisions are preserved; reload to check their status.'); }
      finally { setSelected(undefined); }
    });
  };
  return <Dialog open={open} onOpenChange={next => { if (!pending) onOpenChange(next); }}>
    <DialogContent className="sm:max-w-xl flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0">
      <DialogHeader className="p-5 pb-4">
        <DialogTitle>Pending approvals</DialogTitle>
        <DialogDescription>{disabling
          ? 'Review every waiting account before turning approval off. No account will be approved automatically.'
          : 'Choose who can access this panel. Approving an account keeps email verification in place.'}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto border-y border-border px-5 py-4" aria-busy={loading || pending}>
        {loading && <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" />Loading requests...</p>}
        {review && <>
          <p className="text-xs text-muted-foreground">{review.total} {review.total === 1 ? 'account awaiting review' : 'accounts awaiting review'}</p>
          {review.total === 0 ? <Empty><EmptyHeader>
            <EmptyMedia variant="icon"><UsersRound aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>You are all caught up</EmptyTitle>
            <EmptyDescription>There are no registrations waiting for a decision.</EmptyDescription>
          </EmptyHeader></Empty> : <ul className="divide-y divide-border">
            {review.users.map(user => <li key={user.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
              <UserAvatar name={user.name} email={user.email} sizeClass="size-9" textClassName="text-xs" showInitialsFallback />
              <div className="min-w-0 flex-1 basis-36">
                <p className="truncate text-sm font-medium">{user.name}</p>
                <p className="break-all text-xs text-muted-foreground">{user.email}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Badge variant="secondary">{user.googleLinked ? 'Google' : 'Email'}</Badge>
                  {!user.emailVerified && <Badge variant="outline">Email not verified</Badge>}
                </div>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <Button size="sm" variant="outline" disabled={pending} onClick={() => decide('reject', user.id)} aria-label={`Reject ${user.email}`}>
                  {pending && selected === `${user.id}:reject` ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <X data-icon="inline-start" />}Reject</Button>
                <Button size="sm" disabled={pending} onClick={() => decide('approve', user.id)} aria-label={`Approve ${user.email}`}>
                  {pending && selected === `${user.id}:approve` ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Check data-icon="inline-start" />}Approve</Button>
              </div>
            </li>)}
          </ul>}
          {review.total > review.users.length && <p className="text-xs text-muted-foreground">Showing the oldest 100 requests. Bulk actions apply to all {review.total} pending accounts.</p>}
        </>}
        {error && <div className="flex flex-col gap-2"><p role="alert" className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => {
            setLoading(true); setError(''); setConfirmation(undefined); setReview(undefined); setReload(value => value + 1);
          }}>Reload requests</Button></div>}
      </div>
      {confirmation && <p role="status" className="px-5 pt-4 text-sm">
        {confirmation === 'approve' ? `Approve all ${review?.total} waiting accounts?` : `Reject all ${review?.total} waiting accounts? They will remain unable to sign in.`}
      </p>}
      <DialogFooter className="flex-wrap p-5 pt-4">
        {confirmation ? <>
          <Button variant="outline" disabled={pending} onClick={() => setConfirmation(undefined)}>Cancel</Button>
          <Button variant={confirmation === 'reject' ? 'destructive' : 'default'} disabled={pending} onClick={() => decide(confirmation)}>
            {pending && <LoaderCircle data-icon="inline-start" className="animate-spin" />}
            {confirmation === 'approve' ? 'Confirm approve all' : 'Confirm reject all'}</Button>
        </> : review?.total ? <>
          <Button variant="outline" disabled={pending || loading} onClick={() => setConfirmation('reject')}>Reject all</Button>
          <Button disabled={pending || loading} onClick={() => setConfirmation('approve')}>Approve all</Button>
        </> : <Button disabled={pending || loading || !review} onClick={() => { onOpenChange(false); onReviewed?.(); }}>
          {disabling ? 'Continue to settings' : 'Done'}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
