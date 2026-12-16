import { notFound } from 'next/navigation';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { getGroupCatalog } from '@/groups/server';
import { getCustomGroupValues } from '@/groups/data';
import GroupValues from '@/groups/GroupValues';
import AdminChildPage from '@/components/AdminChildPage';

export default async function GroupValuesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!hasCapability(session?.user?.role, 'manage-configuration')) { notFound(); }
    const catalog = await getGroupCatalog();
    const group = catalog.groups.find(group => group.id === id && group.source === 'custom' && !group.removed);
    if (!group) { notFound(); }
    const values = (await getCustomGroupValues(true)).find(set => set.id === id)?.items ?? [];
    return <AdminChildPage backPath="/admin/configuration" backLabel="Configuration" breadcrumb={group.label}>
      <GroupValues id={id} items={values} />
    </AdminChildPage>;
}
