-- Canonical RLS policy snapshot captured from the dedicated MeetWave database after migrations 0001-0006.
-- Apply after the core and collaboration tables exist. This is a snapshot, not a replacement for versioned migrations.
ALTER TABLE public.mw_breakout_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_breakout_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_breakout_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_breakout_rooms FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_hand_raises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_hand_raises FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_access FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_audit FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_questions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_reactions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meetings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_participants FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_poll_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_poll_votes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_polls FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_question_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_question_votes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_recordings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_waiting_room ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_waiting_room FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_webinar_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_webinar_registrations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_webinars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_webinars FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mw_breakout_assignments_manage ON public.mw_breakout_assignments;
CREATE POLICY mw_breakout_assignments_manage ON public.mw_breakout_assignments FOR ALL USING (EXISTS ( SELECT 1
   FROM (mw_breakout_rooms b
     JOIN mw_meeting_access a ON ((a.meeting_id = b.meeting_id)))
  WHERE ((b.id = mw_breakout_assignments.room_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))) WITH CHECK ((assigned_by = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM (mw_breakout_rooms b
     JOIN mw_meeting_access a ON ((a.meeting_id = b.meeting_id)))
  WHERE ((b.id = mw_breakout_assignments.room_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text]))))));
DROP POLICY IF EXISTS mw_breakout_manage ON public.mw_breakout_rooms;
CREATE POLICY mw_breakout_manage ON public.mw_breakout_rooms FOR ALL USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_breakout_rooms.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))) WITH CHECK (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_breakout_rooms.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))));
DROP POLICY IF EXISTS mw_hand_raises_manage ON public.mw_hand_raises;
CREATE POLICY mw_hand_raises_manage ON public.mw_hand_raises FOR ALL USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_hand_raises.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))) WITH CHECK ((user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_hand_raises.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))));
DROP POLICY IF EXISTS mw_meeting_access_insert ON public.mw_meeting_access;
CREATE POLICY mw_meeting_access_insert ON public.mw_meeting_access FOR INSERT WITH CHECK ((user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (((role = 'host'::text) AND (EXISTS ( SELECT 1
   FROM mw_meetings m
  WHERE ((m.id = mw_meeting_access.meeting_id) AND (m.host_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)))))) OR ((role = 'participant'::text) AND (EXISTS ( SELECT 1
   FROM mw_meetings m
  WHERE ((m.id = mw_meeting_access.meeting_id) AND (m.visibility = 'public'::text)))))));
