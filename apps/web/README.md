# MeetWave Web

Responsive standalone meeting dashboard for the MeetWave product. It uses the existing Tikora Auth project for sign-in and the independent MeetWave Edge API for meeting data. It does not create a second identity store.

## Build and host
This is static HTML/CSS/ES modules. Publish this directory as a static site. The Supabase project URL and publishable keys in `app.js` are public client configuration; never put service-role, database-password or LiveKit secret values here.

## Implemented UI
- Tikora account sign-in.
- Meeting overview, create/schedule, meeting list and join by code.
- Meeting room with LiveKit client integration when server credentials are configured.
- Participant list, chat, polls and Q&A.
- Waiting-room and missing-media status messaging.

## Release gates
- Configure and verify the exact production MeetWave origin.
- Enable Supabase Realtime for chat/participant updates before replacing the current polling refresh.
- Configure LiveKit credentials in the MeetWave Edge Function secret store.
- Complete authenticated multi-user browser tests and mobile/device compatibility checks.
- Add organization/SSO, calendar, recording lifecycle, transcription/AI and webinar administration before claiming full Zoom parity.
