-- Preserve historic chats and balances without issuing new welcome credits.
drop trigger if exists member_welcome_reset on public.users;

create table public.weos_mcp_grants (
 code_hash text primary key,
 user_id uuid not null references public.users(id) on delete cascade,
 auth_id uuid not null,
 client_id text not null,
 redirect_uri text not null,
 challenge text not null,
 code_until timestamptz not null default now()+interval '2 minutes',
 token_hash text unique,
 expires_at timestamptz
);
alter table public.weos_mcp_grants enable row level security;
create policy weos_grant_service on public.weos_mcp_grants for all to service_role using (true) with check (true);
revoke all on public.weos_mcp_grants from public,anon,authenticated;
grant select,insert,update,delete on public.weos_mcp_grants to service_role;
create index weos_grants_user on public.weos_mcp_grants(user_id);

-- Identity comes exclusively from an unexpired grant, never from tool arguments.
create function public.weos_mcp_read(p_hash text,p_source text,p_query text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor_id uuid;
begin
 select g.auth_id into actor_id from public.weos_mcp_grants g
 join public.users u on u.id=g.user_id and u.supabase_auth_user_id=g.auth_id
 where g.token_hash=p_hash and g.expires_at>now()
 and weos_private.role_for_user(g.user_id) in ('beacon','torch');
 if actor_id is null then raise insufficient_privilege; end if;
 if p_source is null or p_source not in ('leads','hqh','briefings','culture','learning','products','events')
    or length(p_query)>200 then raise insufficient_privilege; end if;
 perform set_config('request.jwt.claim.sub',actor_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_id,'role','authenticated')::text,true);
 return weos_private.context_read(p_source,p_query);
end $$;
revoke all on function public.weos_mcp_read(text,text,text) from public,anon,authenticated;
grant execute on function public.weos_mcp_read(text,text,text) to service_role;
