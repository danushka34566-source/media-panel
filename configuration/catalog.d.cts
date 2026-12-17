export type Setting = { key: string; label: string; section: string; type: string; build: boolean;
  default: string; aliases?: string[]; choices?: string[]; min?: number; max?: number; origin?: boolean; managed?: boolean; trackBuild?: boolean; applicationKey?: string };
declare const settings: Setting[];
export = settings;
