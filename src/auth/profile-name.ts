const part = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 255) || undefined : undefined;

export function profileName(name?: string | null, given?: unknown, family?: unknown) {
  const firstName = part(given);
  const lastName = part(family);
  if (firstName || lastName) return { firstName, lastName };
  const [first, ...last] = name?.trim().split(/\s+/) ?? [];
  return { firstName: part(first), lastName: part(last.join(' ')) };
}

export function formProfileName(form: FormData) {
  const legacy = form.get('name');
  const { firstName, lastName } = !form.has('firstName') && !form.has('lastName') && typeof legacy === 'string'
    ? profileName(legacy)
    : { firstName: part(form.get('firstName')), lastName: part(form.get('lastName')) };
  return firstName && lastName ? { firstName, lastName, name: `${firstName} ${lastName}` } : null;
}
