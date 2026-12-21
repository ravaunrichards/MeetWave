-- MeetWave foundation: isolated meeting domain inside Tikora.
-- This migration is intentionally committed but not applied to production until
-- the repository's two previously documented pending migrations are reconciled.

create table if not exists public.meetwave_meetings (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  meeting_code text not null unique check (meeting_code ~ '^[A-Z0-9]{10,16}$'),
  livekit_room_name text not null unique,
  visibility text not null default 'unlisted' check (visibility in ('private', 'unlisted', 'public')),
  status text not null default 'scheduled' check (status in ('scheduled', 'active', 'ended', 'cancelled')),
  scheduled_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  max_participants integer not null default 100 check (max_participants between 2 and 500),
  recurrence_rule jsonb not null default '{}'::jsonb check (jsonb_typeof(recurrence_rule) = 'object'),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meetwave_participants (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'participant' check (role in ('host', 'co_host', 'presenter', 'participant')),
  status text not null default 'invited' check (status in ('invited', 'waiting', 'joined', 'left', 'removed', 'blocked')),
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  invited_at timestamptz,
  joined_at timestamptz,
  left_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (meeting_id, user_id)
);

create table if not exists public.meetwave_invitations (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  invitee_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (meeting_id, invitee_id)
);

create table if not exists public.meetwave_messages (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 8000),
  message_type text not null default 'text' check (message_type in ('text', 'system', 'file', 'link')),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);

