import AdminNav from '@/admin/AdminNav';
import { Suspense } from 'react';
import { AdminNavSkeleton } from '@/components/PageSkeletons';

export default function MediaManagementLayout({ children }: { children: React.ReactNode }) {
  return <div className="space-y-4">
    <Suspense fallback={<AdminNavSkeleton />}><AdminNav /></Suspense>
    {children}
  </div>;
}
