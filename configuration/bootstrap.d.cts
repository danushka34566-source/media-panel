export type BuildSnapshot = { values: Record<string,string>; hashes: Record<string,string> };
export function bootstrap(phase: string): Promise<BuildSnapshot | null>;
export function writeBuildSnapshot(distDir: string, snapshot: BuildSnapshot | null): Promise<void>;
export function databaseOptions(env?: Record<string,string | undefined>): import('pg').PoolConfig;
