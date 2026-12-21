# MeetWave Supabase Edge API

This function runs inside the dedicated MeetWave Supabase project. It validates Tikora user access tokens against Tikora Auth, then accesses only MeetWave-owned tables using the project service role key (server-side).

## Deployment
Deploy as `meetwave-api` with platform JWT verification disabled because the function performs its own authentication against Tikora Auth. It rejects missing/invalid bearer tokens before reading or changing MeetWave data.

Required project defaults: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. LiveKit media join additionally requires `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`; if absent, join fails closed with `MEDIA_NOT_CONFIGURED`. Never expose the service role or LiveKit secret to the browser.

## Actions
`create_meeting`, `list_meetings`, `get_meeting`, `join_meeting`, `end_meeting`, `update_settings`, `admit_participant`, `deny_participant`, `send_message`, `list_messages`, `create_poll`, `vote_poll`, `ask_question`, `moderate_question`, `create_breakout_room`, `assign_breakout_room`.

## Current limitations
This is a working initial authenticated API surface, not complete Zoom parity. Full co-host delegation, invitation delivery, attendee registration, breakout media migration, recording provider callbacks, transcripts, AI, calendar integration, SSO/SCIM, tenant administration, analytics and webhook signing remain future phases. CORS is permissive for bearer-token clients; production frontend allowlisting should be tightened to the final MeetWave origin.
