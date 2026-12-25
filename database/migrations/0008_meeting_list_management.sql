-- Personal meeting-list visibility. Clearing the list hides only rows for one account.
-- Shared meeting, membership, recording and audit data remain intact.
CREATE TABLE IF NOT EXISTS public.mw_meeting_list_state (
  user_subject text NOT NULL,
  meeting_id uuid NOT NULL REFERENCES public.mw_meetings(id) ON DELETE CASCADE,
  hidden_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_subject, meeting_id)
);

CREATE INDEX IF NOT EXISTS mw_meeting_list_state_user_hidden_idx
  ON public.mw_meeting_list_state (user_subject, hidden_at DESC);

ALTER TABLE public.mw_meeting_list_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mw_meeting_list_state FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mw_meeting_list_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mw_meeting_list_state TO service_role;