DROP POLICY IF EXISTS mw_meeting_access_select ON public.mw_meeting_access;
CREATE POLICY mw_meeting_access_select ON public.mw_meeting_access FOR SELECT USING (user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting));
DROP POLICY IF EXISTS mw_audit_insert ON public.mw_meeting_audit;
CREATE POLICY mw_audit_insert ON public.mw_meeting_audit FOR INSERT WITH CHECK ((actor_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_audit.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))));
DROP POLICY IF EXISTS mw_audit_read ON public.mw_meeting_audit;
CREATE POLICY mw_audit_read ON public.mw_meeting_audit FOR SELECT USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_audit.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))));
DROP POLICY IF EXISTS mw_invitations_manage ON public.mw_meeting_invitations;
CREATE POLICY mw_invitations_manage ON public.mw_meeting_invitations FOR ALL USING ((invitee_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) OR (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_invitations.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))))) WITH CHECK (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_invitations.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))));
DROP POLICY IF EXISTS mw_messages_insert ON public.mw_meeting_messages;
CREATE POLICY mw_messages_insert ON public.mw_meeting_messages FOR INSERT WITH CHECK ((sender_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_messages.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))));
DROP POLICY IF EXISTS mw_messages_read ON public.mw_meeting_messages;
CREATE POLICY mw_messages_read ON public.mw_meeting_messages FOR SELECT USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_messages.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)))));
DROP POLICY IF EXISTS mw_messages_update ON public.mw_meeting_messages;
CREATE POLICY mw_messages_update ON public.mw_meeting_messages FOR UPDATE USING (sender_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) WITH CHECK (sender_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting));
DROP POLICY IF EXISTS mw_questions_insert ON public.mw_meeting_questions;
CREATE POLICY mw_questions_insert ON public.mw_meeting_questions FOR INSERT WITH CHECK ((asker_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_questions.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))));
DROP POLICY IF EXISTS mw_questions_manage ON public.mw_meeting_questions;
CREATE POLICY mw_questions_manage ON public.mw_meeting_questions FOR UPDATE USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_questions.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text]))))) WITH CHECK ((answered_by = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) OR (answered_by IS NULL));
DROP POLICY IF EXISTS mw_questions_read ON public.mw_meeting_questions;
CREATE POLICY mw_questions_read ON public.mw_meeting_questions FOR SELECT USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_questions.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)))));
DROP POLICY IF EXISTS mw_reactions_insert ON public.mw_meeting_reactions;
CREATE POLICY mw_reactions_insert ON public.mw_meeting_reactions FOR INSERT WITH CHECK ((user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_reactions.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))));
DROP POLICY IF EXISTS mw_reactions_read ON public.mw_meeting_reactions;
CREATE POLICY mw_reactions_read ON public.mw_meeting_reactions FOR SELECT USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_reactions.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)))));
DROP POLICY IF EXISTS mw_settings_manage ON public.mw_meeting_settings;
CREATE POLICY mw_settings_manage ON public.mw_meeting_settings FOR ALL USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_settings.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))) WITH CHECK (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meeting_settings.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))));
DROP POLICY IF EXISTS mw_meetings_insert ON public.mw_meetings;
CREATE POLICY mw_meetings_insert ON public.mw_meetings FOR INSERT WITH CHECK (host_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting));
DROP POLICY IF EXISTS mw_meetings_select ON public.mw_meetings;
CREATE POLICY mw_meetings_select ON public.mw_meetings FOR SELECT USING ((host_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) OR (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_meetings.id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))) OR (visibility = 'public'::text));
DROP POLICY IF EXISTS mw_meetings_update ON public.mw_meetings;
CREATE POLICY mw_meetings_update ON public.mw_meetings FOR UPDATE USING (host_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) WITH CHECK (host_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting));
DROP POLICY IF EXISTS mw_participants_insert ON public.mw_participants;
CREATE POLICY mw_participants_insert ON public.mw_participants FOR INSERT WITH CHECK (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_participants.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = mw_participants.role))));
DROP POLICY IF EXISTS mw_participants_select ON public.mw_participants;
CREATE POLICY mw_participants_select ON public.mw_participants FOR SELECT USING ((user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) OR (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_participants.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text]))))));
DROP POLICY IF EXISTS mw_participants_update ON public.mw_participants;
CREATE POLICY mw_participants_update ON public.mw_participants FOR UPDATE USING ((user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (role = 'participant'::text)) WITH CHECK ((user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (role = 'participant'::text) AND (status = ANY (ARRAY['joined'::text, 'left'::text])));
DROP POLICY IF EXISTS mw_poll_votes_insert ON public.mw_poll_votes;
CREATE POLICY mw_poll_votes_insert ON public.mw_poll_votes FOR INSERT WITH CHECK ((voter_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM (mw_polls p
     JOIN mw_meeting_access a ON ((a.meeting_id = p.meeting_id)))
  WHERE ((p.id = mw_poll_votes.poll_id) AND (p.status = 'open'::text) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))));
DROP POLICY IF EXISTS mw_poll_votes_read ON public.mw_poll_votes;
CREATE POLICY mw_poll_votes_read ON public.mw_poll_votes FOR SELECT USING (EXISTS ( SELECT 1
   FROM (mw_polls p
     JOIN mw_meeting_access a ON ((a.meeting_id = p.meeting_id)))
  WHERE ((p.id = mw_poll_votes.poll_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)))));
