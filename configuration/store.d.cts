export type StoredConfiguration = { revision: number; settings: Record<string, string>; completed_at: string | null };
export type PublicConfiguration = { revision: number; completed: boolean; values: Record<string, string>; configuredSecrets: string[] };
export function createStore(execute: (sql: string, values?: any[]) => Promise<{ rows: any[] }>, env?: Record<string,string | undefined>): {
  ensure(): Promise<void>; read(): Promise<StoredConfiguration>;
  save(revision: number, updates: Record<string, string>, clearSecrets?: string[], complete?: boolean): Promise<StoredConfiguration>;
};
export function seedValues(env: Record<string,string | undefined>): Record<string,string>;
export function buildHashes(values: Record<string,string>): Record<string,string>;
export function redact(row: StoredConfiguration): PublicConfiguration;
export function validateUpdates(updates: Record<string,string>, current: Record<string,string>): Record<string,string>;
export function runtimeValues(settings: Record<string,string>, built: Record<string,string | undefined>): Record<string,string>;
export function isConfigurationError(error: unknown): error is Error;
