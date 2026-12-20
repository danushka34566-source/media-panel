'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { query } from '@/platforms/postgres';
import { localApprover } from '@/integrations/authorization/http';
import { ensureProjects } from '@/integrations/schema';
export async function approveProject(form:FormData){
  const user=await localApprover(),id=z.uuid().parse(form.get('request'));
  await ensureProjects();
  const result=await query(`UPDATE nileframe_project_approvals SET approved_at=now(),security_nonce=$3
    WHERE id=$1 AND owner=$2 AND expires_at>now() RETURNING id`,[id,user.id,user.loginVerificationNonce??null]);
  if(!result.rowCount)throw new Error('This approval is expired or belongs to another panel account.');
  redirect('/integrations/approve?request='+id+'&approved=1');
}
export async function revokeProject(form:FormData){
  const user=await localApprover(),id=z.uuid().parse(form.get('request'));await ensureProjects();
  await query('UPDATE nileframe_project_approvals SET approved_at=NULL WHERE id=$1 AND owner=$2',[id,user.id]);redirect('/integrations/approve?request='+id);
}