DROP POLICY IF EXISTS mw_polls_manage ON public.mw_polls;
CREATE POLICY mw_polls_manage ON public.mw_polls FOR ALL USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_polls.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))) WITH CHECK (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_polls.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))));
DROP POLICY IF EXISTS mw_question_votes_insert ON public.mw_question_votes;
CREATE POLICY mw_question_votes_insert ON public.mw_question_votes FOR INSERT WITH CHECK ((voter_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM (mw_meeting_questions q
     JOIN mw_meeting_access a ON ((a.meeting_id = q.meeting_id)))
  WHERE ((q.id = mw_question_votes.question_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))));
DROP POLICY IF EXISTS mw_question_votes_read ON public.mw_question_votes;
CREATE POLICY mw_question_votes_read ON public.mw_question_votes FOR SELECT USING (EXISTS ( SELECT 1
   FROM (mw_meeting_questions q
     JOIN mw_meeting_access a ON ((a.meeting_id = q.meeting_id)))
  WHERE ((q.id = mw_question_votes.question_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)))));
DROP POLICY IF EXISTS mw_recordings_manage ON public.mw_recordings;
CREATE POLICY mw_recordings_manage ON public.mw_recordings FOR ALL USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_recordings.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text]))))) WITH CHECK (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_recordings.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))));
DROP POLICY IF EXISTS mw_waiting_insert ON public.mw_waiting_room;
CREATE POLICY mw_waiting_insert ON public.mw_waiting_room FOR INSERT WITH CHECK ((user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (EXISTS ( SELECT 1
   FROM mw_meetings m
  WHERE ((m.id = mw_waiting_room.meeting_id) AND (m.status = ANY (ARRAY['active'::text, 'scheduled'::text])) AND ((m.visibility = ANY (ARRAY['public'::text, 'unlisted'::text])) OR (EXISTS ( SELECT 1
           FROM mw_meeting_access a
          WHERE ((a.meeting_id = m.id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting))))))))));
DROP POLICY IF EXISTS mw_waiting_manage ON public.mw_waiting_room;
CREATE POLICY mw_waiting_manage ON public.mw_waiting_room FOR UPDATE USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_waiting_room.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text]))))) WITH CHECK (reviewed_by = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting));
DROP POLICY IF EXISTS mw_waiting_read ON public.mw_waiting_room;
CREATE POLICY mw_waiting_read ON public.mw_waiting_room FOR SELECT USING ((user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) OR (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_waiting_room.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text]))))));
DROP POLICY IF EXISTS mw_webinar_registrations_manage ON public.mw_webinar_registrations;
CREATE POLICY mw_webinar_registrations_manage ON public.mw_webinar_registrations FOR ALL USING (EXISTS ( SELECT 1
   FROM (mw_webinars w
     JOIN mw_meeting_access a ON ((a.meeting_id = w.meeting_id)))
  WHERE ((w.id = mw_webinar_registrations.webinar_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text]))))) WITH CHECK (EXISTS ( SELECT 1
   FROM (mw_webinars w
     JOIN mw_meeting_access a ON ((a.meeting_id = w.meeting_id)))
  WHERE ((w.id = mw_webinar_registrations.webinar_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))));
DROP POLICY IF EXISTS mw_webinars_manage ON public.mw_webinars;
CREATE POLICY mw_webinars_manage ON public.mw_webinars FOR ALL USING (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_webinars.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text]))))) WITH CHECK (EXISTS ( SELECT 1
   FROM mw_meeting_access a
  WHERE ((a.meeting_id = mw_webinars.meeting_id) AND (a.user_subject = ( SELECT current_setting('app.user_subject'::text, true) AS current_setting)) AND (a.role = ANY (ARRAY['host'::text, 'co_host'::text])))));
