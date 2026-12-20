import { parseGroupAssignments } from '@/groups';
import { z } from 'zod';
import { referenceCodeValidationMessage } from '@/media/reference-code';

const list = z.string().max(2400).refine(value => {
  const values = value.split(',').map(item => item.trim()).filter(Boolean);
  return values.length <= 24 && values.every(item => item.length <= 80);
}, 'Use up to 24 values, each at most 80 characters.');
const link = z.union([z.literal(''), z.url().max(255).refine(value => /^https?:\/\//.test(value))]);

// Only editorial fields belong to a draft. Storage and processor fields are never accepted.
export const uploadDetails = z.object({
  customGroups: z.string().max(32_000).refine(value => { try { parseGroupAssignments(value); return true; } catch { return false; } }, 'Invalid group values').default('{}'),
  title: z.string().trim().min(1).max(255),
  // Omission from an older client must preserve a registered item's code.
  referenceCode: z.string()
    .refine(value => !referenceCodeValidationMessage(value), 'Use a single-line reference code of 255 characters or less.')
    .transform(value => value.trim()).optional(),
  caption: z.string().max(1000).default(''),
  semanticDescription: z.string().max(1000).default(''),
  tags: list.default(''), categories: list.default(''),
  studio: z.string().max(255).default(''), performers: list.default(''),
  contentType: list.default(''),
  albums: z.string().max(6144).refine(value => { const titles = value.split(',').map(item => item.trim()).filter(Boolean); return titles.length <= 24 && titles.every(title => title.length <= 255); }, 'Use up to 24 album names, each at most 255 characters.').default(''),
  hidden: z.enum(['true', 'false']).default('false'),
  excludeFromFeeds: z.enum(['true', 'false']).default('false'),
  favorite: z.enum(['true', 'false']).default('false'),
  posterUrl: link.default(''), previewUrl: link.default(''),
});
export type UploadDetails = z.infer<typeof uploadDetails>;
export const detailsUpdate = z.object({
  revision: z.number().int().nonnegative(), details: uploadDetails,
});
export const detailList = (value: string) => [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
