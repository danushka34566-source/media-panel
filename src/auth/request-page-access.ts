import { AsyncLocalStorage } from 'node:async_hooks';

const pageAccess = new AsyncLocalStorage<{ hasSuperAdmin?: boolean }>();

export const withRequestPageAccess = <T>(authorize: () => T): T =>
  pageAccess.run({}, authorize);

export const rememberRequestSetupState = (hasSuperAdmin: boolean) => {
  const request = pageAccess.getStore();
  if (request) { request.hasSuperAdmin = hasSuperAdmin; }
};

export const getRequestSetupState = () => pageAccess.getStore()?.hasSuperAdmin;