create table if not exists public.meetwave_attachments (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  message_id uuid references public.meetwave_messages(id) on delete cascade,
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.meetwave_recordings (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  host_id uuid not null references public.profiles(id) on delete cascade,
  egress_id text unique,
  storage_path text not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'ready', 'failed', 'deleted')),
  consent_record jsonb not null default '{}'::jsonb,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  retention_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meetwave_transcripts (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  recording_id uuid references public.meetwave_recordings(id) on delete set null,
  language_code text not null,
  transcript jsonb not null default '{}'::jsonb,
  summary text not null default '',
  action_items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.meetwave_breakout_rooms (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  livekit_room_name text not null unique,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  unique (meeting_id, name)
);

create table if not exists public.meetwave_breakout_assignments (
  breakout_room_id uuid not null references public.meetwave_breakout_rooms(id) on delete cascade,
  participant_id uuid not null references public.meetwave_participants(id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key (breakout_room_id, participant_id)
);

create table if not exists public.meetwave_whiteboards (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'Meeting whiteboard',
  document jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.meetwave_polls (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  question text not null check (char_length(btrim(question)) between 1 and 1000),
  options jsonb not null check (case when jsonb_typeof(options) = 'array' then jsonb_array_length(options) between 2 and 20 else false end),
  status text not null default 'open' check (status in ('draft', 'open', 'closed')),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create table if not exists public.meetwave_poll_responses (
  poll_id uuid not null references public.meetwave_polls(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  option_index integer not null check (option_index >= 0),
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

create table if not exists public.meetwave_webinars (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meetwave_meetings(id) on delete cascade,
  organizer_id uuid not null references public.profiles(id) on delete cascade,
  registration_required boolean not null default true,
  capacity integer not null default 500 check (capacity between 2 and 10000),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.meetwave_webinar_registrations (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.meetwave_webinars(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'registered' check (status in ('registered', 'cancelled', 'attended', 'no_show')),
  created_at timestamptz not null default now(),
  unique (webinar_id, user_id)
);

create table if not exists public.meetwave_attendance (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  participant_id uuid not null references public.meetwave_participants(id) on delete cascade,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0)
);

create table if not exists public.meetwave_organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meetwave_teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.meetwave_organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (organization_id, name)
);

create table if not exists public.meetwave_organization_members (
  organization_id uuid not null references public.meetwave_organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'manager', 'member')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table if not exists public.meetwave_user_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(preferences) = 'object'),
  updated_at timestamptz not null default now()
);

create table if not exists public.meetwave_audit_logs (
  id bigint generated always as identity primary key,
  meeting_id uuid references public.meetwave_meetings(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists meetwave_meetings_host_schedule_idx on public.meetwave_meetings(host_id, scheduled_at desc);
create index if not exists meetwave_meetings_status_schedule_idx on public.meetwave_meetings(status, scheduled_at);
create index if not exists meetwave_participants_user_status_idx on public.meetwave_participants(user_id, status, meeting_id);
create index if not exists meetwave_participants_meeting_status_idx on public.meetwave_participants(meeting_id, status);
create index if not exists meetwave_invitations_invitee_status_idx on public.meetwave_invitations(invitee_id, status, expires_at);
create index if not exists meetwave_messages_meeting_created_idx on public.meetwave_messages(meeting_id, created_at desc);
create index if not exists meetwave_recordings_host_created_idx on public.meetwave_recordings(host_id, created_at desc);
create index if not exists meetwave_attendance_meeting_joined_idx on public.meetwave_attendance(meeting_id, joined_at);
create index if not exists meetwave_organization_members_user_idx on public.meetwave_organization_members(user_id, organization_id);

create or replace function public.meetwave_register_webinar(p_webinar_id uuid, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $meetwave_register$
declare
  v_webinar public.meetwave_webinars%rowtype;
  v_count integer;
  v_registration_id uuid;
begin
  if p_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_webinar
  from public.meetwave_webinars w
  where w.id = p_webinar_id
  for update;

  if not found then
    raise exception 'Webinar not found' using errcode = 'P0002';
  end if;

  select count(*) into v_count
  from public.meetwave_webinar_registrations r
  where r.webinar_id = p_webinar_id
    and r.status = 'registered'
    and r.user_id <> p_user_id;

  if v_count >= v_webinar.capacity then
    raise exception 'Webinar registration is full' using errcode = '54000';
  end if;

  insert into public.meetwave_webinar_registrations(webinar_id, user_id, status)
  values (p_webinar_id, p_user_id, 'registered')
  on conflict (webinar_id, user_id)
  do update set status = 'registered'
  returning id into v_registration_id;

  return v_registration_id;
end;
$meetwave_register$;

revoke all on function public.meetwave_register_webinar(uuid, uuid) from public, anon, authenticated;
grant execute on function public.meetwave_register_webinar(uuid, uuid) to service_role;

create or replace function public.meetwave_join_meeting(p_meeting_code text, p_user_id uuid)
returns table (
  meeting_id uuid,
  host_id uuid,
  livekit_room_name text,
  meeting_title text,
  participant_role text,
  max_participants integer,
  participant_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meeting public.meetwave_meetings%rowtype;
  v_participant public.meetwave_participants%rowtype;
  v_count integer;
  v_invited boolean;
begin
  if p_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_meeting
  from public.meetwave_meetings m
  where m.meeting_code = upper(btrim(p_meeting_code))
  for update;

  if not found then
    raise exception 'Meeting not found' using errcode = 'P0002';
  end if;
  if v_meeting.status in ('ended', 'cancelled') then
    raise exception 'Meeting is no longer available' using errcode = '55000';
  end if;

  select * into v_participant
  from public.meetwave_participants p
  where p.meeting_id = v_meeting.id and p.user_id = p_user_id;

  if v_meeting.visibility = 'private' and v_meeting.host_id <> p_user_id
     and not found then
    select exists (
      select 1 from public.meetwave_invitations i
      where i.meeting_id = v_meeting.id
        and i.invitee_id = p_user_id
        and i.status = 'pending'
        and i.expires_at > now()
    ) into v_invited;
    if not v_invited then
      raise exception 'A valid meeting invitation is required' using errcode = '42501';
    end if;
  end if;

  if v_participant.status in ('removed', 'blocked') then
    raise exception 'You are not allowed to join this meeting' using errcode = '42501';
  end if;

  select count(*) into v_count
  from public.meetwave_participants p
  where p.meeting_id = v_meeting.id and p.status = 'joined';

  if v_participant.id is null and v_count >= v_meeting.max_participants then
    raise exception 'Meeting capacity reached' using errcode = '54000';
  end if;

  if v_participant.id is null then
    insert into public.meetwave_participants(meeting_id, user_id, role, status, joined_at)
    values (v_meeting.id, p_user_id, 'participant', 'joined', now())
    returning * into v_participant;
  else
    update public.meetwave_participants
      set status = 'joined', joined_at = now(), left_at = null, updated_at = now()
      where id = v_participant.id
      returning * into v_participant;
  end if;

  if v_meeting.status = 'scheduled' then
    update public.meetwave_meetings
      set status = 'active', started_at = coalesce(started_at, now()), updated_at = now()
      where id = v_meeting.id;
  end if;

  update public.meetwave_invitations
    set status = 'accepted', responded_at = now()
    where meeting_id = v_meeting.id and invitee_id = p_user_id and status = 'pending';

  insert into public.meetwave_attendance(meeting_id, participant_id, joined_at)
  values (v_meeting.id, v_participant.id, now());

  return query select v_meeting.id, v_meeting.host_id, v_meeting.livekit_room_name,
    v_meeting.title, v_participant.role, v_meeting.max_participants, v_participant.id;
end;
$$;

revoke all on function public.meetwave_join_meeting(text, uuid) from public, anon, authenticated;
grant execute on function public.meetwave_join_meeting(text, uuid) to service_role;

do $$
declare
  t text;
begin
  foreach t in array array[
    'meetwave_meetings','meetwave_participants','meetwave_invitations',
    'meetwave_messages','meetwave_attachments','meetwave_recordings',
    'meetwave_transcripts','meetwave_breakout_rooms','meetwave_breakout_assignments',
    'meetwave_whiteboards','meetwave_polls','meetwave_poll_responses',
    'meetwave_webinars','meetwave_webinar_registrations','meetwave_attendance',
    'meetwave_organizations','meetwave_teams','meetwave_organization_members',
    'meetwave_user_settings','meetwave_audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end;
$$;

grant select on public.meetwave_meetings, public.meetwave_participants, public.meetwave_messages to authenticated;
grant select on public.meetwave_polls, public.meetwave_poll_responses, public.meetwave_whiteboards, public.meetwave_breakout_rooms, public.meetwave_breakout_assignments to authenticated;
grant select, insert, update on public.meetwave_user_settings to authenticated;
grant usage, select on sequence public.meetwave_audit_logs_id_seq to service_role;

create or replace function public.meetwave_is_member(p_meeting_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $meetwave$
  select exists (
    select 1 from public.meetwave_participants p
    where p.meeting_id = p_meeting_id
      and p.user_id = (select auth.uid())
      and p.status in ('joined', 'left')
  );
$meetwave$;

revoke all on function public.meetwave_is_member(uuid) from public, anon;
grant execute on function public.meetwave_is_member(uuid) to authenticated;

create policy "MeetWave members can read meetings"
on public.meetwave_meetings for select to authenticated
using (
  host_id = (select auth.uid())
  or public.meetwave_is_member(id)
);

create policy "MeetWave participants can read participants"
on public.meetwave_participants for select to authenticated
using (public.meetwave_is_member(meeting_id));

create policy "MeetWave members can read meeting chat"
on public.meetwave_messages for select to authenticated
using (public.meetwave_is_member(meeting_id));

create policy "Users can read their MeetWave settings"
on public.meetwave_user_settings for select to authenticated
using (user_id = (select auth.uid()));

create policy "Users can create their MeetWave settings"
on public.meetwave_user_settings for insert to authenticated
with check (user_id = (select auth.uid()));

create policy "Users can update their MeetWave settings"
on public.meetwave_user_settings for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy "MeetWave members can read polls"
on public.meetwave_polls for select to authenticated
using (public.meetwave_is_member(meeting_id));

create policy "MeetWave members can read poll responses"
on public.meetwave_poll_responses for select to authenticated
using (
  exists (
    select 1 from public.meetwave_polls p
    where p.id = poll_id and public.meetwave_is_member(p.meeting_id)
  )
);

create policy "MeetWave members can read whiteboards"
on public.meetwave_whiteboards for select to authenticated
using (public.meetwave_is_member(meeting_id));

create policy "MeetWave members can read breakout rooms"
on public.meetwave_breakout_rooms for select to authenticated
using (public.meetwave_is_member(meeting_id));

create policy "MeetWave members can read breakout assignments"
on public.meetwave_breakout_assignments for select to authenticated
using (
  exists (
    select 1 from public.meetwave_breakout_rooms b
    where b.id = breakout_room_id and public.meetwave_is_member(b.meeting_id)
  )
);

do $meetwave_pub$
declare
  t text;
begin
  foreach t in array array[
    'meetwave_messages','meetwave_polls','meetwave_poll_responses',
    'meetwave_whiteboards','meetwave_breakout_rooms','meetwave_breakout_assignments'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$meetwave_pub$;

comment on table public.meetwave_meetings is 'MeetWave meetings, separate from Tikora LIVE rooms and direct calls.';
comment on table public.meetwave_participants is 'MeetWave meeting membership and per-participant role state.';
comment on table public.meetwave_recordings is 'MeetWave recording metadata; files remain in private object storage.';
comment on function public.meetwave_join_meeting(text, uuid) is 'Service-role-only, row-locked meeting join with invitation and capacity enforcement.';
