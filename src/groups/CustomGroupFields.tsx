'use client';

import { useEffect, useState } from 'react';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import { useGroups } from './GroupProvider';
import { GROUP_VALUES_ERROR, GroupAssignments, parseGroupAssignments } from '.';
import { getCustomGroupChoicesAction } from './actions';

export default function CustomGroupFields({ value, mediaType, onChange }: {
  value?: string, mediaType: string, onChange: (value: string) => void
}) {
  const { groups } = useGroups();
  const [choices, setChoices] = useState<Record<string, string[]>>({});
  const custom = groups.filter(group => group.source === 'custom' &&
    (group.scope === 'both' || group.scope === mediaType));
  useEffect(() => {
    if (!custom.length) { return; }
    let active = true;
    getCustomGroupChoicesAction().then(result => { if (active) { setChoices(result); } }).catch(() => undefined);
    return () => { active = false; };
  // Fetch once per catalog change; selections are kept in the parent form.
  }, [groups, custom.length]);
  let selected: GroupAssignments = {};
  try {
    const parsed = JSON.parse(value || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      selected = Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string[]] =>
        Array.isArray(entry[1]) && entry[1].every(value => typeof value === 'string')));
    }
  } catch {}
  const errorFor = (id: string) => {
    try { parseGroupAssignments({ [id]: selected[id] ?? [] }); return undefined; }
    catch { return GROUP_VALUES_ERROR; }
  };
  if (!custom.length) { return null; }
  return <div className="flex flex-col gap-4 mt-5" aria-label="Custom groups">
    {custom.map(group => <FieldsetWithStatus key={group.id}
      id={`media-group-${group.id}`} label={group.label} value={(selected[group.id] ?? []).join(', ')}
      error={errorFor(group.id)}
      tagOptions={(choices[group.id] ?? []).map(value => ({ value }))}
      tagOptionsShouldParameterize={false} tagOptionsAllowNewValues
      note="Separate values with commas" onChange={text => onChange(JSON.stringify({ ...selected,
        [group.id]: text.split(',').map(item => item.trim()).filter(Boolean),
      }))} />)}
  </div>;
}
