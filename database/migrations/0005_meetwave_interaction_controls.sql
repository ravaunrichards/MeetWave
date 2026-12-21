-- MeetWave hand-raise and reaction state.
CREATE TABLE public.mw_hand_raises (
 meeting_id uuid NOT NULL REFERENCES public.mw_meetings(id) ON DELETE CASCADE,
 user_subject text NOT NULL,
 is_raised boolean NOT NULL DEFAULT true,
 raised_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(meeting_id,user_subject)
);
CREATE TABLE public.mw_meeting_reactions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 meeting_id uuid NOT NULL REFERENCES public.mw_meetings(id) ON DELETE CASCADE,
 user_subject text NOT NULL,
 reaction text NOT NULL CHECK (reaction IN ('👍','👏','❤️','😂','😮','🎉','👎')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.mw_meeting_reactions(meeting_id,created_at DESC);
ALTER TABLE public.mw_hand_raises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_hand_raises FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_reactions FORCE ROW LEVEL SECURITY;
CREATE POLICY mw_hand_raises_read ON public.mw_hand_raises FOR SELECT USING (EXISTS (SELECT 1 FROM public.mw_meeting_access a WHERE a.meeting_id=mw_hand_raises.meeting_id AND a.user_subject=(SELECT current_setting('app.user_subject',true))));
CREATE POLICY mw_hand_raises_manage ON public.mw_hand_raises FOR ALL USING (user_subject=(SELECT current_setting('app.user_subject',true))) WITH CHECK (user_subject=(SELECT current_setting('app.user_subject',true)) AND EXISTS (SELECT 1 FROM public.mw_meeting_access a WHERE a.meeting_id=mw_hand_raises.meeting_id AND a.user_subject=(SELECT current_setting('app.user_subject',true))));
CREATE POLICY mw_reactions_read ON public.mw_meeting_reactions FOR SELECT USING (EXISTS (SELECT 1 FROM public.mw_meeting_access a WHERE a.meeting_id=mw_meeting_reactions.meeting_id AND a.user_subject=(SELECT current_setting('app.user_subject',true))));
CREATE POLICY mw_reactions_insert ON public.mw_meeting_reactions FOR INSERT WITH CHECK (user_subject=(SELECT current_setting('app.user_subject',true)) AND EXISTS (SELECT 1 FROM public.mw_meeting_access a WHERE a.meeting_id=mw_meeting_reactions.meeting_id AND a.user_subject=(SELECT current_setting('app.user_subject',true))));
REVOKE ALL PRIVILEGES ON TABLE public.mw_hand_raises,public.mw_meeting_reactions FROM anon,authenticated;
GRANT ALL PRIVILEGES ON TABLE public.mw_hand_raises,public.mw_meeting_reactions TO service_role;
