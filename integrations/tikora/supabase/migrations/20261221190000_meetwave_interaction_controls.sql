-- MeetWave audience interaction controls: Q&A, hand raising and reactions.
-- Source-only until the complete production migration chain and backup are verified.

create table if not exists public.meetwave_questions (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1500),
  status text not null default 'submitted'
    check (status in ('submitted', 'approved', 'answered', 'dismissed')),
  is_anonymous boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meetwave_question_votes (
  question_id uuid not null references public.meetwave_questions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (question_id, user_id)
);

create table if not exists public.meetwave_hand_raises (
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_raised boolean not null default true,
  raised_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (meeting_id, user_id)
);

create table if not exists public.meetwave_reactions (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetwave_meetings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('thumbs_up', 'clap', 'heart', 'laugh', 'wow', 'celebrate')),
  created_at timestamptz not null default now()
);

create index if not exists meetwave_questions_meeting_status_created_idx
  on public.meetwave_questions(meeting_id, status, created_at);
create index if not exists meetwave_question_votes_question_idx
  on public.meetwave_question_votes(question_id);
create index if not exists meetwave_hand_raises_meeting_active_idx
  on public.meetwave_hand_raises(meeting_id, raised_at)
  where is_raised = true;
create index if not exists meetwave_reactions_meeting_created_idx
  on public.meetwave_reactions(meeting_id, created_at desc);

alter table public.meetwave_questions enable row level security;
alter table public.meetwave_question_votes enable row level security;
alter table public.meetwave_hand_raises enable row level security;
alter table public.meetwave_reactions enable row level security;

revoke all on table public.meetwave_questions from anon, authenticated;
revoke all on table public.meetwave_question_votes from anon, authenticated;
revoke all on table public.meetwave_hand_raises from anon, authenticated;
revoke all on table public.meetwave_reactions from anon, authenticated;

grant all on table public.meetwave_questions to service_role;
grant all on table public.meetwave_question_votes to service_role;
grant all on table public.meetwave_hand_raises to service_role;
grant all on table public.meetwave_reactions to service_role;

grant select on public.meetwave_questions to authenticated;
grant select on public.meetwave_question_votes to authenticated;
grant select on public.meetwave_hand_raises to authenticated;
grant select on public.meetwave_reactions to authenticated;

create policy "MeetWave members can read Q&A questions"
on public.meetwave_questions for select to authenticated
using (public.meetwave_is_member(meeting_id));

create policy "MeetWave members can read Q&A votes"
on public.meetwave_question_votes for select to authenticated
using (
  exists (
    select 1 from public.meetwave_questions q
    where q.id = question_id and public.meetwave_is_member(q.meeting_id)
  )
);

create policy "MeetWave members can read hand raises"
on public.meetwave_hand_raises for select to authenticated
using (public.meetwave_is_member(meeting_id));

create policy "MeetWave members can read reactions"
on public.meetwave_reactions for select to authenticated
using (public.meetwave_is_member(meeting_id));

do $meetwave_interaction_pub$
declare
  t text;
begin
  foreach t in array array[
    'meetwave_questions','meetwave_question_votes','meetwave_hand_raises','meetwave_reactions'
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
$meetwave_interaction_pub$;

comment on table public.meetwave_questions is 'MeetWave meeting Q&A queue with moderation status.';
comment on table public.meetwave_hand_raises is 'MeetWave participant hand-raise state.';
comment on table public.meetwave_reactions is 'MeetWave meeting reactions with a constrained reaction vocabulary.';
