-- Record the count used to choose the audience, never a draft-time override.
alter table public.reel_jobs
  add column followers bigint check (followers between 0 and 9007199254740991),
  add column mode text generated always as (
    case when followers is null then null
         when followers >= 200 then 'trial' else 'regular' end
  ) stored;

-- One private Facebook Login grant per owner and Instagram account.
create table public.reel_connections (
  owner_id uuid not null references public.users(id),
  account text not null check (account in ('whatelz.ai','kingstonshuo','elz.ming')),
  primary key (owner_id, account),
  revision uuid not null default gen_random_uuid(),
  state_hash text unique,
  valid_until timestamptz,
  encrypted_access text,
  expires_at timestamptz,
  check ((state_hash is null) = (valid_until is null)),
  check ((encrypted_access is null) = (expires_at is null))
);
alter table public.reel_connections enable row level security;
revoke all on public.reel_connections from public, anon, authenticated, service_role;
grant select, insert, update on public.reel_connections to service_role;
