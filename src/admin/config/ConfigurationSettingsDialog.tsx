'use client';

import { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader,
  DialogTitle } from '@/components/ui/dialog';

export default function ConfigurationSettingsDialog({ title, description, open,
  busy, onOpenChange, children }: {
  title: string;
  description: string;
  open: boolean;
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return <Dialog open={open} onOpenChange={value => {
    if (!busy) onOpenChange(value);
  }}>
    <DialogContent
      className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-xl"
      showCloseButton={!busy}
    >
      <DialogHeader className="shrink-0 pr-6">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 overflow-y-auto px-1 -mx-1">
        {children}
      </div>
    </DialogContent>
  </Dialog>;
}
