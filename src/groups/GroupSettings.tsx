'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Folder, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { GroupCatalog, MediaGroup } from '.';
import { saveGroupsAction } from './actions';

const managementPaths: Record<string, string> = {
  categories: '/admin/categories', tags: '/admin/tags', albums: '/admin/albums',
  studios: '/admin/studios', performers: '/admin/performers', 'content-types': '/admin/content-types',
};

export default function GroupSettings({ initialCatalog }: { initialCatalog?: GroupCatalog }) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [editing, setEditing] = useState<MediaGroup>();
  const [removing, setRemoving] = useState<MediaGroup>();
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  if (!catalog) {
    return <div role="alert">Could not load groups. <Button variant="outline"
      onClick={() => router.refresh()}>Retry</Button></div>;
  }
  const save = (groups: MediaGroup[]) => {
    setError('');
    startTransition(async () => {
      try {
        const result = await saveGroupsAction({ ...catalog, groups });
        if (result.error) { setError(result.error); return; }
        if (result.catalog) { setCatalog(result.catalog); setEditing(undefined); setRemoving(undefined); }
      } catch { setError('Could not save groups. Try again.'); }
    });
  };
  const patch = (id: string, values: Partial<MediaGroup>) =>
    save(catalog.groups.map(group => group.id === id ? { ...group, ...values } : group));
  const move = (index: number, direction: number) => {
    const groups = [...catalog.groups], target = index + direction;
    if (target < 0 || target >= groups.length) { return; }
    [groups[index], groups[target]] = [groups[target], groups[index]];
    save(groups);
  };
  return <section className="flex flex-col gap-5 min-w-0" aria-labelledby="groups-title">
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 id="groups-title" className="font-medium text-foreground">Library groups</h3>
      <Button size="sm" disabled={pending} onClick={() => setEditing({
        id: `custom-${crypto.randomUUID()}`, slug: '', label: '', source: 'custom',
        scope: 'both', enabled: true, removed: false,
      })}><Plus data-icon="inline-start" />Add group</Button>
      </div>
      <p className="text-sm text-muted-foreground max-w-lg">Choose the groups people can browse.
        Arrange built-in groups, choose their media availability, or add your own.</p>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}
      {' '}<Button size="sm" variant="ghost" onClick={() => window.location.reload()}>Reload</Button></p>}
    <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
      {catalog.groups.map((group, index) => <li key={group.id}
        className="flex flex-wrap items-center gap-3 px-3 py-3 sm:px-4">
        <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="flex-1 min-w-28 flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`min-w-0 break-words ${group.removed ? 'text-muted-foreground line-through' : 'font-medium'}`}>{group.label}</span>
            <Badge variant="secondary">{group.removed ? 'Removed' : group.source === 'builtin' ? 'Built-in' : 'Custom'}</Badge>
          </div>
          <span className="text-xs text-muted-foreground">{!group.enabled ? 'Disabled'
            : group.scope === 'both' ? 'Photos and videos' : group.scope === 'photo' ? 'Photos' : 'Videos'}</span>
        </div>
        {!group.removed && <Switch checked={group.enabled} disabled={pending}
          aria-label={`Show ${group.label}`} onCheckedChange={enabled => patch(group.id, { enabled })} />}
        <div className="flex items-center gap-1 ml-auto">
          {group.removed ? <Button variant="ghost" size="sm" disabled={pending}
            onClick={() => patch(group.id, { removed: false, enabled: true })}>
            <RotateCcw data-icon="inline-start" />Restore</Button> : <>
            {(managementPaths[group.id] || group.source === 'custom') && <Button
              size="sm" variant="ghost" render={<Link href={managementPaths[group.id] ?? `/admin/groups/${group.id}`} />}>Values</Button>}
            <Button variant="ghost" size="icon-sm" disabled={pending || index === 0}
              aria-label={`Move ${group.label} up`} onClick={() => move(index, -1)}><ArrowUp /></Button>
            <Button variant="ghost" size="icon-sm" disabled={pending || index === catalog.groups.length - 1}
              aria-label={`Move ${group.label} down`} onClick={() => move(index, 1)}><ArrowDown /></Button>
            <Button variant="ghost" size="icon-sm" disabled={pending}
              aria-label={`Edit ${group.label}`} onClick={() => setEditing({ ...group })}><Pencil /></Button>
            {group.source === 'custom' && <Button variant="ghost" size="icon-sm" disabled={pending}
              aria-label={`Remove ${group.label}`} onClick={() => setRemoving(group)}><Trash2 /></Button>}
          </>}
        </div>
      </li>)}
    </ul>
    <p className="text-xs text-muted-foreground">Built-in names and sources are fixed. Disabling a group or removing a custom group
      preserves its media and assignments.</p>
    <Dialog open={Boolean(editing)} onOpenChange={open => { if (!open && !pending) { setEditing(undefined); } }}>
      <DialogContent><DialogHeader>
        <DialogTitle>{editing && catalog.groups.some(group => group.id === editing.id) ? 'Edit group' : 'Add a group'}</DialogTitle>
        <DialogDescription>{editing?.source === 'builtin'
          ? 'Built-in names and sources are fixed. Choose where this group is available.'
          : 'Give your group a clear name and choose where it is available. Existing links keep their address when renamed.'}</DialogDescription>
      </DialogHeader>
      {editing && <form onSubmit={event => {
        event.preventDefault();
        const existing = catalog.groups.some(group => group.id === editing.id);
        const slug = editing.slug || editing.label.toLowerCase().normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || editing.id;
        save(existing ? catalog.groups.map(group => group.id === editing.id ? editing : group)
          : [...catalog.groups, { ...editing, slug }]);
      }} className="flex flex-col gap-5">
        <FieldGroup>
          <Field><FieldLabel htmlFor="group-name">Name</FieldLabel>
            <Input id="group-name" value={editing.label} maxLength={50} required autoFocus={editing.source === 'custom'} disabled={pending || editing.source === 'builtin'}
              onChange={event => setEditing({ ...editing, label: event.target.value })} /></Field>
          <Field><FieldLabel htmlFor="group-scope">Available for</FieldLabel>
              <ToggleGroup id="group-scope" variant="outline" size="sm" disabled={pending} multiple
                value={editing.enabled ? editing.scope === 'both' ? ['photo', 'video'] : [editing.scope] : []} onValueChange={values => {
                  setEditing({ ...editing, enabled: values.length > 0,
                    scope: values.length === 2 ? 'both' : values[0] === 'photo' ? 'photo' : values[0] === 'video' ? 'video' : editing.scope });
                }} aria-label="Available media types">
                <ToggleGroupItem value="photo">Photos</ToggleGroupItem>
                <ToggleGroupItem value="video">Videos</ToggleGroupItem>
              </ToggleGroup>
              <p className="text-xs text-muted-foreground">Enable either or both. Turning both off disables this group.</p>
            </Field>
        </FieldGroup>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={() => setEditing(undefined)}>Cancel</Button>
          <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save group'}</Button></DialogFooter>
      </form>}
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(removing)} onOpenChange={open => { if (!open && !pending) { setRemoving(undefined); } }}>
      <DialogContent><DialogHeader><DialogTitle>Remove {removing?.label}?</DialogTitle>
        <DialogDescription>This removes the group from browsing. Media and saved values stay intact, and you can restore it here.</DialogDescription>
      </DialogHeader><DialogFooter>
        <Button variant="outline" disabled={pending} onClick={() => setRemoving(undefined)}>Cancel</Button>
        <Button variant="destructive" disabled={pending} onClick={() => removing && patch(removing.id, { removed: true, enabled: false })}>
          {pending ? 'Removing…' : 'Remove group'}</Button>
      </DialogFooter></DialogContent>
    </Dialog>
  </section>;
}
