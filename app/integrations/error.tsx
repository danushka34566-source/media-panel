'use client';

import Link from 'next/link';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export default function ApplicationAccessError({ reset }: {
  reset: () => void;
}) {
  return <section className="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-8">
    <Alert variant="destructive">
      <AlertTitle>Application access unavailable</AlertTitle>
      <AlertDescription>
        Could not load or update application access. Try again.
      </AlertDescription>
    </Alert>
    <div className="flex flex-wrap gap-2">
      <Button onClick={reset}>Retry</Button>
      <Button variant="outline" render={<Link href="/profile" />}>
        Return to profile
      </Button>
    </div>
  </section>;
}
