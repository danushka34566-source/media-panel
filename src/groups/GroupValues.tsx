'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { changeCustomGroupValueAction } from './actions';

export default function GroupValues({ id, items }: { id: string, items: { value: string, count: number }[] }) {
  const [change, setChange] = useState<{ previous: string, value: string, remove: boolean }>();
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  return <div className="flex flex-col gap-4 max-w-xl">
    <p className="text-sm text-dim">Add values when editing media. Renaming updates every assignment in this group;
      removing a value never deletes media.</p>
    {!items.length && <p className="text-sm text-dim">No values yet. Open a media editor to add the first one.</p>}
    <ul className="divide-y divide-border">
      {items.map(item => <li key={item.value} className="flex items-center gap-3 py-3">
        <span className="flex-1 break-words min-w-0">{item.value}</span>
        <span className="text-sm text-dim">{item.count}</span>
        <Button variant="ghost" size="icon-sm" aria-label={`Rename ${item.value}`}
          onClick={() => { setError(''); setChange({ previous: item.value, value: item.value, remove: false }); }}><Pencil /></Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${item.value}`}
          onClick={() => { setError(''); setChange({ previous: item.value, value: item.value, remove: true }); }}><Trash2 /></Button>
      </li>)}
    </ul>
    <Dialog open={Boolean(change)} onOpenChange={open => { if (!open && !pending) { setChange(undefined); } }}>
      <DialogContent><DialogHeader><DialogTitle>{change?.remove ? 'Remove value' : 'Rename value'}</DialogTitle>
        <DialogDescription>{change?.remove ? 'Remove this value from all media in this group? Media files stay intact.'
          : 'The new name will apply to every media item with this value.'}</DialogDescription></DialogHeader>
      {change && <form className="flex flex-col gap-4" onSubmit={event => {
        event.preventDefault(); startTransition(async () => {
          try {
            await changeCustomGroupValueAction(id, change.previous, change.remove ? null : change.value);
            setChange(undefined); router.refresh();
          } catch (error) { setError(error instanceof Error ? error.message : 'Could not update value'); }
        });
      }}><FieldGroup><Field><FieldLabel htmlFor="group-value">Value</FieldLabel>
          <Input id="group-value" value={change.value} required maxLength={100} disabled={pending || change.remove}
            onChange={event => setChange({ ...change, value: event.target.value })} /></Field></FieldGroup>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={() => setChange(undefined)}>Cancel</Button>
          <Button type="submit" disabled={pending} variant={change.remove ? 'destructive' : 'default'}>
            {pending ? 'Saving…' : change.remove ? 'Remove value' : 'Save name'}</Button></DialogFooter>
      </form>}
      </DialogContent>
    </Dialog>
  </div>;
}
