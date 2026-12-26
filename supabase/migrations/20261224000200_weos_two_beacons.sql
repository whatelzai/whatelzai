-- Only the existing reciprocal editing pair. Preserve all non-Whatelz memberships.
do $$
declare
  workspace uuid;
  seats integer;
begin
  select c.id into strict workspace
  from public.weos_communities c
  join public.weos_community_memberships m on m.community_id=c.id
  join public.business_team_accounts a on a.team_id=m.team_id and a.person_id=m.person_id
  join public.users u on u.id=a.user_id
  where c.slug='whatelz' and m.role_code='beacon' and m.status='active'
    and u.role='superadmin' and m.metadata ? 'network_edit_partner';

  update public.weos_community_memberships m
  set role_code='beacon',metadata=m.metadata||jsonb_build_object('weos_beacon_user_id',a.user_id)
  from public.business_team_accounts a
  where m.community_id=workspace and m.status='active'
    and a.team_id=m.team_id and a.person_id=m.person_id
    and exists (
      select 1 from public.weos_community_memberships n
      join public.business_team_accounts b on b.team_id=n.team_id and b.person_id=n.person_id
      where n.community_id=workspace and n.status='active' and b.user_id<>a.user_id
        and n.metadata->>'network_edit_partner'=a.user_id::text
        and m.metadata->>'network_edit_partner'=b.user_id::text
    );
  get diagnostics seats=row_count;
  if seats<>2 then raise exception 'Expected exactly two paired seats'; end if;
  update public.weos_community_memberships
  set status='proposed'
  where community_id=workspace and status='active' and not (metadata ? 'weos_beacon_user_id');
  if (select count(*) from public.weos_community_memberships where community_id=workspace and status='active')<>2
    then raise exception 'Unexpected extra seats'; end if;
end $$;

-- Legacy RLS capability names are private. Never confer owner-only chat
-- oversight, social accounts or hidden data from the app's Beacon label.
create or replace function weos_private.role_for_user(p_user uuid)
returns text language sql stable security definer set search_path='' as $$
 select coalesce((
   select case when u.role='superadmin' then 'beacon' else 'torch' end
   from public.users u
   join public.business_team_accounts a on a.user_id=u.id
   join public.weos_community_memberships m on m.person_id=a.person_id and m.team_id=a.team_id
   join public.weos_communities c on c.id=m.community_id and c.team_id=m.team_id
   where u.id=p_user and c.slug='whatelz' and m.status='active' and m.role_code='beacon'
     and m.metadata->>'weos_beacon_user_id'=u.id::text
 ),'guest');
$$;
