import { redirect } from 'next/navigation';

export default async function AdminStatsPage() {
  redirect('/admin/workers');
}
