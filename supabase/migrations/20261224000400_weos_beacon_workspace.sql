-- Previously consented connections stay read-only, including unredeemed codes.
alter table public.weos_mcp_grants add column access_scope text not null default 'weos.read'
 check(access_scope in ('weos.read','weos.full'));

create function public.weos_workspace(p_hash text,p_action text,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid; partner uuid; target uuid; lead uuid; owner uuid;
 tbl text; allowed text[]; fields jsonb; cols text; vals text; result jsonb;
 q text; skip_rows int;
begin
 select g.user_id into strict actor from public.weos_mcp_grants g
 join public.users u on u.id=g.user_id and u.supabase_auth_user_id=g.auth_id
 where g.token_hash=p_hash and g.expires_at>now() and g.access_scope='weos.full'
 and weos_private.role_for_user(g.user_id) in ('beacon','torch') for share of g;
 -- Both seats must be active, account-bound, reciprocal and on the same team.
 select b.user_id into partner from public.business_team_accounts a
 join public.business_team_accounts b on b.team_id=a.team_id and b.user_id<>actor
 join public.weos_communities c on c.team_id=a.team_id and c.slug='whatelz'
 join public.weos_community_memberships m on m.community_id=c.id and m.person_id=a.person_id
 join public.weos_community_memberships n on n.community_id=c.id and n.person_id=b.person_id
 where a.user_id=actor and m.status='active' and n.status='active'
 and m.role_code='beacon' and n.role_code='beacon'
 and m.metadata->>'weos_beacon_user_id'=actor::text and n.metadata->>'weos_beacon_user_id'=b.user_id::text
 and m.metadata->>'network_edit_partner'=b.user_id::text and n.metadata->>'network_edit_partner'=actor::text;
 lead:=(p_fields->>'lead_id')::uuid;
 if p_action='weos_find' then
  q:=lower(coalesce(p_fields->>'query','')); skip_rows:=coalesce((p_fields->>'offset')::int,0);
  return jsonb_build_object(
   'baobeis',(select coalesce(jsonb_agg(x),'[]') from (
    select l.id,l.name,l.revision,l.stage,l.region,l.membership,l.goal,l.is_priority,l.next_action,l.follow_up_on,l.owner_id=actor as mine
    from public.member_leads l where l.owner_id in(actor,partner) and public.can_read_member_lead(actor,l.id)
    and (lead is null or l.id=lead) and strpos(lower(l.name),q)>0 order by l.name,l.id limit 20 offset skip_rows)x),
   'notes',(select coalesce(jsonb_agg(x),'[]') from (
    select n.id,n.title,n.revision,n.kind,n.occurred_on,n.lead_ids,n.owner_id=actor as mine
    from public.member_briefings n where n.owner_id in(actor,partner) and public.can_read_member_briefing(actor,n.id)
    and (lead is null or lead=any(n.lead_ids)) and strpos(lower(n.title),q)>0 order by n.occurred_on desc,n.id limit 20 offset skip_rows)x),
   'activities',(select coalesce(jsonb_agg(x),'[]') from (
    select a.id,a.lead_id,a.revision,a.title,a.activity_on,a.status from public.member_lead_activities a
    where a.owner_id in(actor,partner) and public.can_read_member_lead(actor,a.lead_id)
    and (lead is null or a.lead_id=lead) and strpos(lower(a.title),q)>0 order by a.activity_on desc,a.id limit 20 offset skip_rows)x)
  );
 end if;
 target:=(p_fields->>'id')::uuid;
 fields:=p_fields-'id'-'revision';
 owner:=actor;
 if p_action in ('weos_create_baobei','weos_update_baobei') then
  tbl:='member_leads';
  if target is not null then
   select owner_id into strict owner from public.member_leads where id=target and public.can_read_member_lead(actor,id) for update;
  end if;
  allowed:=array['name','region','membership','stage','goal','relationship','story','interests','concerns','next_action','follow_up_on','is_priority'];
  if owner=actor then allowed:=allowed||array['visibility','email','phone','birthday','zodiac','notes']; end if;
 elsif p_action in ('weos_create_activity','weos_update_activity') then
  tbl:='member_lead_activities';
  allowed:=array['title','status','activity_on','notes'];
  if target is not null then
   select lead_id into strict lead from public.member_lead_activities where id=target;
  else allowed:=array_append(allowed,'lead_id'); end if;
  select owner_id into strict owner from public.member_leads where id=lead and public.can_read_member_lead(actor,id) for share;
 elsif p_action in ('weos_create_note','weos_update_note') then
  tbl:='member_briefings';
  allowed:=array['title','observations','reflections','next_steps'];
  if target is not null then
   select owner_id into strict owner from public.member_briefings where id=target and public.can_read_member_briefing(actor,id) for update;
  elsif jsonb_array_length(fields->'lead_ids')>0 then
   select owner_id into strict owner from public.member_leads where id=(fields->'lead_ids'->>0)::uuid;
  end if;
  if fields ? 'lead_ids' and exists(select from jsonb_array_elements_text(fields->'lead_ids') v
    where not exists(select from public.member_leads l where l.id=v::uuid and l.owner_id=owner and public.can_read_member_lead(actor,l.id)))
    then raise insufficient_privilege; end if;
  if owner=actor or target is null then allowed:=allowed||array['kind','occurred_on','event_name','lead_ids','status','visibility']; end if;
  if owner<>actor and target is null and (coalesce(fields->>'visibility','team')<>'team' or coalesce(fields->>'status','draft')<>'draft') then raise insufficient_privilege; end if;
 else raise insufficient_privilege; end if;
 if owner<>actor and owner is distinct from partner then raise insufficient_privilege; end if;
 if fields='{}'::jsonb or fields-allowed<>'{}'::jsonb or (target is null)<>(p_action like 'weos_create_%') then raise insufficient_privilege; end if;
 -- Only identifiers in the above fixed lists reach format(). Values remain parameters.
 select string_agg(format('%I',k),',' order by k),string_agg(format('r.%I',k),',' order by k)
 into cols,vals from jsonb_object_keys(fields) k;
 if target is null then
  execute format('insert into public.%1$I(owner_id,%2$s) select $2,%3$s from jsonb_populate_record(null::public.%1$I,$1) r returning jsonb_build_object(''id'',id,''revision'',revision)',tbl,cols,vals)
   into strict result using fields,owner;
 else
  execute format('update public.%1$I t set (%2$s,revision,updated_at)=(%3$s,t.revision+1,now()) from jsonb_populate_record(null::public.%1$I,$1) r where t.owner_id=$2 and t.id=$3 and t.revision=$4 returning jsonb_build_object(''id'',t.id,''revision'',t.revision)',tbl,cols,vals)
   into strict result using fields,owner,target,(p_fields->>'revision')::int;
 end if;
 return result;
end $$;
revoke all on function public.weos_workspace(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.weos_workspace(text,text,jsonb) to service_role;
