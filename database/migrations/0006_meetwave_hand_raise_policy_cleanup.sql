-- Consolidate hand-raise read/manage policies to avoid duplicate permissive SELECT policies.
DROP POLICY mw_hand_raises_read ON public.mw_hand_raises;
ALTER POLICY mw_hand_raises_manage ON public.mw_hand_raises
USING (EXISTS (SELECT 1 FROM public.mw_meeting_access a WHERE a.meeting_id=mw_hand_raises.meeting_id AND a.user_subject=(SELECT current_setting('app.user_subject',true))))
WITH CHECK (
 user_subject=(SELECT current_setting('app.user_subject',true))
 AND EXISTS (SELECT 1 FROM public.mw_meeting_access a WHERE a.meeting_id=mw_hand_raises.meeting_id AND a.user_subject=(SELECT current_setting('app.user_subject',true)))
);
