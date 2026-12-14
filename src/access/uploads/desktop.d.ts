export type DesktopUploadProgress = {
  id: string; name: string; status: string; progress: number; bytes: number;
  batchId: string; createdAt: number; completedAt?: number;
};
export type DesktopUploadState = { jobs: DesktopUploadProgress[]; registrationEnabled: boolean };
declare global {
  interface Window {
    nileframeDesktopSession?: {
      subscribe: (callback: () => void) => () => void;
    };
    nileframeNavigateEditor?: (path: string) => boolean;
    nileframeUploadDraftFlush?: () => Promise<boolean>;
    nileframeDesktopUploads?: {
      setBrowserUploadActive: (active: boolean) => Promise<void>;
      progress: () => Promise<DesktopUploadState>;
      open: () => Promise<void>;
      subscribe: (callback: (state: DesktopUploadState) => void) => () => void;
    };
  }
}
