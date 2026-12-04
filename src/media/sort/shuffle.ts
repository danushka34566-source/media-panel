import { randomBytes } from 'node:crypto';
import { connection } from 'next/server';
import { cache } from 'react';
import { isShuffleSeed, type SortBy } from '.';

const createRequestShuffleSeed = cache(async () => {
  await connection();
  return randomBytes(16).toString('hex');
});

export const getShuffleSeed = async (sortBy: SortBy, seed?: unknown) =>
  sortBy === 'shuffle'
    ? isShuffleSeed(seed) ? seed : createRequestShuffleSeed()
    : undefined;
