begin;
with changed as (
  update public.events e
  set name = 'AI Build Table', location = 'Bishan', type = 'workshop',
      metadata = metadata || jsonb_build_object(
        'capacity', 10, 'ends_at', e.date::text || 'T21:00:00+08:00',
        'public_description', 'Bring your own laptop and a task to work on with AI. Each session stands alone. The exact venue in Bishan is to be confirmed.')
  where metadata->>'community_kind' = 'sharing'
    and metadata->>'event_id' in ('EVT-002','EVT-005','EVT-011','EVT-013')
    and name = 'AI Sharing'
  returning id
)
update public.event_signup_offers set capacity = 10
where event_id in (select id from changed) and amount = 0;
commit;
