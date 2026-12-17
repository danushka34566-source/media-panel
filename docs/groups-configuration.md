# Groups and processing configuration

Open **Admin → Configuration → Groups** with configuration permission. The list
includes all built-in/custom groups, including disabled and removed entries.

- Reorder and show/hide built-in groups. Their names, sources and addresses are fixed, and they cannot be removed.
- Rename, remove and restore custom groups.
- Edit any group to enable photos, videos or both. Turning both off disables the group.
- Add custom groups for photos, videos or both.
- Use **Values** for manual groups. Custom values can be renamed or removed
  across the library; automatic groups retain their original metadata source.

Removing a custom group preserves its media and assignments. Legacy built-in
labels are retained; previously removed built-ins become disabled permanent definitions.
Custom addresses use `/group/{slug}/{value}` and survive label changes.
Availability controls browsing, counts, pagination and editor fields. Hidden editor
fields retain saved metadata when other fields are edited. Administrative value
management retains access to all previously assigned values.

Custom fields appear in media Details, including desktop upload drafts. Values
survive registration and remain editable afterwards. Sidebar, search and mobile
group shortcuts use the saved definitions. Search is available on every screen.
Group filters retain media scope across pagination and detail navigation.

## Storage and permissions

Definitions use the server-only `media_group_configuration` table. Saves compare
revisions to prevent stale editors from replacing another administrator's work.
Configuration permission is required for definitions and global value changes;
assigning values uses the existing media editing permission.

Assignments use a `custom_groups` JSONB column with a GIN index. Existing tables
gain this column/index automatically without dropping media or historical data.
Assignments and media metadata commit in the same write. Public counts/pages
exclude hidden media. Authorized value management also includes hidden and
previously assigned out-of-scope media.

## Processing controls

**Configuration → Processing** has separate orchestrator and processor controls.
Enabled services show **Set up / Edit setup** and **Advanced** dialogs. Disabling
the external orchestrator retains its connection and selects the existing panel
coordinator. Video processing continues to belong to dedicated processors.

Disabling the processor pauses new video claims and processor-owned registration.
Panel registration remains available and queued videos wait for processors.
Active job lease handling is unchanged.

Blank or omitted masked fields retain their keys. Settings/connections commit
together; stale dialogs cannot silently replace another administrator's settings.
Keys and group definitions are protected from public/Supabase anonymous access.

## Removed optional features

Recipes, color sorting/analysis, priority sorting, low grid density, the old grid
aspect-ratio override, matting, Geo privacy, legacy OG bottom alignment, AI text
generation, Google Places and external-service Redis limiting have been removed.
Historical database columns remain inert to preserve data.

Square/wide grids retain high density; OG captions use top alignment. Original
image uploads remain intact with separate display derivatives. JSON/RSS feeds
and authentication rate limits remain available.
