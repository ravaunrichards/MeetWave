-- Transactional meeting creation, admission and question voting.
CREATE OR REPLACE FUNCTION public.mw_create_meeting(
 p_host_subject text,p_title text,p_meeting_code text,p_visibility text,p_status text,
 p_scheduled_at timestamptz,p_max_participants integer,p_idempotency_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_meeting public.mw_meetings%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_host_subject || ':' || p_idempotency_key,0));
 SELECT * INTO v_meeting FROM public.mw_meetings WHERE host_subject=p_host_subject AND idempotency_key=p_idempotency_key;
 IF FOUND THEN RETURN to_jsonb(v_meeting); END IF;
 INSERT INTO public.mw_meetings(host_subject,title,meeting_code,visibility,status,scheduled_at,max_participants,idempotency_key)
 VALUES(p_host_subject,p_title,p_meeting_code,p_visibility,p_status,p_scheduled_at,p_max_participants,p_idempotency_key)
 RETURNING * INTO v_meeting;
 INSERT INTO public.mw_meeting_access(meeting_id,user_subject,role) VALUES(v_meeting.id,p_host_subject,'host');
 INSERT INTO public.mw_participants(meeting_id,user_subject,role,status,joined_at) VALUES(v_meeting.id,p_host_subject,'host','joined',now());
 INSERT INTO public.mw_meeting_settings(meeting_id) VALUES(v_meeting.id);
 RETURN to_jsonb(v_meeting);
END;
$$;

CREATE OR REPLACE FUNCTION public.mw_join_meeting(p_meeting_id uuid,p_user_subject text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_meeting public.mw_meetings%ROWTYPE; v_role text; v_status text; v_count integer;
BEGIN
 SELECT * INTO v_meeting FROM public.mw_meetings WHERE id=p_meeting_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MEETING_NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF v_meeting.status IN ('ended','cancelled') THEN RAISE EXCEPTION 'MEETING_CLOSED' USING ERRCODE='P0001'; END IF;
 SELECT role INTO v_role FROM public.mw_meeting_access WHERE meeting_id=p_meeting_id AND user_subject=p_user_subject;
 SELECT status INTO v_status FROM public.mw_participants WHERE meeting_id=p_meeting_id AND user_subject=p_user_subject;
 IF v_status='removed' THEN RAISE EXCEPTION 'REMOVED_FROM_MEETING' USING ERRCODE='42501'; END IF;
 IF v_role IS NULL AND v_meeting.visibility='private' THEN RAISE EXCEPTION 'INVITATION_REQUIRED' USING ERRCODE='42501'; END IF;
 IF v_role IS NULL THEN v_role:='participant'; END IF;
 IF v_status IS DISTINCT FROM 'joined' THEN
  SELECT count(*)::integer INTO v_count FROM public.mw_participants WHERE meeting_id=p_meeting_id AND status='joined';
  IF v_count>=v_meeting.max_participants AND v_role NOT IN ('host','co_host') THEN RAISE EXCEPTION 'MEETING_FULL' USING ERRCODE='P0001'; END IF;
 END IF;
 INSERT INTO public.mw_meeting_access(meeting_id,user_subject,role) VALUES(p_meeting_id,p_user_subject,v_role) ON CONFLICT(meeting_id,user_subject) DO NOTHING;
 INSERT INTO public.mw_participants(meeting_id,user_subject,role,status,joined_at,updated_at)
 VALUES(p_meeting_id,p_user_subject,v_role,'joined',now(),now())
 ON CONFLICT(meeting_id,user_subject) DO UPDATE SET role=EXCLUDED.role,status='joined',joined_at=now(),updated_at=now();
 RETURN jsonb_build_object('meetingId',p_meeting_id,'role',v_role,'status','joined');
END;
$$;

CREATE OR REPLACE FUNCTION public.mw_vote_question(p_question_id uuid,p_meeting_id uuid,p_user_subject text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_inserted integer;
BEGIN
 INSERT INTO public.mw_question_votes(question_id,voter_subject)
 SELECT q.id,p_user_subject FROM public.mw_meeting_questions q
 WHERE q.id=p_question_id AND q.meeting_id=p_meeting_id AND q.status='open'
 ON CONFLICT(question_id,voter_subject) DO NOTHING;
 GET DIAGNOSTICS v_inserted=ROW_COUNT;
 IF v_inserted=1 THEN UPDATE public.mw_meeting_questions SET upvotes=upvotes+1 WHERE id=p_question_id AND meeting_id=p_meeting_id; END IF;
 RETURN v_inserted=1;
END;
$$;

REVOKE ALL ON FUNCTION public.mw_create_meeting(text,text,text,text,text,timestamptz,integer,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.mw_join_meeting(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.mw_vote_question(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mw_create_meeting(text,text,text,text,text,timestamptz,integer,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mw_join_meeting(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mw_vote_question(uuid,uuid,text) TO service_role;
