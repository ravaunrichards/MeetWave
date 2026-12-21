-- MeetWave-owned database schema. Apply only to a dedicated MeetWave database.
-- The runtime database role must not be a superuser or have BYPASSRLS.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS mw_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_subject text NOT NULL,
  title varchar(160) NOT NULL,
  meeting_code varchar(12) NOT NULL UNIQUE,
  visibility text NOT NULL CHECK (visibility IN ('private','unlisted','public')),
  status text NOT NULL CHECK (status IN ('scheduled','active','ended','cancelled')),
  scheduled_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  max_participants integer NOT NULL DEFAULT 100 CHECK (max_participants BETWEEN 2 AND 1000),
  idempotency_key varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(host_subject, idempotency_key)
);
CREATE INDEX IF NOT EXISTS mw_meetings_host_created_idx ON mw_meetings(host_subject, created_at DESC);
CREATE INDEX IF NOT EXISTS mw_meetings_schedule_idx ON mw_meetings(scheduled_at) WHERE status='scheduled';

CREATE TABLE IF NOT EXISTS mw_meeting_access (
  meeting_id uuid NOT NULL REFERENCES mw_meetings(id) ON DELETE CASCADE,
  user_subject text NOT NULL,
  role text NOT NULL CHECK (role IN ('host','co_host','participant')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(meeting_id,user_subject)
);
CREATE INDEX IF NOT EXISTS mw_meeting_access_subject_idx ON mw_meeting_access(user_subject, meeting_id);

CREATE TABLE IF NOT EXISTS mw_participants (
  meeting_id uuid NOT NULL REFERENCES mw_meetings(id) ON DELETE CASCADE,
  user_subject text NOT NULL,
  role text NOT NULL CHECK (role IN ('host','co_host','participant')),
  status text NOT NULL CHECK (status IN ('invited','waiting','joined','left','removed')),
  joined_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(meeting_id,user_subject)
);
CREATE INDEX IF NOT EXISTS mw_participants_user_idx ON mw_participants(user_subject, status);

ALTER TABLE mw_meeting_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE mw_meeting_access FORCE ROW LEVEL SECURITY;
ALTER TABLE mw_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE mw_meetings FORCE ROW LEVEL SECURITY;
ALTER TABLE mw_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE mw_participants FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mw_meeting_access_select ON mw_meeting_access;
CREATE POLICY mw_meeting_access_select ON mw_meeting_access FOR SELECT
USING (user_subject = current_setting('app.user_subject', true));
DROP POLICY IF EXISTS mw_meeting_access_insert ON mw_meeting_access;
CREATE POLICY mw_meeting_access_insert ON mw_meeting_access FOR INSERT
WITH CHECK (user_subject = current_setting('app.user_subject', true));
DROP POLICY IF EXISTS mw_meeting_access_update ON mw_meeting_access;
CREATE POLICY mw_meeting_access_update ON mw_meeting_access FOR UPDATE
USING (user_subject = current_setting('app.user_subject', true))
WITH CHECK (user_subject = current_setting('app.user_subject', true));

DROP POLICY IF EXISTS mw_meetings_select ON mw_meetings;
CREATE POLICY mw_meetings_select ON mw_meetings FOR SELECT
USING (
  host_subject = current_setting('app.user_subject', true)
  OR EXISTS (
    SELECT 1 FROM mw_meeting_access a
    WHERE a.meeting_id = mw_meetings.id
      AND a.user_subject = current_setting('app.user_subject', true)
  )
  OR visibility = 'public'
);
DROP POLICY IF EXISTS mw_meetings_insert ON mw_meetings;
CREATE POLICY mw_meetings_insert ON mw_meetings FOR INSERT
WITH CHECK (host_subject = current_setting('app.user_subject', true));
DROP POLICY IF EXISTS mw_meetings_update ON mw_meetings;
CREATE POLICY mw_meetings_update ON mw_meetings FOR UPDATE
USING (host_subject = current_setting('app.user_subject', true))
WITH CHECK (host_subject = current_setting('app.user_subject', true));

DROP POLICY IF EXISTS mw_participants_select ON mw_participants;
CREATE POLICY mw_participants_select ON mw_participants FOR SELECT
USING (
  user_subject = current_setting('app.user_subject', true)
  OR EXISTS (
    SELECT 1 FROM mw_meeting_access a
    WHERE a.meeting_id = mw_participants.meeting_id
      AND a.user_subject = current_setting('app.user_subject', true)
      AND a.role IN ('host','co_host')
  )
);
DROP POLICY IF EXISTS mw_participants_insert ON mw_participants;
CREATE POLICY mw_participants_insert ON mw_participants FOR INSERT
WITH CHECK (
  user_subject = current_setting('app.user_subject', true)
  OR EXISTS (
    SELECT 1 FROM mw_meeting_access a
    WHERE a.meeting_id = mw_participants.meeting_id
      AND a.user_subject = current_setting('app.user_subject', true)
      AND a.role IN ('host','co_host')
  )
);
DROP POLICY IF EXISTS mw_participants_update ON mw_participants;
CREATE POLICY mw_participants_update ON mw_participants FOR UPDATE
USING (
  user_subject = current_setting('app.user_subject', true)
  OR EXISTS (
    SELECT 1 FROM mw_meeting_access a
    WHERE a.meeting_id = mw_participants.meeting_id
      AND a.user_subject = current_setting('app.user_subject', true)
      AND a.role IN ('host','co_host')
  )
)
WITH CHECK (
  user_subject = current_setting('app.user_subject', true)
  OR EXISTS (
    SELECT 1 FROM mw_meeting_access a
    WHERE a.meeting_id = mw_participants.meeting_id
      AND a.user_subject = current_setting('app.user_subject', true)
      AND a.role IN ('host','co_host')
  )
);
