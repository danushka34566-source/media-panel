import { redirect } from 'next/navigation';
import { z } from 'zod';
import { localApprover } from '@/integrations/authorization/http';
import { ensureProjects } from '@/integrations/schema';
import { approveProject, revokeProject } from '@/integrations/authorization/actions';
import { query } from '@/platforms/postgres';
import { Button } from '@/components/ui/button';
export default async function ApproveProject({searchParams}:{searchParams:Promise<{request?:string}>}){
  const input=z.uuid().safeParse((await searchParams).request);if(!input.success)return <p>Invalid project approval.</p>;
  const user=await localApprover().catch(()=>null);
  if(!user)redirect('/sign-in?callbackUrl='+encodeURIComponent('/integrations/approve?request='+input.data));
  await ensureProjects();
  const {rows:[approval]}=await query<{client_name:string;scopes:string[];approved_at:Date|null}>(`SELECT client_name,scopes,approved_at FROM nileframe_project_approvals
    WHERE id=$1 AND owner=$2 AND expires_at>now()`,[input.data,user.id]);
  if(!approval)return <p>This approval expired or belongs to another panel account.</p>;
  return <section className="mx-auto flex max-w-lg flex-col gap-5 px-5 py-12"><h1 className="text-2xl font-semibold">{approval.approved_at?'Project connected':'Connect '+approval.client_name}</h1>
    <p>{approval.approved_at?'Return to Flow and retry the transfer. This project can use your current panel upload permissions.':'Approve this project to upload and synchronize metadata under your verified local panel account.'}</p>
    <p className="text-sm opacity-60">{user.email} · Permissions: {approval.scopes.join(', ')}</p>
    <form action={approval.approved_at?revokeProject:approveProject}><input type="hidden" name="request" value={input.data} /><Button type="submit">{approval.approved_at?'Revoke project access':'Approve project'}</Button></form>
    <p className="text-sm opacity-60">Disabling this account, changing its permissions, disconnecting the Dashboard, or revoking this project stops future API requests.</p>
  </section>;
}
