-- Private originals and rendered files. No public or browser data API grants.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('studio-assets','studio-assets',false,104857600,
 array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime']);
create table public.studio_assets (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.users(id),
 path text unique not null, sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
 filename text not null check (length(filename) between 1 and 255),
 mime text not null check (mime in ('image/jpeg','image/png','image/webp','video/mp4','video/quicktime')),
 bytes integer not null check (bytes between 1 and 104857600),
 collection text not null check (length(collection) between 1 and 160),
 notes text not null default '' check (length(notes)<=2000),
 width integer not null check(width>0), height integer not null check(height>0), duration double precision,
 created_at timestamptz not null default now(),
 unique(owner_id,sha256),
 check (path=owner_id::text||'/'||sha256||case mime when 'image/jpeg' then '.jpg' when 'image/png' then '.png' when 'image/webp' then '.webp' when 'video/mp4' then '.mp4' else '.mov' end)
);
create index studio_library on public.studio_assets(owner_id,created_at desc,id);
alter table public.reel_jobs add column original_audio boolean not null default false;

create table public.studio_posts (
 id uuid primary key default gen_random_uuid(), revision uuid not null default gen_random_uuid(),
 owner_id uuid not null references public.users(id), batch_id uuid not null, sequence smallint not null,
 campaign text not null check(length(campaign) between 1 and 160),
 brief text not null default '' check(length(brief)<=3000), shared boolean not null default false,
 account text not null check(account in ('whatelz.ai','kingstonshuo','elz.ming')),
 format text not null check(format in ('photo','carousel','story','reel','threads')),
 source_ids uuid[] not null, asset_ids uuid[] not null,
 caption text not null check (length(caption)<=case format when 'threads' then 500 when 'story' then 0 else 2200 end),
 state text not null default 'draft' check(state in ('draft','scheduled','preparing','processing','publishing','published','failed','review','cancelled')),
 scheduled_at timestamptz check(isfinite(scheduled_at) and extract(second from scheduled_at)=0),
 approved_at timestamptz, published_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 container_id text, media_id text, message text, reel_job_id uuid unique references public.reel_jobs(id),
 unique(owner_id,batch_id,sequence),
 check(state in ('draft','cancelled') or (approved_at is not null and scheduled_at is not null)),
 check(state<>'published' or media_id is not null),
 check(case format when 'threads' then cardinality(asset_ids)=0 and length(trim(caption))>0
 when 'carousel' then cardinality(asset_ids) between 2 and 10 else cardinality(asset_ids)=1 end)
);
create index studio_due on public.studio_posts(owner_id,state,scheduled_at);
create index studio_recent on public.studio_posts(owner_id,created_at desc,sequence);
create unique index studio_slot on public.studio_posts(owner_id,account,(format='threads'),scheduled_at)
 where state not in ('draft','cancelled','failed');
alter table public.studio_assets enable row level security;
alter table public.studio_posts enable row level security;
revoke all on public.studio_assets, public.studio_posts from public,anon,authenticated,service_role;
grant select,insert on public.studio_assets to service_role;
grant select,insert,update on public.studio_posts to service_role;

-- The existing Reel queue owns publication, including cancellations from Reel Bank.
create function public.sync_studio_reel() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.original_audio then
  update public.studio_posts set state=new.state,message=new.message,media_id=new.media_id,
   container_id=new.container_id,updated_at=now(),revision=gen_random_uuid(),
   published_at=case when new.state='published' then coalesce(published_at,now()) end
   where owner_id=new.owner_id and reel_job_id=new.id;
 end if;
 return new;
end $$;
revoke all on function public.sync_studio_reel() from public,anon,authenticated;
create trigger studio_reel_status after update of state on public.reel_jobs
 for each row when (new.original_audio) execute function public.sync_studio_reel();

-- Approve an exact snapshot, atomically. Between preview and approval even a
-- one-character edit invalidates the selection. A conflicting slot rolls back all rows.
create function public.approve_studio(p_owner uuid,p_items jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare
 item record; post public.studio_posts%rowtype; job uuid;
begin
 if p_items is null or jsonb_array_length(p_items) not between 1 and 16 then raise exception 'invalid batch'; end if;
 for item in select * from jsonb_to_recordset(p_items) as t(id uuid,revision uuid,export_path text) order by id loop
  select * into strict post from public.studio_posts where owner_id=p_owner and id=item.id and revision=item.revision
   and state='draft' and scheduled_at>now() for update;
  job:=null;
  if post.format='reel' then
   insert into public.reel_jobs(owner_id,account,path,filename,caption,volume,scheduled_at,original_audio)
    values(p_owner,post.account,item.export_path,'studio-'||post.id::text||'.mp4',post.caption,1,post.scheduled_at,true) returning id into job;
   perform public.decide_reel_jobs(p_owner,post.account,array[job],'approve');
  end if;
  update public.studio_posts set state='scheduled',reel_job_id=job,approved_at=now(),updated_at=now(),shared=false,revision=gen_random_uuid() where id=post.id;
 end loop;
end $$;
revoke all on function public.approve_studio(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.approve_studio(uuid,jsonb) to service_role;
