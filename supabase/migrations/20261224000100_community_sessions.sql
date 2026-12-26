begin;
alter table public.event_signup_offers drop constraint event_signup_offers_amount_check,
 add constraint event_signup_offers_amount_check check(amount in (700,800,1300) or (event_key ~ '^EVT-[0-9]{3,}$' and amount in (0,2000)));
alter table public.event_signup_attempts drop constraint event_signup_attempts_amount_check,
 add constraint event_signup_attempts_amount_check check(amount in (0,700,800,1300) or (event_key ~ '^EVT-[0-9]{3,}$' and amount=2000));
-- Prevent duplicate public identifiers without changing historical ID formats.
create unique index community_event_number on public.events ((metadata->>'event_id')) where metadata->>'event_id' ~ '^EVT-[0-9]{3,}$';
with sessions as (
 select * from jsonb_to_recordset('[
 {
  "id": "EVT-001",
  "kind": "running",
  "title": "Tuesday Night Run",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-01-05T19:00:00+08:00",
  "end": "2027-01-05T21:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Join the run, then stay for dinner or supper if you like. Everyone pays for their own meal."
 },
 {
  "id": "EVT-002",
  "kind": "sharing",
  "title": "AI Sharing",
  "venue": "Paya Lebar",
  "start": "2027-01-07T19:00:00+08:00",
  "end": "2027-01-07T21:30:00+08:00",
  "amount": 0,
  "capacity": 30,
  "description": "Bring your questions for a live demo and a conversation about using AI."
 },
 {
  "id": "EVT-003",
  "kind": "books",
  "title": "Saturday Picnic Reading",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-01-09T08:00:00+08:00",
  "end": "2027-01-09T10:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Bring a book, something to sit on and your own breakfast."
 },
 {
  "id": "EVT-004",
  "kind": "running",
  "title": "Tuesday Night Run",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-01-12T19:00:00+08:00",
  "end": "2027-01-12T21:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Join the run, then stay for dinner or supper if you like. Everyone pays for their own meal."
 },
 {
  "id": "EVT-005",
  "kind": "sharing",
  "title": "AI Sharing",
  "venue": "Paya Lebar",
  "start": "2027-01-14T19:00:00+08:00",
  "end": "2027-01-14T21:30:00+08:00",
  "amount": 0,
  "capacity": 30,
  "description": "Bring your questions for a live demo and a conversation about using AI."
 },
 {
  "id": "EVT-006",
  "kind": "running",
  "title": "Tuesday Night Run",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-01-19T19:00:00+08:00",
  "end": "2027-01-19T21:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Join the run, then stay for dinner or supper if you like. Everyone pays for their own meal."
 },
 {
  "id": "EVT-007",
  "kind": "running",
  "title": "Tuesday Night Run",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-01-26T19:00:00+08:00",
  "end": "2027-01-26T21:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Join the run, then stay for dinner or supper if you like. Everyone pays for their own meal."
 },
 {
  "id": "EVT-008",
  "kind": "training",
  "title": "Hands-on AI Training",
  "venue": "Paya Lebar",
  "start": "2027-01-28T19:00:00+08:00",
  "end": "2027-01-28T21:30:00+08:00",
  "amount": 2000,
  "capacity": 10,
  "description": "Check in from 7 pm. Bring a laptop for the hands-on session from 7:30 to 9:30 pm."
 },
 {
  "id": "EVT-009",
  "kind": "books",
  "title": "Saturday Picnic Reading",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-01-30T08:00:00+08:00",
  "end": "2027-01-30T10:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Bring a book, something to sit on and your own breakfast."
 },
 {
  "id": "EVT-010",
  "kind": "running",
  "title": "Tuesday Night Run",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-02-02T19:00:00+08:00",
  "end": "2027-02-02T21:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Join the run, then stay for dinner or supper if you like. Everyone pays for their own meal."
 },
 {
  "id": "EVT-011",
  "kind": "sharing",
  "title": "AI Sharing",
  "venue": "Paya Lebar",
  "start": "2027-02-04T19:00:00+08:00",
  "end": "2027-02-04T21:30:00+08:00",
  "amount": 0,
  "capacity": 30,
  "description": "Bring your questions for a live demo and a conversation about using AI."
 },
 {
  "id": "EVT-012",
  "kind": "running",
  "title": "Tuesday Night Run",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-02-16T19:00:00+08:00",
  "end": "2027-02-16T21:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Join the run, then stay for dinner or supper if you like. Everyone pays for their own meal."
 },
 {
  "id": "EVT-013",
  "kind": "sharing",
  "title": "AI Sharing",
  "venue": "Paya Lebar",
  "start": "2027-02-18T19:00:00+08:00",
  "end": "2027-02-18T21:30:00+08:00",
  "amount": 0,
  "capacity": 30,
  "description": "Bring your questions for a live demo and a conversation about using AI."
 },
 {
  "id": "EVT-014",
  "kind": "books",
  "title": "Saturday Picnic Reading",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-02-20T08:00:00+08:00",
  "end": "2027-02-20T10:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Bring a book, something to sit on and your own breakfast."
 },
 {
  "id": "EVT-015",
  "kind": "running",
  "title": "Tuesday Night Run",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-02-23T19:00:00+08:00",
  "end": "2027-02-23T21:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Join the run, then stay for dinner or supper if you like. Everyone pays for their own meal."
 },
 {
  "id": "EVT-016",
  "kind": "training",
  "title": "Hands-on AI Training",
  "venue": "Paya Lebar",
  "start": "2027-02-25T19:00:00+08:00",
  "end": "2027-02-25T21:30:00+08:00",
  "amount": 2000,
  "capacity": 10,
  "description": "Check in from 7 pm. Bring a laptop for the hands-on session from 7:30 to 9:30 pm."
 },
 {
  "id": "EVT-017",
  "kind": "books",
  "title": "Saturday Picnic Reading",
  "venue": "Bishan–Ang Mo Kio Park",
  "start": "2027-02-27T08:00:00+08:00",
  "end": "2027-02-27T10:00:00+08:00",
  "amount": 0,
  "capacity": 10,
  "description": "Bring a book, something to sit on and your own breakfast."
 }
]'::jsonb) as x(id text,kind text,title text,venue text,"start" text,"end" text,amount integer,capacity integer,description text)
), inserted as (
 insert into public.events(type,name,date,location,published,metadata)
 select case when kind='training' then 'training' when kind='sharing' then 'talk' else 'workshop' end,title,left("start",10)::date,venue,true,
 jsonb_build_object('event_id',id,'event_key',id,'status','scheduled','public_visibility','unlisted','community_kind',kind,'starts_at',"start",'ends_at',"end",'currency','SGD','price_minor',amount,'capacity',capacity,'public_description',description)
 from sessions returning id,metadata
)
insert into public.event_signup_offers(event_key,event_id,amount,capacity,closes_at,enabled)
select metadata->>'event_key',id,(metadata->>'price_minor')::integer,(metadata->>'capacity')::integer,(metadata->>'starts_at')::timestamptz,true from inserted;
commit;
