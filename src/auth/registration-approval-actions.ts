'use server';

import { z } from 'zod';
import { revalidatePath, revalidateTag } from 'next/cache';
import { auth, runAuthenticatedAdminServerAction } from './server';
import { AUTH_USERS_CACHE_TAG } from './users';
import { getPendingRegistrations, reviewRegistrations } from './registration-approvals';

const decisionInput = z.object({
  decision: z.enum(['approve', 'reject']), id: z.uuid().optional(), all: z.literal(true).optional(),
  before: z.iso.datetime({ precision: null }).max(40).optional(),
}).refine(value => Boolean(value.id) !== Boolean(value.all) && (!value.all || Boolean(value.before)), 'Choose one request or the reviewed batch');

export const getPendingRegistrationsAction = async () =>
  runAuthenticatedAdminServerAction(getPendingRegistrations, 'manage-users');

export const reviewRegistrationsAction = async (input: z.infer<typeof decisionInput>) =>
  runAuthenticatedAdminServerAction(async () => {
    const value = decisionInput.parse(input);
    const session = await auth();
    if (!session?.user?.id || session.user.twoFactorPending) throw new Error('Unauthorized');
    const changed = await reviewRegistrations(session.user.id, value.decision, value.id, value.all ? value.before : undefined);
    revalidateTag(AUTH_USERS_CACHE_TAG, 'max');
    revalidatePath('/', 'layout');
    return { changed, ...await getPendingRegistrations() };
  }, 'manage-users');
