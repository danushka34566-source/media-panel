'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { localApprover } from '@/integrations/authorization/http';
import { setProjectConsent } from './consent';
export async function approveProject(form:FormData){
  const user=await localApprover(),id=z.uuid().parse(form.get('request'));
  await setProjectConsent(id,user.id,true);
  redirect('/integrations/approve?request='+id+'&approved=1');
}
export async function revokeProject(form:FormData){
  const user=await localApprover(),id=z.uuid().parse(form.get('request'));
  await setProjectConsent(id,user.id,false);redirect('/integrations/approve?request='+id);
}
