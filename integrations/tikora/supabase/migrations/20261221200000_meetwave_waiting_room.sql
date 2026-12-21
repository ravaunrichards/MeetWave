-- MeetWave host-controlled waiting room.
-- Source-only until the production migration chain and recovery plan are approved.

create table if not exists public.meetwave_waiting_room (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'admitted', 'denied')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  unique (meeting_id, user_id)
);

create index if not exists meetwave_waiting_room_queue_idx
  on public.meetwave_waiting_room(meeting_id, requested_at)
  where status = 'waiting';

alter table public.meetwave_waiting_room enable row level security;
revoke all on table public.meetwave_waiting_room from anon, authenticated;
grant all on table public.meetwave_waiting_room to service_role;
grant select on public.meetwave_waiting_room to authenticated;

create policy "Meeting hosts and co-hosts can read waiting room"
on public.meetwave_waiting_room for select to authenticated
using (
  exists (
    select 1 from public.meetwave_meetings m
    where m.id = meeting_id and m.host_id = (select auth.uid())
  )
  or exists (
    select 1 from public.meetwave_participants p
    where p.meeting_id = meetwave_waiting_room.meeting_id
      and p.user_id = (select auth.uid())
      and p.role = 'co_host'
      and p.status = 'joined'
  )
);

do $meetwave_waiting_pub$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'meetwave_waiting_room'
  ) then
    alter publication supabase_realtime add table public.meetwave_waiting_room;
  end if;
end;
$meetwave_waiting_pub$;

comment on table public.meetwave_waiting_room is 'MeetWave host-controlled admission queue, separate from Tikora LIVE.';
