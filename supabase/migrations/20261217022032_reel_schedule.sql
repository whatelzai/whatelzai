-- Only the server acting for the configured owner can access the Reel queue.
create table public.reel_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users(id),
  account text not null check (account in ('whatelz.ai', 'kingstonshuo', 'elz.ming')),
  path text not null unique check (
    path = owner_id::text || '/exports/' || account || '/' || split_part(path,'/',4)
    and split_part(path,'/',4) ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}[.]mp4$'
  ),
  filename text not null check (char_length(filename) between 5 and 255),
  caption text not null check (char_length(caption) <= 2200),
  volume smallint not null check (volume between 1 and 100),
  scheduled_at timestamptz not null check (isfinite(scheduled_at) and extract(second from scheduled_at) = 0),
  state text not null default 'draft' check (state in
    ('draft','scheduled','preparing','processing','publishing','published','failed','review','cancelled')),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  updated_at timestamptz not null default now(),
  audio_id text,
  title text,
  artist text,
  container_id text unique,
  media_id text unique,
  message text,
  check (state in ('draft','cancelled') or approved_at is not null),
  check (state not in ('processing','publishing','published') or
    (container_id is not null and audio_id is not null)),
  check (state <> 'published' or media_id is not null)
);
alter table public.reel_jobs enable row level security;
revoke all on public.reel_jobs from public, anon, authenticated, service_role;
grant select, insert, update on public.reel_jobs to service_role;
create index reel_jobs_queue on public.reel_jobs(owner_id,account,state,scheduled_at);
create index reel_jobs_history on public.reel_jobs(owner_id,account,scheduled_at desc);

-- Take one account lock so overlapping batch approvals cannot both pass
-- the spacing check. A stale selection fails the entire change.
create function public.decide_reel_jobs(p_owner uuid,p_account text,p_ids uuid[],p_action text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  changed int;
begin
  if cardinality(p_ids) not between 1 and 168 or p_ids is null then
    raise exception 'invalid selection';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text || '/' || p_account, 0));
  if p_action = 'approve' then
    update public.reel_jobs set state='scheduled', approved_at=now(), updated_at=now()
      where owner_id=p_owner and account=p_account and id=any(p_ids)
        and state='draft' and scheduled_at>now();
    get diagnostics changed = row_count;
    if exists (
      select 1 from public.reel_jobs j join public.reel_jobs other
        on j.owner_id=other.owner_id and j.account=other.account and j.id<>other.id
        and other.scheduled_at>j.scheduled_at-interval '1 hour'
        and other.scheduled_at<j.scheduled_at+interval '1 hour'
      where j.owner_id=p_owner and j.account=p_account and j.id=any(p_ids)
        and other.state not in ('draft','cancelled','failed')
    ) then
      raise exception 'overlapping reel slots' using errcode='23P01';
    end if;
  elsif p_action = 'cancel' then
    update public.reel_jobs set state='cancelled', updated_at=now()
      where owner_id=p_owner and account=p_account and id=any(p_ids)
        and state in ('draft','scheduled','preparing','processing');
    get diagnostics changed = row_count;
  else
    raise exception 'invalid action';
  end if;
  if changed <> cardinality(p_ids) then
    raise exception 'stale selection';
  end if;
end;
$$;
revoke all on function public.decide_reel_jobs(uuid,text,uuid[],text) from public, anon, authenticated;
grant execute on function public.decide_reel_jobs(uuid,text,uuid[],text) to service_role;
