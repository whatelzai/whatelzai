// Generate the initial migration once. For later additions use a new migration with only the new numbers.
import { communitySessions } from "../lib/public-events/community";
const rows = communitySessions(0).map((e) => ({
  id: e.id,
  kind: e.kind,
  title: e.title,
  venue: e.venue,
  start: e.startsAt,
  end: e.endsAt,
  amount: e.amount,
  capacity: e.capacity,
  description: e.note,
}));
console.log(`begin;
alter table public.event_signup_offers drop constraint event_signup_offers_amount_check,
 add constraint event_signup_offers_amount_check check(amount in (700,800,1300) or (event_key ~ '^EVT-[0-9]{3,}$' and amount in (0,2000)));
alter table public.event_signup_attempts drop constraint event_signup_attempts_amount_check,
 add constraint event_signup_attempts_amount_check check(amount in (0,700,800,1300) or (event_key ~ '^EVT-[0-9]{3,}$' and amount=2000));
-- Prevent duplicate public identifiers without changing historical ID formats.
create unique index community_event_number on public.events ((metadata->>'event_id')) where metadata->>'event_id' ~ '^EVT-[0-9]{3,}$';
with sessions as (
 select * from jsonb_to_recordset('${JSON.stringify(rows, null, 1).replaceAll("'", "''")}'::jsonb) as x(id text,kind text,title text,venue text,"start" text,"end" text,amount integer,capacity integer,description text)
), inserted as (
 insert into public.events(type,name,date,location,published,metadata)
 select case when kind='training' then 'training' when kind='sharing' then 'talk' else 'workshop' end,title,left("start",10)::date,venue,true,
 jsonb_build_object('event_id',id,'event_key',id,'status','scheduled','public_visibility','unlisted','community_kind',kind,'starts_at',"start",'ends_at',"end",'currency','SGD','price_minor',amount,'capacity',capacity,'public_description',description)
 from sessions returning id,metadata
)
insert into public.event_signup_offers(event_key,event_id,amount,capacity,closes_at,enabled)
select metadata->>'event_key',id,(metadata->>'price_minor')::integer,(metadata->>'capacity')::integer,(metadata->>'starts_at')::timestamptz,true from inserted;
commit;`);
