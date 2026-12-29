-- Drive is authoritative for both the originals and rendered files.
-- The existing path is retained as a logical owner/content key only.
alter table public.studio_assets
  add column drive_file_id text check (length(drive_file_id) <= 256 and drive_file_id ~ '^[a-zA-Z0-9_-]+$'),
  drop constraint studio_assets_bytes_check,
  alter column bytes type bigint,
  alter column width drop not null,
  alter column height drop not null;

alter table public.studio_assets
  add constraint studio_assets_bytes_check check (bytes between 1 and 5497558138880),
  add constraint studio_assets_dimensions check (
    (width is null and height is null and duration is null and drive_file_id is not null)
    or (width is not null and height is not null)),
  -- Apply to all future writes, without rewriting historical records.
  add constraint studio_assets_requires_drive check (drive_file_id is not null) not valid;

-- The first editor request can fill video dimensions once Drive has processed it.
grant update(width,height,duration) on public.studio_assets to service_role;
