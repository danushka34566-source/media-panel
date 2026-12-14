export const MAX_PASSKEYS = 3;
export type UserPasskey = {
  id: string;
  name: string;
  rpId: string;
  createdAt: string;
  lastUsedAt: string | null;
};
