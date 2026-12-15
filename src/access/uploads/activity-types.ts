export type UploadActivity = {
  id: string
  source: 'browser' | 'desktop'
  name: string
  status: string
  progress: number
  bytes: number
  createdAt: number
  updatedAt: number
  mediaId?: string
  processorStatus?: string
  error?: string
};

export type UploadActivityReport = Omit<UploadActivity, 'mediaId' | 'processorStatus' | 'error'> & {
  url?: string
};

export function uploadActivityLabel(item: Pick<UploadActivity, 'status' | 'processorStatus'>) {
  return ({ pending: 'Queued for video processing', processing: 'Processing video',
    ready: 'Video ready', failed: 'Video processing failed' } as Record<string, string>)[item.processorStatus ?? ''] ?? item.status;
}
